const { z } = require('zod');
const { AccessToken } = require('livekit-server-sdk');

const { config } = require('../config');
const { requireUserId } = require('../lib/auth');
const { prisma } = require('../lib/prisma');
const routeSchemas = require('../lib/chatRouteSchemas');
const { errorBody } = require('../lib/errors');

const tokenBodySchema = z.object({
  roomName: z.string().min(1).max(120).optional(),
  mode: z.enum(['audio', 'video']).default('video')
});

async function registerCallsRoutes(app) {
  app.post('/calls/token', { schema: routeSchemas.callsTokenPost }, async (request, reply) => {
    let userId;
    try {
      userId = await requireUserId(app, request);
    } catch {
      return reply.status(401).send(errorBody({ request, code: 'UNAUTHORIZED', message: 'Unauthorized' }));
    }

    if (!config.LIVEKIT_URL || !config.LIVEKIT_API_KEY || !config.LIVEKIT_API_SECRET) {
      return reply.status(503).send(
        errorBody({
          request,
          code: 'LIVEKIT_NOT_CONFIGURED',
          message: 'Set LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET in backend/.env'
        })
      );
    }

    const body = tokenBodySchema.parse(request.body ?? {});
    const roomName = (body.roomName || `room-${userId}`).replace(/[^a-zA-Z0-9:_-]/g, '_');
    const mode = body.mode;

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { username: true, email: true }
    });
    const identity = user?.username || user?.email || userId;

    const at = new AccessToken(config.LIVEKIT_API_KEY, config.LIVEKIT_API_SECRET, {
      identity,
      ttl: '1h'
    });

    at.addGrant({
      roomJoin: true,
      room: roomName,
      canPublish: true,
      canSubscribe: true
    });

    return reply.send({
      token: await at.toJwt(),
      serverUrl: config.LIVEKIT_URL,
      roomName,
      mode
    });
  });
}

module.exports = { registerCallsRoutes };
