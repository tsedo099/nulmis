const crypto = require('node:crypto');
const { z } = require('zod');

const { config } = require('../config');
const { prisma } = require('../lib/prisma');
const { hashPassword, verifyPassword, validatePasswordStrength } = require('../lib/password');
const {
  signAccessToken,
  signRefreshToken,
  verifyAccessToken,
  verifyRefreshToken
} = require('../lib/jwt');
const { buildAbilityForUser } = require('../lib/ability');
const { writeAuditLog } = require('../lib/audit');
const {
  hasSmtpConfig,
  sendEmailVerificationCodeEmail,
  sendResetPasswordEmail,
  createResetPasswordUrl
} = require('../lib/mailer');
const { createLoginLockoutService } = require('../lib/loginLockout');
const routeSchemas = require('../lib/authRouteSchemas');
const { errorBody } = require('../lib/errors');
const { ensureAdminPermissions, getAdminAccessByUserId } = require('../lib/adminAccess');
const {
  setAuthCookies,
  clearAuthCookies,
  getAccessTokenFromRequest,
  getRefreshTokenFromRequest,
  baseCookieOpts
} = require('../lib/authCookies');
const { generateToken, setCsrfCookie, clearCsrfCookie } = require('../lib/csrf');

const GOOGLE_OAUTH_STATE_COOKIE = 'google_oauth_state';
const GOOGLE_OAUTH_STATE_TTL_SECONDS = 10 * 60;

async function requireUserId(app, request) {
  const token = getAccessTokenFromRequest(request);
  if (!token) {
    app.log.warn('Missing access token');
    throw new Error('UNAUTHORIZED');
  }
  const payload = verifyAccessToken({ tokenSecret: config.JWT_ACCESS_SECRET, token });
  return payload.sub;
}

function sha256Hex(input) {
  return crypto.createHash('sha256').update(input).digest('hex');
}

function generateVerificationCode() {
  return String(crypto.randomInt(0, 1000000)).padStart(6, '0');
}

async function createEmailVerificationChallenge({ userId }) {
  const code = generateVerificationCode();
  const codeHash = sha256Hex(code);
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000);
  const now = new Date();

  await prisma.$transaction([
    prisma.emailVerificationCode.updateMany({
      where: { userId, usedAt: null },
      data: { usedAt: now }
    }),
    prisma.emailVerificationCode.create({
      data: {
        userId,
        codeHash,
        expiresAt
      }
    })
  ]);

  return { code, expiresAt };
}

async function dispatchEmailVerificationCode({ user }) {
  if (config.NODE_ENV === 'production' && !hasSmtpConfig()) {
    throw new Error('EMAIL_VERIFICATION_UNAVAILABLE');
  }

  const { code, expiresAt } = await createEmailVerificationChallenge({ userId: user.id });
  const mailed = await sendEmailVerificationCodeEmail({
    toEmail: user.email,
    code,
    expiresAt
  });

  return {
    email: user.email,
    emailSent: mailed || hasSmtpConfig(),
    expiresAt: expiresAt.toISOString(),
    ...(mailed || config.NODE_ENV === 'production' ? {} : { verificationCode: code })
  };
}

const allowedAvatarMimeTypes = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const allowedProfilePreviewThemes = new Set(['nova', 'glass', 'luxe', 'mono', 'custom']);
const allowedProfilePreviewAccents = new Set(['cyanPink', 'violetIce', 'goldRush', 'emeraldSky', 'monoWave']);
const allowedProfileBannerColors = new Set(['discordBlue', 'neonPink', 'cyanWave', 'goldRush', 'sunset', 'mint', 'plum', 'graphite']);
const allowedProfileNameColors = new Set(['#ffffff', '#42fcff', '#ff4fd8', '#ffd56b', '#8bf7b3', '#aebcff', '#ff9f6e', '#ff7c9b']);

async function parseAvatarUpload(request) {
  const file = await request.file();
  if (!file) {
    throw new Error('MISSING_FILE');
  }
  if (!allowedAvatarMimeTypes.has(file.mimetype)) {
    throw new Error('UNSUPPORTED_IMAGE_TYPE');
  }

  const buffer = await file.toBuffer();
  if (!buffer.length) {
    throw new Error('EMPTY_FILE');
  }

  return {
    dataUrl: `data:${file.mimetype};base64,${buffer.toString('base64')}`
  };
}

async function getSessionUserPayload(userId) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      username: true,
      email: true,
      profileImageUrl: true,
      profilePreviewTheme: true,
      profilePreviewAccent: true,
      profilePreviewBackgroundUrl: true,
      profileBannerColor: true,
      profileNameColor: true,
      createdAt: true,
      updatedAt: true,
      subscription: {
        select: {
          status: true,
          expiresAt: true,
          updatedAt: true
        }
      }
    }
  });

  if (!user) return null;

  return {
    id: user.id,
    username: user.username,
    email: user.email,
    profileImageUrl: user.profileImageUrl,
    profilePreviewTheme: user.profilePreviewTheme,
    profilePreviewAccent: user.profilePreviewAccent,
    profilePreviewBackgroundUrl: user.profilePreviewBackgroundUrl,
    profileBannerColor: user.profileBannerColor,
    profileNameColor: user.profileNameColor,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
    subscription: user.subscription
      ? {
          status: user.subscription.status,
          expiresAt: user.subscription.expiresAt,
          updatedAt: user.subscription.updatedAt
        }
      : {
          status: 'inactive',
          expiresAt: null,
          updatedAt: null
        }
  };
}

function getCookieClearOptions() {
  const clear = { path: '/' };
  if (config.COOKIE_DOMAIN) clear.domain = config.COOKIE_DOMAIN;
  return clear;
}

function isLoopbackHost(hostname) {
  const value = String(hostname || '').toLowerCase();
  return value === 'localhost' || value === '127.0.0.1' || value === '::1';
}

function getRequestHostname(request) {
  const hostHeader = request?.headers?.['x-forwarded-host'] || request?.headers?.host || '';
  const firstHost = String(hostHeader).split(',')[0].trim();
  if (!firstHost) return '';

  try {
    return new URL(`http://${firstHost}`).hostname;
  } catch {
    return firstHost.split(':')[0] || '';
  }
}

function getGoogleProviderRedirectUri(request) {
  const hostHeader = request?.headers?.['x-forwarded-host'] || request?.headers?.host || '';
  const firstHost = String(hostHeader).split(',')[0].trim() || `localhost:${config.AUTH_PORT}`;
  const protocol = request?.protocol === 'https' ? 'https' : 'http';
  return `${protocol}://${firstHost}/auth/google/callback`;
}

function alignLoopbackHostname(urlValue, request) {
  const raw = String(urlValue || '').trim();
  if (!raw) return raw;

  try {
    const parsed = new URL(raw);
    const requestHostname = getRequestHostname(request);
    if (isLoopbackHost(parsed.hostname) && isLoopbackHost(requestHostname)) {
      parsed.hostname = requestHostname;
    }
    return parsed.toString();
  } catch {
    return raw;
  }
}

