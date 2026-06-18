const { redis } = require('./redis');

const PENDING = '__pending__';
const RESULT_TTL_SEC = 24 * 60 * 60;
const PENDING_TTL_SEC = 30;

function getIdempotencyKey(request) {
  const raw = request.headers?.['x-idempotency-key'];
  if (typeof raw !== 'string') return null;
  const key = raw.trim();
  if (!key) return null;
  return key.slice(0, 128);
}

function buildRedisKey({ scope, userId, key }) {
  return `idem:${scope}:${userId}:${key}`;
}

async function beginIdempotentRequest({ scope, userId, request }) {
  const idempotencyKey = getIdempotencyKey(request);
  if (!idempotencyKey) return { mode: 'none' };

  const redisKey = buildRedisKey({ scope, userId, key: idempotencyKey });
  const existing = await redis.get(redisKey);
  if (existing && existing !== PENDING) {
    return { mode: 'replay', replay: JSON.parse(existing) };
  }

  const acquired = await redis.set(redisKey, PENDING, 'NX', 'EX', PENDING_TTL_SEC);
  if (acquired !== 'OK') {
    // Another identical request is still being processed.
    return { mode: 'in_progress' };
  }

  return { mode: 'new', redisKey };
}

async function finishIdempotentRequest(ctx, { statusCode, body }) {
  if (!ctx || ctx.mode !== 'new' || !ctx.redisKey) return;
  await redis.set(ctx.redisKey, JSON.stringify({ statusCode, body }), 'EX', RESULT_TTL_SEC);
}

async function cancelIdempotentRequest(ctx) {
  if (!ctx || ctx.mode !== 'new' || !ctx.redisKey) return;
  const value = await redis.get(ctx.redisKey);
  if (value === PENDING) await redis.del(ctx.redisKey);
}

module.exports = {
  beginIdempotentRequest,
  finishIdempotentRequest,
  cancelIdempotentRequest
};

