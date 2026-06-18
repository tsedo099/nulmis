/** HttpOnly cookie нэрүүд — chat service-тэй ижил байх ёстой. */
const ACCESS_TOKEN_COOKIE = 'access_token';
const REFRESH_TOKEN_COOKIE = 'refresh_token';

function baseCookieOpts(config) {
  const sameSiteRaw = (config.COOKIE_SAME_SITE || 'lax').toLowerCase();
  const sameSite = ['lax', 'strict', 'none'].includes(sameSiteRaw) ? sameSiteRaw : 'lax';
  // SameSite=None зөвхөн Secure cookie-тай ажиллана (браузер дүрэм).
  const secure = config.NODE_ENV === 'production' || sameSite === 'none';
  const o = {
    httpOnly: true,
    path: '/',
    secure,
    sameSite
  };
  if (config.COOKIE_DOMAIN) o.domain = config.COOKIE_DOMAIN;
  return o;
}

function setAuthCookies(reply, config, { accessToken, refreshToken }) {
  const base = baseCookieOpts(config);
  reply.setCookie(ACCESS_TOKEN_COOKIE, accessToken, {
    ...base,
    maxAge: config.JWT_ACCESS_EXPIRES_SECONDS
  });
  reply.setCookie(REFRESH_TOKEN_COOKIE, refreshToken, {
    ...base,
    maxAge: config.JWT_REFRESH_EXPIRES_SECONDS
  });
}

function clearAuthCookies(reply, config) {
  const base = baseCookieOpts(config);
  const clear = { path: base.path };
  if (base.domain) clear.domain = base.domain;
  reply.clearCookie(ACCESS_TOKEN_COOKIE, clear);
  reply.clearCookie(REFRESH_TOKEN_COOKIE, clear);
}

function getAccessTokenFromRequest(request) {
  const header = request.headers?.authorization;
  if (header) {
    const [scheme, token] = header.split(' ');
    if (scheme === 'Bearer' && token) return token;
  }
  return request.cookies?.[ACCESS_TOKEN_COOKIE] ?? null;
}

function getRefreshTokenFromRequest(request) {
  const fromCookie = request.cookies?.[REFRESH_TOKEN_COOKIE];
  if (typeof fromCookie === 'string' && fromCookie.length >= 10) return fromCookie;
  const body = request.body;
  if (body && typeof body.refreshToken === 'string' && body.refreshToken.length >= 10) {
    return body.refreshToken;
  }
  return null;
}

module.exports = {
  ACCESS_TOKEN_COOKIE,
  REFRESH_TOKEN_COOKIE,
  setAuthCookies,
  clearAuthCookies,
  getAccessTokenFromRequest,
  getRefreshTokenFromRequest,
  baseCookieOpts
};
