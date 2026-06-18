const bcrypt = require('bcryptjs');

function countMatches(password, pattern) {
  return (password.match(pattern) || []).length;
}

function validatePasswordStrength(password) {
  const checks = [
    { ok: password.length >= 8, message: 'Password must be at least 8 characters long' },
    { ok: countMatches(password, /[a-z]/g) >= 1, message: 'Password must include at least one lowercase letter' },
    { ok: countMatches(password, /[A-Z]/g) >= 1, message: 'Password must include at least one uppercase letter' },
    { ok: countMatches(password, /[0-9]/g) >= 1, message: 'Password must include at least one number' },
    { ok: countMatches(password, /[^A-Za-z0-9]/g) >= 1, message: 'Password must include at least one special character' }
  ];

  const failed = checks.filter((c) => !c.ok).map((c) => c.message);
  return { ok: failed.length === 0, failed };
}

async function hashPassword(password) {
  const saltRounds = 12;
  return bcrypt.hash(password, saltRounds);
}

async function verifyPassword(password, hash) {
  return bcrypt.compare(password, hash);
}

module.exports = { hashPassword, verifyPassword, validatePasswordStrength };

