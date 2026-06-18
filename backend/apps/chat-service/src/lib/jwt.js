const jwt = require('jsonwebtoken');
const { config } = require('../config');

function verifyAccessToken(token) {
  const payload = jwt.verify(token, config.JWT_ACCESS_SECRET);
  if (!payload?.sub) throw new Error('INVALID_TOKEN');
  return { sub: payload.sub };
}

module.exports = { verifyAccessToken };

