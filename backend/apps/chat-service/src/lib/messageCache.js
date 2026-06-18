const { redis } = require('./redis');

function messageVersionKey(channelId) {
  return `cache:messages:ver:${channelId}`;
}

async function getChannelMessagesVersion(channelId) {
  const key = messageVersionKey(channelId);
  const raw = await redis.get(key);
  if (raw) return Number(raw) || 1;
  await redis.set(key, '1', 'EX', 7 * 24 * 60 * 60);
  return 1;
}

async function bumpChannelMessagesVersion(channelId) {
  const key = messageVersionKey(channelId);
  const version = await redis.incr(key);
  await redis.expire(key, 7 * 24 * 60 * 60);
  return version;
}

function messagesCacheKey({ channelId, version, limit, cursor }) {
  const c = cursor ? cursor : 'first';
  return `cache:messages:${channelId}:v:${version}:limit:${limit}:cursor:${c}`;
}

async function invalidateChannelMessagesCache(channelId) {
  await bumpChannelMessagesVersion(channelId);
}

module.exports = {
  invalidateChannelMessagesCache,
  getChannelMessagesVersion,
  bumpChannelMessagesVersion,
  messagesCacheKey
};
