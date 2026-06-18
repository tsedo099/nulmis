const { z } = require('zod');
const { redis } = require('../lib/redis');
const { requireUserId } = require('../lib/auth');
const routeSchemas = require('../lib/chatRouteSchemas');

function appearOfflineKey(userId) {
  return `presence:appearOffline:${userId}`;
}

async function registerPresenceRoutes(app) {
  app.get('/presence/me', { schema: routeSchemas.presenceMeGet }, async (request, reply) => {
    const userId = await requireUserId(app, request);
    const flag = await redis.get(appearOfflineKey(userId));
    return reply.send({ appearOffline: flag === '1' });
  });

  app.post('/presence/me/visibility', { schema: routeSchemas.presenceMeVisibilityPost }, async (request, reply) => {
    const userId = await requireUserId(app, request);
    const appearOffline = Boolean(request.body?.appearOffline);
    if (appearOffline) {
      await redis.set(appearOfflineKey(userId), '1');
    } else {
      await redis.del(appearOfflineKey(userId));
    }
    return reply.send({ ok: true, appearOffline });
  });

  app.get('/presence/:userId', { schema: routeSchemas.presenceGet }, async (request, reply) => {
    await requireUserId(app, request);
    const { userId: targetId } = request.params;
    const parsedTarget = z.string().uuid().parse(targetId);

    const hidden = await redis.get(appearOfflineKey(parsedTarget));
    if (hidden === '1') {
      return reply.send({ userId: parsedTarget, online: false });
    }

    const isOnline = await redis.exists(`online:user:${parsedTarget}`);
    return reply.send({ userId: parsedTarget, online: isOnline === 1 });
  });
}

module.exports = { registerPresenceRoutes };
