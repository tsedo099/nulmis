const crypto = require('node:crypto');
const { errorBody } = require('./errors');

const CSRF_COOKIE = 'csrf_token';
const CSRF_HEADER = 'x-csrf-token';
const CSRF_MAX_AGE_SEC = 24 * 60 * 60;

/** Refresh/logout нь refresh_token + SameSite cookie-ээр хамгаалагдана; CSRF race (hydrate) 403-ийг зайлсхийх. */
const SKIP_PATHS = new Set([
  '/health',
  '/ready',
  '/auth/csrf',
  '/auth/refresh',
  '/auth/logout'
]);

function generateToken() {
  return crypto.randomBytes(32).toString('hex');
}

function csrfCookieOpts(config) {
  const sameSiteRaw = (config.COOKIE_SAME_SITE || 'lax').toLowerCase();
  const sameSite = ['lax', 'strict', 'none'].includes(sameSiteRaw) ? sameSiteRaw : 'lax';
  const secure = config.NODE_ENV === 'production' || sameSite === 'none';
  return {
    httpOnly: false,
    path: '/',
    secure,
    sameSite,
    maxAge: CSRF_MAX_AGE_SEC,
    ...(config.COOKIE_DOMAIN ? { domain: config.COOKIE_DOMAIN } : {})
  };
}

function setCsrfCookie(reply, config, token) {
  reply.setCookie(CSRF_COOKIE, token, csrfCookieOpts(config));
}

function clearCsrfCookie(reply, config) {
  const o = csrfCookieOpts(config);
  const clear = { path: o.path };
  if (o.domain) clear.domain = o.domain;
  reply.clearCookie(CSRF_COOKIE, clear);
}

function verifyCsrf(request) {
  const cookie = request.cookies?.[CSRF_COOKIE];
  const header = request.headers[CSRF_HEADER];
  if (typeof cookie !== 'string' || typeof header !== 'string' || cookie.length < 16) {
    return false;
  }
  if (cookie.length !== header.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(cookie, 'utf8'), Buffer.from(header, 'utf8'));
  } catch {
    return false;
  }
}

function registerMutatingCsrfHook(app) {
  app.addHook('preHandler', async (request, reply) => {
    const m = request.method;
    if (m === 'GET' || m === 'HEAD' || m === 'OPTIONS') return;
    const path = request.url.split('?')[0];
    if (SKIP_PATHS.has(path)) return;
    if (!verifyCsrf(request)) {
      return reply.status(403).send(
        errorBody({
          request,
          code: 'CSRF_TOKEN_INVALID',
          message: 'CSRF token missing or invalid; send X-CSRF-Token matching csrf_token cookie'
        })
      );
    }
  });
}

module.exports = {
  CSRF_COOKIE,
  CSRF_HEADER,
  CSRF_MAX_AGE_SEC,
  generateToken,
  setCsrfCookie,
  clearCsrfCookie,
  verifyCsrf,
  registerMutatingCsrfHook
};
