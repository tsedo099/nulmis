const { verifyAccessToken } = require('./jwt');
const { getAccessTokenFromRequest } = require('./authCookies');

async function requireUserId(app, request) {
  const token = getAccessTokenFromRequest(request);
  if (!token) {
    app.log.warn('Missing access token');
    throw new Error('UNAUTHORIZED');
  }
  const payload = verifyAccessToken(token);
  return payload.sub;
}

module.exports = { getAuthHeaderToken: getAccessTokenFromRequest, requireUserId };
