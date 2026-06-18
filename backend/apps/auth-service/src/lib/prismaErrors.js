function isDatabaseUnavailableError(err) {
  if (!err) return false;
  if (err.name === 'PrismaClientInitializationError') return true;
  if (err.code === 'P1001') return true;
  const msg = String(err.message || '');
  if (msg.includes("Can't reach database server")) return true;
  if (msg.includes('P1001')) return true;
  return false;
}

module.exports = { isDatabaseUnavailableError };