function getGoogleRollbackUrl(request) {
  return alignLoopbackHostname(
    config.GOOGLE_AUTH_ROLLBACK_URL || `${config.APP_BASE_URL.replace(/\/$/, '')}/auth/google/callback`,
    request
  );
}

function buildGoogleReturnUrl(request, params = {}) {
  const url = new URL(getGoogleRollbackUrl(request));
  for (const [key, value] of Object.entries(params)) {
    if (value == null || value === '') continue;
    url.searchParams.set(key, String(value));
  }
  return url.toString();
}

function buildGoogleAuthErrorUrl(request, errorCode) {
  const url = new URL(alignLoopbackHostname(`${config.APP_BASE_URL.replace(/\/$/, '')}/auth`, request));
  if (errorCode) {
    url.searchParams.set('google_error', String(errorCode));
  }
  return url.toString();
}

function buildGoogleAuthSuccessUrl(request) {
  const url = new URL(alignLoopbackHostname(`${config.APP_BASE_URL.replace(/\/$/, '')}/auth`, request));
  url.searchParams.set('google', 'success');
  return url.toString();
}

function buildClientRedirectHtml(targetUrl, title = 'Redirecting') {
  const safeUrl = JSON.stringify(String(targetUrl || config.APP_BASE_URL));
  const safeTitle = String(title || 'Redirecting');
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${safeTitle}</title>
    <meta http-equiv="refresh" content="0;url=${String(targetUrl || config.APP_BASE_URL)}" />
    <style>
      body {
        margin: 0;
        min-height: 100vh;
        display: grid;
        place-items: center;
        background: #0b1020;
        color: #eef6ff;
        font: 15px/1.5 system-ui, sans-serif;
      }
      .card {
        padding: 24px 28px;
        border-radius: 18px;
        border: 1px solid rgba(255,255,255,0.08);
        background: rgba(255,255,255,0.04);
        box-shadow: 0 18px 40px rgba(0,0,0,0.28);
        text-align: center;
      }
      a {
        color: #86f7ff;
      }
    </style>
  </head>
  <body>
    <div class="card">
      <div>Google sign in complete. Redirecting...</div>
      <div style="margin-top:8px"><a href=${safeUrl}>Continue</a></div>
    </div>
    <script>window.location.replace(${safeUrl});</script>
  </body>
</html>`;
}

function getGoogleRedirectUri(request) {
  return getGoogleProviderRedirectUri(request);
}

function sanitizeUsernameCandidate(value) {
  const cleaned = String(value || '')
    .normalize('NFKD')
    .replace(/[^\w\s-]/g, '')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^-+|-+$/g, '')
    .replace(/^_+|_+$/g, '')
    .slice(0, 24);

  if (cleaned.length >= 3) return cleaned;
  return `user_${crypto.randomBytes(4).toString('hex')}`;
}

async function generateUniqueUsername(...candidates) {
  const baseCandidate = candidates.find((candidate) => sanitizeUsernameCandidate(candidate).length >= 3);
  const base = sanitizeUsernameCandidate(baseCandidate || 'user');

  const existingBase = await prisma.user.findUnique({ where: { username: base }, select: { id: true } });
  if (!existingBase) return base;

  for (let index = 0; index < 20; index += 1) {
    const suffix = crypto.randomBytes(2).toString('hex');
    const username = `${base.slice(0, Math.max(3, 31 - suffix.length))}${suffix}`;
    const existing = await prisma.user.findUnique({ where: { username }, select: { id: true } });
    if (!existing) return username;
  }

  return `user_${crypto.randomBytes(6).toString('hex')}`.slice(0, 32);
}

async function assignDefaultUserRole(userId) {
  const defaultRole = await prisma.role.findFirst({ where: { roleName: 'user' } });
  if (!defaultRole) return;

  const existingRole = await prisma.userRole.findFirst({
    where: {
      userId,
      roleId: defaultRole.id
    },
    select: { id: true }
  });

  if (!existingRole) {
    await prisma.userRole.create({
      data: { userId, roleId: defaultRole.id }
    });
  }
}

async function issueSessionForUser({ userId, email, csrfEnabled }) {
  const accessToken = signAccessToken({
    tokenSecret: config.JWT_ACCESS_SECRET,
    expiresInSeconds: config.JWT_ACCESS_EXPIRES_SECONDS,
    payload: { sub: userId, email }
  });

  const refreshTokenRaw = crypto.randomBytes(64).toString('hex');
  const tokenHash = sha256Hex(refreshTokenRaw);
  const refreshToken = signRefreshToken({
    tokenSecret: config.JWT_REFRESH_SECRET,
    expiresInSeconds: config.JWT_REFRESH_EXPIRES_SECONDS,
    payload: { sub: userId, jti: tokenHash }
  });

  const expiresAt = new Date(Date.now() + config.JWT_REFRESH_EXPIRES_SECONDS * 1000);
  await prisma.refreshToken.create({
    data: {
      userId,
      tokenHash,
      expiresAt
    }
  });

  let csrfToken;
  if (csrfEnabled) {
    csrfToken = generateToken();
  }

  return { accessToken, refreshToken, csrfToken };
}

async function requireActiveSubscription(request, userId) {
  const subscription = await prisma.subscription.findUnique({
    where: { userId },
    select: { status: true, expiresAt: true }
  });

  const subscriptionActive =
    subscription?.status === 'active' &&
    (!subscription.expiresAt || subscription.expiresAt.getTime() > Date.now());

  if (!subscriptionActive) {
    return {
      ok: false,
      response: errorBody({
        request,
        code: 'SUBSCRIPTION_REQUIRED',
        message: 'Active subscription required'
      })
    };
  }

  return { ok: true };
}

async function completeGoogleOAuth({ code, state, storedState, csrfEnabled, request, reply }) {
  if (!config.GOOGLE_CLIENT_ID || !config.GOOGLE_CLIENT_SECRET) {
    return { ok: false, redirectError: 'missing_google_oauth_config', statusCode: 503 };
  }

  if (!code || !state || !storedState || state !== storedState) {
    return { ok: false, redirectError: 'invalid_google_oauth_state', statusCode: 400 };
  }

  const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded'
    },
    body: new URLSearchParams({
      code,
      client_id: config.GOOGLE_CLIENT_ID,
      client_secret: config.GOOGLE_CLIENT_SECRET,
      redirect_uri: getGoogleRedirectUri(request),
      grant_type: 'authorization_code'
    }).toString()
  });

  const tokenPayload = await tokenResponse.json().catch(() => ({}));
  if (!tokenResponse.ok || !tokenPayload?.access_token) {
    request.log.error({ tokenPayload }, 'google oauth token exchange failed');
    return { ok: false, redirectError: 'google_token_exchange_failed', statusCode: 502 };
  }

  const profileResponse = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
    headers: {
      authorization: `Bearer ${tokenPayload.access_token}`
    }
  });
  const profile = await profileResponse.json().catch(() => ({}));

  if (!profileResponse.ok || !profile?.email) {
    request.log.error({ profile }, 'google oauth userinfo fetch failed');
    return { ok: false, redirectError: 'google_profile_fetch_failed', statusCode: 502 };
  }

  if (profile.email_verified === false) {
    return { ok: false, redirectError: 'google_email_not_verified', statusCode: 403 };
  }

  const normalizedEmail = String(profile.email).trim().toLowerCase();
  let user = await prisma.user.findUnique({ where: { email: normalizedEmail } });

  if (!user) {
    const passwordHash = await hashPassword(crypto.randomBytes(32).toString('hex'));
    const username = await generateUniqueUsername(profile.name, normalizedEmail.split('@')[0]);

    user = await prisma.user.create({
      data: {
        username,
        email: normalizedEmail,
        passwordHash,
        isEmailVerified: true,
        emailVerifiedAt: new Date(),
        profileImageUrl: typeof profile.picture === 'string' ? profile.picture : null
      }
    });

    await assignDefaultUserRole(user.id);
    await writeAuditLog({
      actorUserId: user.id,
      action: 'auth.google_register',
      subject: 'User',
      subjectId: user.id
    });
  } else {
    const updateData = {};
    if (!user.isEmailVerified) {
      updateData.isEmailVerified = true;
      updateData.emailVerifiedAt = new Date();
    }
    if (!user.profileImageUrl && typeof profile.picture === 'string') {
      updateData.profileImageUrl = profile.picture;
    }

    if (Object.keys(updateData).length > 0) {
      user = await prisma.user.update({
        where: { id: user.id },
        data: updateData
      });
    }

    await assignDefaultUserRole(user.id);
  }

  await prisma.refreshToken.updateMany({
    where: { userId: user.id, revokedAt: null },
    data: { revokedAt: new Date() }
  });

  const { accessToken, refreshToken, csrfToken } = await issueSessionForUser({
    userId: user.id,
    email: user.email,
    csrfEnabled
  });

  setAuthCookies(reply, config, { accessToken, refreshToken });
  if (csrfEnabled && csrfToken) {
    setCsrfCookie(reply, config, csrfToken);
  }

  await writeAuditLog({
    actorUserId: user.id,
    action: 'auth.google_login',
    subject: 'User',
    subjectId: user.id
  });

  const sessionUser = await getSessionUserPayload(user.id);
  return { ok: true, user: sessionUser, csrfToken };
}

async function registerAuthRoutes(app, opts = {}) {
  const { csrfEnabled = false } = opts;

  if (csrfEnabled) {
    app.get('/auth/csrf', { schema: routeSchemas.csrfGet }, async (_request, reply) => {
      const token = generateToken();
      setCsrfCookie(reply, config, token);
      return reply.send({ csrfToken: token });
    });
  }

  const loginLockout = createLoginLockoutService({
    maxAttempts: config.LOGIN_LOCKOUT_MAX_ATTEMPTS,
    windowSeconds: config.LOGIN_LOCKOUT_WINDOW_SECONDS,
    lockSeconds: config.LOGIN_LOCKOUT_SECONDS
  });

  const registerBodySchema = z.object({
    username: z.string().min(3).max(32),
    email: z.string().email(),
    password: z.string().min(8).max(128)
  });
  const loginBodySchema = z.object({
    email: z.string().email(),
    password: z.string().min(1)
  });
  const verifyEmailBodySchema = z.object({
    email: z.string().email(),
    code: z.string().trim().min(4).max(12)
  });
  const resendVerificationCodeBodySchema = z.object({
    email: z.string().email()
  });
  const refreshBodySchema = z.object({
    refreshToken: z.string().min(10).optional()
  });
  const logoutBodySchema = z.object({
    refreshToken: z.string().min(10).optional()
  });
  const forgotPasswordBodySchema = z.object({
    email: z.string().email()
  });
  const resetPasswordBodySchema = z.object({
    token: z.string().min(32),
    newPassword: z.string().min(8).max(128)
  });
  const changePasswordBodySchema = z.object({
    currentPassword: z.string().min(1),
    newPassword: z.string().min(8).max(128)
  });
  const profilePreviewThemeBodySchema = z.object({
    themeId: z.string().min(1).max(32)
  });
  const profilePreviewAccentBodySchema = z.object({
    accentId: z.string().min(1).max(32)
  });
  const profileBannerColorBodySchema = z.object({
    bannerColorId: z.string().min(1).max(32)
  });
  const profileNameColorBodySchema = z.object({
    nameColor: z.string().min(4).max(16)
  });

  app.get('/auth/google/start', async (request, reply) => {
    if (!config.GOOGLE_CLIENT_ID || !config.GOOGLE_CLIENT_SECRET) {
      return reply.redirect(buildGoogleReturnUrl(request, { google_error: 'missing_google_oauth_config' }));
    }

    const state = crypto.randomBytes(24).toString('hex');
    const oauthUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    oauthUrl.searchParams.set('client_id', config.GOOGLE_CLIENT_ID);
    oauthUrl.searchParams.set('redirect_uri', getGoogleRedirectUri(request));
    oauthUrl.searchParams.set('response_type', 'code');
    oauthUrl.searchParams.set('scope', 'openid email profile');
    oauthUrl.searchParams.set('prompt', 'select_account');
    oauthUrl.searchParams.set('state', state);

    reply.setCookie(GOOGLE_OAUTH_STATE_COOKIE, state, {
      ...baseCookieOpts(config),
      maxAge: GOOGLE_OAUTH_STATE_TTL_SECONDS
    });

    return reply.redirect(oauthUrl.toString());
  });

  app.get('/auth/google/callback', async (request, reply) => {
    const googleError = typeof request.query?.error === 'string' ? request.query.error : '';

    if (googleError) {
      return reply.redirect(buildGoogleReturnUrl(request, { google_error: googleError }));
    }
    const code = typeof request.query?.code === 'string' ? request.query.code : '';
    const returnedState = typeof request.query?.state === 'string' ? request.query.state : '';
    return reply.redirect(buildGoogleReturnUrl(request, { code, state: returnedState }));
  });

  app.post('/auth/google/complete', async (request, reply) => {
    const body = z.object({
      code: z.string().min(1),
      state: z.string().min(1)
    }).safeParse(request.body ?? {});

    if (!body.success) {
      return reply.status(400).send(
        errorBody({
          request,
          code: 'INVALID_GOOGLE_COMPLETE_PAYLOAD',
          message: 'Invalid Google auth payload',
          details: body.error.issues
        })
      );
    }

    const storedState = request.cookies?.[GOOGLE_OAUTH_STATE_COOKIE] || '';
    reply.clearCookie(GOOGLE_OAUTH_STATE_COOKIE, getCookieClearOptions());

    try {
      const result = await completeGoogleOAuth({
        code: body.data.code,
        state: body.data.state,
        storedState,
        csrfEnabled,
        request,
        reply
      });

      if (!result.ok) {
        return reply.status(result.statusCode || 400).send(
          errorBody({
            request,
            code: result.redirectError || 'GOOGLE_OAUTH_FAILED',
            message: 'Google sign in failed'
          })
        );
      }

      return reply.send({
        user: result.user,
        ...(result.csrfToken ? { csrfToken: result.csrfToken } : {})
      });
    } catch (err) {
      request.log.error({ err }, 'google oauth complete failed');
      return reply.status(500).send(
        errorBody({
          request,
          code: 'GOOGLE_OAUTH_FAILED',
          message: 'Google sign in failed'
        })
      );
    }
  });

  app.get('/auth/google/complete', async (request, reply) => {
    const query = z.object({
      code: z.string().min(1),
      state: z.string().min(1)
    }).safeParse(request.query ?? {});

    if (!query.success) {
      return reply.redirect(buildGoogleAuthErrorUrl(request, 'invalid_google_complete_payload'));
    }

    const storedState = request.cookies?.[GOOGLE_OAUTH_STATE_COOKIE] || '';
    reply.clearCookie(GOOGLE_OAUTH_STATE_COOKIE, getCookieClearOptions());

    try {
      const result = await completeGoogleOAuth({
        code: query.data.code,
        state: query.data.state,
        storedState,
        csrfEnabled,
        request,
        reply
      });

      if (!result.ok) {
        return reply.redirect(buildGoogleAuthErrorUrl(request, result.redirectError || 'google_oauth_failed'));
      }

      return reply
        .type('text/html; charset=utf-8')
        .send(buildClientRedirectHtml(buildGoogleAuthSuccessUrl(request), 'Google Sign In Complete'));
    } catch (err) {
      request.log.error({ err }, 'google oauth complete redirect failed');
      return reply.redirect(buildGoogleAuthErrorUrl(request, 'google_oauth_failed'));
    }
  });

  app.post('/auth/register', { schema: routeSchemas.registerPost }, async (request, reply) => {
    let body;
    try {
      body = registerBodySchema.parse(request.body);
    } catch (err) {
      return reply.status(400).send(
        errorBody({
          request,
          code: 'INVALID_REGISTER_PAYLOAD',
          message: 'Invalid register payload',
          details: err?.issues ?? String(err)
        })
      );
    }

    const existingByEmail = await prisma.user.findUnique({
      where: { email: body.email }
    });
    if (existingByEmail) {
      return reply.status(409).send(
        errorBody({
          request,
          code: 'EMAIL_ALREADY_EXISTS',
          message: 'This email address is already in use'
        })
      );
    }

    const existingByUsername = await prisma.user.findUnique({
      where: { username: body.username }
    });
    if (existingByUsername) {
      return reply.status(409).send(
        errorBody({
          request,
          code: 'USERNAME_ALREADY_EXISTS',
          message: 'This username is already in use'
        })
      );
    }
    const strength = validatePasswordStrength(body.password);
    if (!strength.ok) {
      return reply.status(400).send(
        errorBody({ request, code: 'WEAK_PASSWORD', message: 'Password does not meet requirements', details: strength.failed })
      );
    }

    const passwordHash = await hashPassword(body.password);
    const user = await prisma.user.create({
      data: {
        username: body.username,
        email: body.email,
        passwordHash
      }
    });

    await assignDefaultUserRole(user.id);

    await writeAuditLog({
      actorUserId: user.id,
      action: 'auth.register',
      subject: 'User',
      subjectId: user.id
    });

    let verification;
    try {
      verification = await dispatchEmailVerificationCode({ user });
    } catch (err) {
      if (String(err?.message) === 'EMAIL_VERIFICATION_UNAVAILABLE') {
        return reply.status(503).send(
          errorBody({
            request,
            code: 'EMAIL_VERIFICATION_UNAVAILABLE',
            message: 'Email verification is not configured'
          })
        );
      }
      request.log.error({ err }, 'failed to send verification code after register');
      return reply.status(500).send(
        errorBody({
          request,
          code: 'EMAIL_VERIFICATION_SEND_FAILED',
          message: 'Failed to send verification code'
        })
      );
    }

    await writeAuditLog({
      actorUserId: user.id,
      action: 'auth.verification_code_sent',
      subject: 'User',
      subjectId: user.id
    });

    return reply.status(201).send({
      user: {
        id: user.id,
        username: user.username,
        email: user.email,
        isEmailVerified: user.isEmailVerified
      },
      verificationRequired: true,
      ...verification
    });
  });

  app.post('/auth/login', { schema: routeSchemas.loginPost }, async (request, reply) => {
    let body;
    try {
      body = loginBodySchema.parse(request.body);
    } catch (err) {
      return reply.status(400).send(
        errorBody({
          request,
          code: 'INVALID_LOGIN_PAYLOAD',
          message: 'Invalid login payload',
          details: err?.issues ?? String(err)
        })
      );
    }
    const ip = request.ip;
    const blocked = loginLockout.check({ email: body.email, ip });
    if (blocked.blocked) {
      return reply
        .header('Retry-After', String(blocked.retryAfterSec))
        .status(429)
        .send(
          errorBody({
            request,
            code: 'LOGIN_TEMPORARILY_LOCKED',
            message: 'Too many login attempts; try again later',
            details: { retryAfterSec: blocked.retryAfterSec }
          })
        );
    }

    const user = await prisma.user.findUnique({ where: { email: body.email } });
    if (!user) {
      loginLockout.recordFailure({ email: body.email, ip });
      return reply.status(401).send(errorBody({ request, code: 'INVALID_CREDENTIALS', message: 'Invalid credentials' }));
    }

    const ok = await verifyPassword(body.password, user.passwordHash);
    if (!ok) {
      loginLockout.recordFailure({ email: body.email, ip });
      return reply.status(401).send(errorBody({ request, code: 'INVALID_CREDENTIALS', message: 'Invalid credentials' }));
    }
    loginLockout.clear({ email: body.email, ip });

    if (!user.isEmailVerified) {
      let verification;
      try {
        verification = await dispatchEmailVerificationCode({ user });
      } catch (err) {
        if (String(err?.message) === 'EMAIL_VERIFICATION_UNAVAILABLE') {
          return reply.status(503).send(
            errorBody({
              request,
              code: 'EMAIL_VERIFICATION_UNAVAILABLE',
              message: 'Email verification is not configured'
            })
          );
        }
        request.log.error({ err }, 'failed to send verification code during login');
        return reply.status(500).send(
          errorBody({
            request,
            code: 'EMAIL_VERIFICATION_SEND_FAILED',
            message: 'Failed to send verification code'
          })
        );
      }

      await writeAuditLog({
        actorUserId: user.id,
        action: 'auth.login_verification_required',
        subject: 'User',
        subjectId: user.id
      });

      return reply.status(403).send(
        errorBody({
          request,
          code: 'EMAIL_NOT_VERIFIED',
          message: 'Email verification required before login',
          details: verification
        })
      );
    }

    const accessToken = signAccessToken({
      tokenSecret: config.JWT_ACCESS_SECRET,
      expiresInSeconds: config.JWT_ACCESS_EXPIRES_SECONDS,
      payload: { sub: user.id, email: user.email }
    });

    const refreshTokenRaw = crypto.randomBytes(64).toString('hex');
    const tokenHash = sha256Hex(refreshTokenRaw);
    const refreshToken = signRefreshToken({
      tokenSecret: config.JWT_REFRESH_SECRET,
      expiresInSeconds: config.JWT_REFRESH_EXPIRES_SECONDS,
      payload: { sub: user.id, jti: tokenHash }
    });

    const expiresAt = new Date(Date.now() + config.JWT_REFRESH_EXPIRES_SECONDS * 1000);
    await prisma.refreshToken.create({
      data: {
        userId: user.id,
        tokenHash,
        expiresAt
      }
    });

    await writeAuditLog({
      actorUserId: user.id,
      action: 'auth.login',
      subject: 'User',
      subjectId: user.id
    });
    setAuthCookies(reply, config, { accessToken, refreshToken });
    let csrfToken;
    if (csrfEnabled) {
      csrfToken = generateToken();
      setCsrfCookie(reply, config, csrfToken);
    }
    const sessionUser = await getSessionUserPayload(user.id);

    return reply.send({
      user: sessionUser,
      ...(csrfToken ? { csrfToken } : {})
    });
  });

  app.post('/auth/verify-email', async (request, reply) => {
    let body;
    try {
      body = verifyEmailBodySchema.parse(request.body);
    } catch (err) {
      return reply.status(400).send(
        errorBody({
          request,
          code: 'INVALID_VERIFY_EMAIL_PAYLOAD',
          message: 'Invalid verify email payload',
          details: err?.issues ?? String(err)
        })
      );
    }

    const user = await prisma.user.findUnique({ where: { email: body.email.trim() } });
    if (!user) {
      return reply.status(400).send(
        errorBody({
          request,
          code: 'INVALID_VERIFICATION_CODE',
          message: 'Invalid verification code'
        })
      );
    }

    if (user.isEmailVerified) {
      return reply.send({ ok: true, alreadyVerified: true, email: user.email });
    }

    const codeHash = sha256Hex(body.code.trim());
    const verificationRecord = await prisma.emailVerificationCode.findFirst({
      where: {
        userId: user.id,
        codeHash,
        usedAt: null
      },
      orderBy: { createdAt: 'desc' }
    });

    if (!verificationRecord) {
      return reply.status(400).send(
        errorBody({
          request,
          code: 'INVALID_VERIFICATION_CODE',
          message: 'Invalid verification code'
        })
      );
    }

    if (verificationRecord.expiresAt.getTime() < Date.now()) {
      return reply.status(400).send(
        errorBody({
          request,
          code: 'VERIFICATION_CODE_EXPIRED',
          message: 'Verification code expired'
        })
      );
    }

    const now = new Date();
    await prisma.$transaction([
      prisma.user.update({
        where: { id: user.id },
        data: {
          isEmailVerified: true,
          emailVerifiedAt: now
        }
      }),
      prisma.emailVerificationCode.update({
        where: { id: verificationRecord.id },
        data: { usedAt: now }
      }),
      prisma.emailVerificationCode.updateMany({
        where: {
          userId: user.id,
          usedAt: null,
          id: { not: verificationRecord.id }
        },
        data: { usedAt: now }
      })
    ]);

    await writeAuditLog({
      actorUserId: user.id,
      action: 'auth.verify_email',
      subject: 'User',
      subjectId: user.id
    });

    return reply.send({ ok: true, email: user.email });
  });

  app.post('/auth/resend-verification-code', async (request, reply) => {
    let body;
    try {
      body = resendVerificationCodeBodySchema.parse(request.body);
    } catch (err) {
      return reply.status(400).send(
        errorBody({
          request,
          code: 'INVALID_RESEND_VERIFICATION_PAYLOAD',
          message: 'Invalid resend verification payload',
          details: err?.issues ?? String(err)
        })
      );
    }

    const user = await prisma.user.findUnique({ where: { email: body.email.trim() } });
    if (!user) {
      return reply.send({ ok: true });
    }

    if (user.isEmailVerified) {
      return reply.send({ ok: true, alreadyVerified: true, email: user.email });
    }

    let verification;
    try {
      verification = await dispatchEmailVerificationCode({ user });
    } catch (err) {
      if (String(err?.message) === 'EMAIL_VERIFICATION_UNAVAILABLE') {
        return reply.status(503).send(
          errorBody({
            request,
            code: 'EMAIL_VERIFICATION_UNAVAILABLE',
            message: 'Email verification is not configured'
          })
        );
      }
      request.log.error({ err }, 'failed to resend verification code');
      return reply.status(500).send(
        errorBody({
          request,
          code: 'EMAIL_VERIFICATION_SEND_FAILED',
          message: 'Failed to send verification code'
        })
      );
    }

    await writeAuditLog({
      actorUserId: user.id,
      action: 'auth.resend_verification_code',
      subject: 'User',
      subjectId: user.id
    });

    return reply.send({ ok: true, ...verification });
  });

  app.post('/auth/refresh', { schema: routeSchemas.refreshPost }, async (request, reply) => {
    refreshBodySchema.parse(request.body ?? {});
    const refreshStr = getRefreshTokenFromRequest(request);
    if (!refreshStr) {
      clearAuthCookies(reply, config);
      return reply.status(401).send(errorBody({ request, code: 'INVALID_REFRESH_TOKEN', message: 'Invalid refresh token' }));
    }

    let payload;
    try {
      payload = verifyRefreshToken({ tokenSecret: config.JWT_REFRESH_SECRET, token: refreshStr });
    } catch {
      clearAuthCookies(reply, config);
      return reply.status(401).send(errorBody({ request, code: 'INVALID_REFRESH_TOKEN', message: 'Invalid refresh token' }));
    }

    const record = await prisma.refreshToken.findUnique({ where: { tokenHash: payload.jti } });
    if (!record || record.userId !== payload.sub) {
      clearAuthCookies(reply, config);
      return reply.status(401).send(errorBody({ request, code: 'INVALID_REFRESH_TOKEN', message: 'Invalid refresh token' }));
    }
    if (record.revokedAt) {
      // Possible refresh token reuse: revoke all active refresh tokens for this user.
      await prisma.refreshToken.updateMany({
        where: { userId: payload.sub, revokedAt: null },
        data: { revokedAt: new Date() }
      });
      await writeAuditLog({
        actorUserId: payload.sub,
        action: 'auth.refresh_reuse_detected',
        subject: 'RefreshToken',
        subjectId: record.id
      });
      clearAuthCookies(reply, config);
      return reply.status(401).send(
        errorBody({ request, code: 'REFRESH_TOKEN_REUSE_DETECTED', message: 'Refresh token reuse detected' })
      );
    }
    if (record.expiresAt.getTime() < Date.now()) {
      clearAuthCookies(reply, config);
      return reply.status(401).send(errorBody({ request, code: 'REFRESH_TOKEN_EXPIRED', message: 'Refresh token expired' }));
    }

    // Rotate refresh tokens.
    await prisma.refreshToken.update({ where: { id: record.id }, data: { revokedAt: new Date() } });

    const refreshTokenRaw = crypto.randomBytes(64).toString('hex');
    const tokenHash = sha256Hex(refreshTokenRaw);
    const newRefreshToken = signRefreshToken({
      tokenSecret: config.JWT_REFRESH_SECRET,
      expiresInSeconds: config.JWT_REFRESH_EXPIRES_SECONDS,
      payload: { sub: payload.sub, jti: tokenHash }
    });

    const expiresAt = new Date(Date.now() + config.JWT_REFRESH_EXPIRES_SECONDS * 1000);
    await prisma.refreshToken.create({
      data: { userId: payload.sub, tokenHash, expiresAt }
    });

    const accessToken = signAccessToken({
      tokenSecret: config.JWT_ACCESS_SECRET,
      expiresInSeconds: config.JWT_ACCESS_EXPIRES_SECONDS,
      payload: { sub: payload.sub }
    });

    await writeAuditLog({
      actorUserId: payload.sub,
      action: 'auth.refresh',
      subject: 'RefreshToken',
      subjectId: record.id
    });
    setAuthCookies(reply, config, { accessToken, refreshToken: newRefreshToken });
    let csrfToken;
    if (csrfEnabled) {
      csrfToken = generateToken();
      setCsrfCookie(reply, config, csrfToken);
    }
    return reply.send({ ok: true, ...(csrfToken ? { csrfToken } : {}) });
  });

  app.post('/auth/logout', { schema: routeSchemas.logoutPost }, async (request, reply) => {
    logoutBodySchema.parse(request.body ?? {});
    const refreshStr = getRefreshTokenFromRequest(request);

    if (refreshStr) {
      try {
        const payload = verifyRefreshToken({ tokenSecret: config.JWT_REFRESH_SECRET, token: refreshStr });
        await prisma.refreshToken.updateMany({
          where: { tokenHash: payload.jti, revokedAt: null },
          data: { revokedAt: new Date() }
        });
        await writeAuditLog({
          actorUserId: payload.sub,
          action: 'auth.logout',
          subject: 'RefreshToken'
        });
      } catch {
        // Cookie эсвэл body буруу — cookie цэвэрлэх нь хангалттай.
      }
    }

    clearAuthCookies(reply, config);
    if (csrfEnabled) {
      clearCsrfCookie(reply, config);
    }
    return reply.status(204).send();
  });

  app.post('/auth/forgot-password', {
    config: { rateLimit: { max: 5, timeWindow: '15 minutes' } },
    schema: routeSchemas.forgotPasswordPost
  }, async (request, reply) => {
    const body = forgotPasswordBodySchema.parse(request.body);

    const user = await prisma.user.findUnique({ where: { email: body.email } });
    // Prevent account enumeration by returning success either way.
    if (!user) return reply.send({ ok: true });

    const token = crypto.randomBytes(48).toString('hex');
    const tokenHash = sha256Hex(token);
    const expiresAt = new Date(Date.now() + config.PASSWORD_RESET_EXPIRES_SECONDS * 1000);

    await prisma.passwordResetToken.create({
      data: { userId: user.id, tokenHash, expiresAt }
    });

    await writeAuditLog({
      actorUserId: user.id,
      action: 'auth.forgot_password',
      subject: 'User',
      subjectId: user.id
    });

    const mailed = await sendResetPasswordEmail({
      toEmail: user.email,
      token,
      expiresAt
    });

    if (!mailed && config.NODE_ENV !== 'production') {
      return reply.send({
        ok: true,
        resetToken: token,
        resetUrl: createResetPasswordUrl(token),
        expiresAt: expiresAt.toISOString(),
        emailSent: false
      });
    }
    return reply.send({ ok: true, emailSent: mailed || hasSmtpConfig() });
  });

  app.post('/auth/reset-password', {
    config: { rateLimit: { max: 10, timeWindow: '15 minutes' } },
    schema: routeSchemas.resetPasswordPost
  }, async (request, reply) => {
    const body = resetPasswordBodySchema.parse(request.body);
    const strength = validatePasswordStrength(body.newPassword);
    if (!strength.ok) {
      return reply.status(400).send(
        errorBody({ request, code: 'WEAK_PASSWORD', message: 'Password does not meet requirements', details: strength.failed })
      );
    }
    const passwordHash = await hashPassword(body.newPassword);
    const now = new Date();
    const tokenHash = sha256Hex(body.token);

    const resetRecord = await prisma.passwordResetToken.findUnique({
      where: { tokenHash }
    });
    if (!resetRecord) {
      return reply.status(400).send(errorBody({ request, code: 'INVALID_RESET_TOKEN', message: 'Invalid reset token' }));
    }
    if (resetRecord.usedAt) {
      return reply
        .status(400)
        .send(errorBody({ request, code: 'RESET_TOKEN_ALREADY_USED', message: 'Reset token already used' }));
    }
    if (resetRecord.expiresAt.getTime() < Date.now()) {
      return reply.status(400).send(errorBody({ request, code: 'RESET_TOKEN_EXPIRED', message: 'Reset token expired' }));
    }

    await prisma.$transaction([
      prisma.user.update({
        where: { id: resetRecord.userId },
        data: { passwordHash }
      }),
      prisma.passwordResetToken.update({
        where: { id: resetRecord.id },
        data: { usedAt: now }
      }),
      prisma.refreshToken.updateMany({
        where: { userId: resetRecord.userId, revokedAt: null },
        data: { revokedAt: now }
      })
    ]);

    await writeAuditLog({
      actorUserId: resetRecord.userId,
      action: 'auth.reset_password',
      subject: 'User',
      subjectId: resetRecord.userId
    });

    return reply.send({ ok: true });
  });

  app.post('/auth/change-password', async (request, reply) => {
    try {
      const userId = await requireUserId(app, request);
      const body = changePasswordBodySchema.parse(request.body);

      if (body.currentPassword === body.newPassword) {
        return reply.status(400).send({ error: 'PASSWORD_UNCHANGED' });
      }

      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          passwordHash: true
        }
      });

      if (!user) return reply.status(404).send({ error: 'NOT_FOUND' });

      const currentOk = await verifyPassword(body.currentPassword, user.passwordHash);
      if (!currentOk) {
        return reply.status(401).send({ error: 'INVALID_CURRENT_PASSWORD' });
      }

      const strength = validatePasswordStrength(body.newPassword);
      if (!strength.ok) {
        return reply.status(400).send({ error: 'WEAK_PASSWORD', details: strength.failed });
      }

      const passwordHash = await hashPassword(body.newPassword);
      const now = new Date();

      await prisma.$transaction([
        prisma.user.update({
          where: { id: userId },
          data: { passwordHash }
        }),
        prisma.refreshToken.updateMany({
          where: { userId, revokedAt: null },
          data: { revokedAt: now }
        })
      ]);

      await writeAuditLog({
        actorUserId: userId,
        action: 'auth.change_password',
        subject: 'User',
        subjectId: userId
      });

      return reply.send({ ok: true, message: 'Password updated successfully' });
    } catch (err) {
      if (String(err?.message) === 'UNAUTHORIZED') {
        return reply.status(401).send({ error: 'UNAUTHORIZED' });
      }
      if (err?.issues) {
        return reply.status(400).send({ error: 'INVALID_CHANGE_PASSWORD_PAYLOAD', details: err.issues });
      }
      request.log.error({ err }, 'change password failed');
      return reply.status(500).send({ error: 'CHANGE_PASSWORD_FAILED' });
    }
  });

  app.get('/auth/me', { schema: routeSchemas.meGet }, async (request, reply) => {
    try {
      const userId = await requireUserId(app, request);
      const user = await getSessionUserPayload(userId);
      if (!user) return reply.status(404).send(errorBody({ request, code: 'NOT_FOUND', message: 'Not found' }));

      const roles = await prisma.userRole.findMany({
        where: { userId },
        include: { role: true }
      });
      const roleNames = roles.map((r) => r.role.roleName);
      if (user.email === config.ADMIN_EMAIL && !roleNames.includes('admin')) {
        roleNames.push('admin');
      }

      return reply.send({
        user,
        roles: roleNames
      });
    } catch {
      return reply.status(401).send(errorBody({ request, code: 'UNAUTHORIZED', message: 'Unauthorized' }));
    }
  });

  app.get('/auth/socket-token', async (request, reply) => {
    try {
      const userId = await requireUserId(app, request);
      const token = signAccessToken({
        tokenSecret: config.JWT_ACCESS_SECRET,
        expiresInSeconds: Math.min(config.JWT_ACCESS_EXPIRES_SECONDS, 15 * 60),
        payload: { sub: userId }
      });

      return reply.send({ token });
    } catch {
      return reply.status(401).send(errorBody({ request, code: 'UNAUTHORIZED', message: 'Unauthorized' }));
    }
  });

  app.post('/auth/profile-image', { schema: routeSchemas.profileImagePost }, async (request, reply) => {
    try {
      const userId = await requireUserId(app, request);
      const { dataUrl } = await parseAvatarUpload(request);

      const user = await prisma.user.update({
        where: { id: userId },
        data: { profileImageUrl: dataUrl },
        select: {
          id: true
        }
      });

      await writeAuditLog({
        actorUserId: userId,
        action: 'auth.profile_image_updated',
        subject: 'User',
        subjectId: userId
      });

      const sessionUser = await getSessionUserPayload(user.id);
      return reply.send({ user: sessionUser });
    } catch (err) {
      if (String(err?.message) === 'UNAUTHORIZED') {
        return reply.status(401).send(errorBody({ request, code: 'UNAUTHORIZED', message: 'Unauthorized' }));
      }
      if (String(err?.message) === 'MISSING_FILE') {
        return reply.status(400).send(errorBody({ request, code: 'MISSING_FILE', message: 'Missing file' }));
      }
      if (String(err?.message) === 'EMPTY_FILE') {
        return reply.status(400).send(errorBody({ request, code: 'EMPTY_FILE', message: 'Empty file' }));
      }
      if (String(err?.message) === 'UNSUPPORTED_IMAGE_TYPE') {
        return reply
          .status(400)
          .send(errorBody({ request, code: 'UNSUPPORTED_IMAGE_TYPE', message: 'Unsupported image type' }));
      }
      request.log.error({ err }, 'profile image upload failed');
      return reply
        .status(500)
        .send(errorBody({ request, code: 'PROFILE_IMAGE_UPLOAD_FAILED', message: 'Profile image upload failed' }));
    }
  });

  app.post('/auth/profile-preview-theme', async (request, reply) => {
    try {
      const userId = await requireUserId(app, request);
      const body = profilePreviewThemeBodySchema.parse(request.body ?? {});
      const themeId = body.themeId.trim();

      if (!allowedProfilePreviewThemes.has(themeId)) {
        return reply.status(400).send(errorBody({ request, code: 'INVALID_THEME', message: 'Invalid theme' }));
      }

      const subscriptionCheck = await requireActiveSubscription(request, userId);
      if (!subscriptionCheck.ok) {
        return reply.status(403).send(subscriptionCheck.response);
      }

      await prisma.user.update({
        where: { id: userId },
        data: { profilePreviewTheme: themeId }
      });

      await writeAuditLog({
        actorUserId: userId,
        action: 'auth.profile_preview_theme_updated',
        subject: 'User',
        subjectId: userId,
        metadata: { themeId }
      });

      const user = await getSessionUserPayload(userId);
      return reply.send({ user });
    } catch (err) {
      if (String(err?.message) === 'UNAUTHORIZED') {
        return reply.status(401).send(errorBody({ request, code: 'UNAUTHORIZED', message: 'Unauthorized' }));
      }
      if (err?.issues) {
        return reply.status(400).send(
          errorBody({
            request,
            code: 'INVALID_PROFILE_PREVIEW_THEME_PAYLOAD',
            message: 'Invalid preview theme payload',
            details: err.issues
          })
        );
      }
      request.log.error({ err }, 'profile preview theme update failed');
      return reply.status(500).send(
        errorBody({
          request,
          code: 'PROFILE_PREVIEW_THEME_UPDATE_FAILED',
          message: 'Profile preview theme update failed'
        })
      );
    }
  });

  app.post('/auth/profile-preview-accent', async (request, reply) => {
    try {
      const userId = await requireUserId(app, request);
      const body = profilePreviewAccentBodySchema.parse(request.body ?? {});
      const accentId = body.accentId.trim();

      if (!allowedProfilePreviewAccents.has(accentId)) {
        return reply.status(400).send(errorBody({ request, code: 'INVALID_ACCENT', message: 'Invalid accent' }));
      }

      const subscriptionCheck = await requireActiveSubscription(request, userId);
      if (!subscriptionCheck.ok) {
        return reply.status(403).send(subscriptionCheck.response);
      }

      await prisma.user.update({
        where: { id: userId },
        data: {
          profilePreviewTheme: 'custom',
          profilePreviewAccent: accentId
        }
      });

      await writeAuditLog({
        actorUserId: userId,
        action: 'auth.profile_preview_accent_updated',
        subject: 'User',
        subjectId: userId,
        metadata: { accentId }
      });

      const user = await getSessionUserPayload(userId);
      return reply.send({ user });
    } catch (err) {
      if (String(err?.message) === 'UNAUTHORIZED') {
        return reply.status(401).send(errorBody({ request, code: 'UNAUTHORIZED', message: 'Unauthorized' }));
      }
      if (err?.issues) {
        return reply.status(400).send(
          errorBody({
            request,
            code: 'INVALID_PROFILE_PREVIEW_ACCENT_PAYLOAD',
            message: 'Invalid preview accent payload',
            details: err.issues
          })
        );
      }
      request.log.error({ err }, 'profile preview accent update failed');
      return reply.status(500).send(
        errorBody({
          request,
          code: 'PROFILE_PREVIEW_ACCENT_UPDATE_FAILED',
          message: 'Profile preview accent update failed'
        })
      );
    }
  });

  app.post('/auth/profile-preview-background', async (request, reply) => {
    try {
      const userId = await requireUserId(app, request);
      const subscriptionCheck = await requireActiveSubscription(request, userId);
      if (!subscriptionCheck.ok) {
        return reply.status(403).send(subscriptionCheck.response);
      }

      const { dataUrl } = await parseAvatarUpload(request);

      await prisma.user.update({
        where: { id: userId },
        data: {
          profilePreviewTheme: 'custom',
          profilePreviewBackgroundUrl: dataUrl
        }
      });

      await writeAuditLog({
        actorUserId: userId,
        action: 'auth.profile_preview_background_updated',
        subject: 'User',
        subjectId: userId
      });

      const user = await getSessionUserPayload(userId);
      return reply.send({ user });
    } catch (err) {
      if (String(err?.message) === 'UNAUTHORIZED') {
        return reply.status(401).send(errorBody({ request, code: 'UNAUTHORIZED', message: 'Unauthorized' }));
      }
      if (String(err?.message) === 'MISSING_FILE') {
        return reply.status(400).send(errorBody({ request, code: 'MISSING_FILE', message: 'Missing file' }));
      }
      if (String(err?.message) === 'EMPTY_FILE') {
        return reply.status(400).send(errorBody({ request, code: 'EMPTY_FILE', message: 'Empty file' }));
      }
      if (String(err?.message) === 'UNSUPPORTED_IMAGE_TYPE') {
        return reply
          .status(400)
          .send(errorBody({ request, code: 'UNSUPPORTED_IMAGE_TYPE', message: 'Unsupported image type' }));
      }
      request.log.error({ err }, 'profile preview background update failed');
      return reply.status(500).send(
        errorBody({
          request,
          code: 'PROFILE_PREVIEW_BACKGROUND_UPDATE_FAILED',
          message: 'Profile preview background update failed'
        })
      );
    }
  });

  app.delete('/auth/profile-preview-background', async (request, reply) => {
    try {
      const userId = await requireUserId(app, request);
      const subscriptionCheck = await requireActiveSubscription(request, userId);
      if (!subscriptionCheck.ok) {
        return reply.status(403).send(subscriptionCheck.response);
      }

      await prisma.user.update({
        where: { id: userId },
        data: { profilePreviewBackgroundUrl: null }
      });

      await writeAuditLog({
        actorUserId: userId,
        action: 'auth.profile_preview_background_cleared',
        subject: 'User',
        subjectId: userId
      });

      const user = await getSessionUserPayload(userId);
      return reply.send({ user });
    } catch (err) {
      if (String(err?.message) === 'UNAUTHORIZED') {
        return reply.status(401).send(errorBody({ request, code: 'UNAUTHORIZED', message: 'Unauthorized' }));
      }
      request.log.error({ err }, 'profile preview background clear failed');
      return reply.status(500).send(
        errorBody({
          request,
          code: 'PROFILE_PREVIEW_BACKGROUND_CLEAR_FAILED',
          message: 'Profile preview background clear failed'
        })
      );
    }
  });

  app.post('/auth/profile-banner-color', async (request, reply) => {
    try {
      const userId = await requireUserId(app, request);
      const body = profileBannerColorBodySchema.parse(request.body ?? {});
      const bannerColorId = body.bannerColorId.trim();

      if (!allowedProfileBannerColors.has(bannerColorId)) {
        return reply.status(400).send(errorBody({ request, code: 'INVALID_BANNER_COLOR', message: 'Invalid banner color' }));
      }

      await prisma.user.update({
        where: { id: userId },
        data: { profileBannerColor: bannerColorId }
      });

      await writeAuditLog({
        actorUserId: userId,
        action: 'auth.profile_banner_color_updated',
        subject: 'User',
        subjectId: userId,
        metadata: { bannerColorId }
      });

      const user = await getSessionUserPayload(userId);
      return reply.send({ user });
    } catch (err) {
      if (String(err?.message) === 'UNAUTHORIZED') {
        return reply.status(401).send(errorBody({ request, code: 'UNAUTHORIZED', message: 'Unauthorized' }));
      }
      if (err?.issues) {
        return reply.status(400).send(
          errorBody({
            request,
            code: 'INVALID_PROFILE_BANNER_COLOR_PAYLOAD',
            message: 'Invalid banner color payload',
            details: err.issues
          })
        );
      }
      request.log.error({ err }, 'profile banner color update failed');
      return reply.status(500).send(
        errorBody({
          request,
          code: 'PROFILE_BANNER_COLOR_UPDATE_FAILED',
          message: 'Profile banner color update failed'
        })
      );
    }
  });

  app.post('/auth/profile-name-color', async (request, reply) => {
    try {
      const userId = await requireUserId(app, request);
      const body = profileNameColorBodySchema.parse(request.body ?? {});
      const nameColor = body.nameColor.trim().toLowerCase();

      if (!allowedProfileNameColors.has(nameColor)) {
        return reply.status(400).send(errorBody({ request, code: 'INVALID_NAME_COLOR', message: 'Invalid name color' }));
      }

      const subscriptionCheck = await requireActiveSubscription(request, userId);
      if (!subscriptionCheck.ok) {
        return reply.status(403).send(subscriptionCheck.response);
      }

      await prisma.user.update({
        where: { id: userId },
        data: { profileNameColor: nameColor }
      });

      await writeAuditLog({
        actorUserId: userId,
        action: 'auth.profile_name_color_updated',
        subject: 'User',
        subjectId: userId,
        metadata: { nameColor }
      });

      const user = await getSessionUserPayload(userId);
      return reply.send({ user });
    } catch (err) {
      if (String(err?.message) === 'UNAUTHORIZED') {
        return reply.status(401).send(errorBody({ request, code: 'UNAUTHORIZED', message: 'Unauthorized' }));
      }
      if (err?.issues) {
        return reply.status(400).send(
          errorBody({
            request,
            code: 'INVALID_PROFILE_NAME_COLOR_PAYLOAD',
            message: 'Invalid profile name color payload',
            details: err.issues
          })
        );
      }
      request.log.error({ err }, 'profile name color update failed');
      return reply.status(500).send(
        errorBody({
          request,
          code: 'PROFILE_NAME_COLOR_UPDATE_FAILED',
          message: 'Profile name color update failed'
        })
      );
    }
  });

  app.get('/auth/permissions', { schema: routeSchemas.permissionsGet }, async (request, reply) => {
    try {
      const userId = await requireUserId(app, request);
      const adminAccess = await getAdminAccessByUserId(userId);
      if (!adminAccess) throw new Error('UNAUTHORIZED');
      await buildAbilityForUser({ userId }); // best-effort: ensures role/permission graph is valid

      let permissions = await prisma.permission.findMany({
        where: {
          rolePermissions: {
            some: { role: { userRoles: { some: { userId } } } }
          }
        }
      });
      permissions = ensureAdminPermissions(permissions, adminAccess);

      return reply.send({
        permissions: permissions.map((p) => ({ action: p.action, subject: p.subject, scope: p.scope }))
      });
    } catch {
      return reply.status(401).send(errorBody({ request, code: 'UNAUTHORIZED', message: 'Unauthorized' }));
    }
  });
}

module.exports = { registerAuthRoutes };

