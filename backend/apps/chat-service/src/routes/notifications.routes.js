const { z } = require('zod');
const { prisma } = require('../lib/prisma');
const { requireUserId } = require('../lib/auth');
const routeSchemas = require('../lib/chatRouteSchemas');
const { errorBody } = require('../lib/errors');
const { serializeUserNotification } = require('../lib/userNotifications');
const { getWebPushPublicKey, isWebPushConfigured } = require('../lib/webPush');

const FEED_NOTIFICATION_TYPES = ['friend_request', 'group_request', 'subscription_info'];

const pushSubscribeBodySchema = z.object({
  endpoint: z.string().min(10),
  keys: z.object({
    p256dh: z.string().min(1),
    auth: z.string().min(1),
  }),
});

async function registerNotificationsRoutes(app) {
  app.get('/notifications/push/config', { schema: routeSchemas.notificationsPushConfigGet }, async (_request, reply) => {
    const enabled = isWebPushConfigured();
    return reply.send({
      enabled,
      publicKey: enabled ? getWebPushPublicKey() : '',
    });
  });

  app.post('/notifications/push/subscribe', { schema: routeSchemas.notificationsPushSubscribePost }, async (request, reply) => {
    if (!isWebPushConfigured()) {
      return reply.status(503).send(errorBody({ request, code: 'PUSH_DISABLED', message: 'Web Push is not configured' }));
    }
    const userId = await requireUserId(app, request);
    const body = pushSubscribeBodySchema.parse(request.body ?? {});
    const userAgent = typeof request.headers['user-agent'] === 'string' ? request.headers['user-agent'].slice(0, 512) : null;

    await prisma.pushSubscription.upsert({
      where: { endpoint: body.endpoint },
      create: {
        userId,
        endpoint: body.endpoint,
        p256dh: body.keys.p256dh,
        auth: body.keys.auth,
        userAgent,
      },
      update: {
        userId,
        p256dh: body.keys.p256dh,
        auth: body.keys.auth,
        userAgent,
      },
    });

    return reply.send({ ok: true });
  });

  app.post('/notifications/push/unsubscribe', { schema: routeSchemas.notificationsPushUnsubscribePost }, async (request, reply) => {
    const userId = await requireUserId(app, request);
    const body = z.object({ endpoint: z.string().min(8) }).parse(request.body ?? {});
    await prisma.pushSubscription.deleteMany({
      where: { userId, endpoint: body.endpoint },
    });
    return reply.send({ ok: true });
  });

  app.get('/notifications', { schema: routeSchemas.notificationsListGet }, async (request, reply) => {
    const userId = await requireUserId(app, request);
    const limitRaw = request.query?.limit;
    const limit = Math.max(1, Math.min(100, Number(limitRaw ?? 50)));

    const rows = await prisma.userNotification.findMany({
      where: {
        userId,
        type: { in: FEED_NOTIFICATION_TYPES },
      },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });

    return reply.send({
      notifications: rows.map(serializeUserNotification),
    });
  });

  app.post('/notifications/mark-read', { schema: routeSchemas.notificationsMarkReadPost }, async (request, reply) => {
    const userId = await requireUserId(app, request);
    const body = z
      .object({
        all: z.boolean().optional(),
        ids: z.array(z.string().uuid()).optional(),
      })
      .parse(request.body ?? {});

    const now = new Date();

    if (body.all === true) {
      await prisma.userNotification.updateMany({
        where: { userId, readAt: null },
        data: { readAt: now },
      });
      return reply.send({ ok: true });
    }

    if (!body.ids?.length) {
      return reply.status(400).send(errorBody({ request, code: 'INVALID_BODY', message: 'ids or all required' }));
    }

    await prisma.userNotification.updateMany({
      where: { userId, id: { in: body.ids } },
      data: { readAt: now },
    });

    return reply.send({ ok: true });
  });

  app.delete('/notifications/:notificationId', { schema: routeSchemas.notificationsByIdDelete }, async (request, reply) => {
    const userId = await requireUserId(app, request);
    const { notificationId } = z.object({ notificationId: z.string().uuid() }).parse(request.params);

    const result = await prisma.userNotification.deleteMany({
      where: { userId, id: notificationId },
    });

    if (result.count === 0) {
      return reply.status(404).send(errorBody({ request, code: 'NOT_FOUND', message: 'Not found' }));
    }

    return reply.status(204).send();
  });

  app.post('/notifications/clear', { schema: routeSchemas.notificationsClearPost }, async (request, reply) => {
    const userId = await requireUserId(app, request);
    await prisma.userNotification.deleteMany({ where: { userId } });
    return reply.send({ ok: true });
  });
}

module.exports = { registerNotificationsRoutes };
