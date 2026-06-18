function createLoginLockoutService({
  maxAttempts,
  windowSeconds,
  lockSeconds
}) {
  const store = new Map();

  function keyFor({ email, ip }) {
    return `${String(email).trim().toLowerCase()}|${ip || 'unknown'}`;
  }

  function nowMs() {
    return Date.now();
  }

  function getEntry(key) {
    const entry = store.get(key);
    if (!entry) return null;

    const now = nowMs();
    if (entry.lockedUntil && entry.lockedUntil <= now) {
      store.delete(key);
      return null;
    }
    if (!entry.lockedUntil && entry.windowStart + windowSeconds * 1000 <= now) {
      store.delete(key);
      return null;
    }
    return entry;
  }

  function check({ email, ip }) {
    const key = keyFor({ email, ip });
    const entry = getEntry(key);
    if (!entry || !entry.lockedUntil) return { blocked: false };

    const retryAfterSec = Math.max(1, Math.ceil((entry.lockedUntil - nowMs()) / 1000));
    return { blocked: true, retryAfterSec };
  }

  function recordFailure({ email, ip }) {
    const key = keyFor({ email, ip });
    const now = nowMs();
    const current = getEntry(key);

    if (!current) {
      store.set(key, { attempts: 1, windowStart: now, lockedUntil: null });
      return;
    }

    const attempts = (current.attempts || 0) + 1;
    if (attempts >= maxAttempts) {
      store.set(key, {
        attempts,
        windowStart: current.windowStart || now,
        lockedUntil: now + lockSeconds * 1000
      });
      return;
    }

    store.set(key, {
      attempts,
      windowStart: current.windowStart || now,
      lockedUntil: null
    });
  }

  function clear({ email, ip }) {
    const key = keyFor({ email, ip });
    store.delete(key);
  }

  return { check, recordFailure, clear };
}

module.exports = { createLoginLockoutService };
