const jwt = require('jsonwebtoken');

function signAccessToken(params) {
  return jwt.sign(params.payload, params.tokenSecret, {
    expiresIn: params.expiresInSeconds
  });
}

function signRefreshToken(params) {
  return jwt.sign(params.payload, params.tokenSecret, {
    expiresIn: params.expiresInSeconds
  });
}

function verifyAccessToken(params) {
  return jwt.verify(params.token, params.tokenSecret);
}

function verifyRefreshToken(params) {
  return jwt.verify(params.token, params.tokenSecret);
}

module.exports = {
  signAccessToken,
  signRefreshToken,
  verifyAccessToken,
  verifyRefreshToken
};

