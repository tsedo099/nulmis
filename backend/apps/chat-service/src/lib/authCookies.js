/** Auth service-тэй ижил cookie нэр — access JWT HttpOnly. */
const ACCESS_TOKEN_COOKIE = 'access_token';

function getAccessTokenFromRequest(request) {
  const header = request.headers?.authorization;
  if (header) {
    const [scheme, token] = header.split(' ');
    if (scheme === 'Bearer' && token) return token;
  }
  return request.cookies?.[ACCESS_TOKEN_COOKIE] ?? null;
}

module.exports = { ACCESS_TOKEN_COOKIE, getAccessTokenFromRequest };
