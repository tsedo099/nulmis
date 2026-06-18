const Redis = require('ioredis');
const { config } = require('../config');

// Нэг үндсэн холболт + duplicate() нь Socket.IO Redis adapter-д зөвлөмжийн загвар —
// тусдаа "шинэ" Redis() үүсгэхээс илүү subscriber/command холилдох алдааг багасгана.
const redis = new Redis(config.REDIS_URL, {
  maxRetriesPerRequest: null,
  connectionName: 'chat-commands'
});
const redisPub = redis.duplicate({ connectionName: 'chat-socketio-pub' });
const redisSub = redis.duplicate({ connectionName: 'chat-socketio-sub' });

const onRedisError = (name) => (err) => {
  const msg = err?.message ?? String(err);
  // Socket.IO adapter-ийн subscriber горимын "шум" — бүртгэлийг доогуур түвшинд үлдээнэ.
  if (name === 'sub' && msg.includes('subscriber mode')) {
    return;
  }
  // eslint-disable-next-line no-console
  console.warn(`[chat:${name}] redis error: ${msg}`);
};

redis.on('error', onRedisError('commands'));
redisPub.on('error', onRedisError('pub'));
redisSub.on('error', onRedisError('sub'));

module.exports = { redis, redisPub, redisSub };

