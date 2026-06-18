const { z } = require('zod');
const { prisma } = require('../lib/prisma');
const { requireUserId } = require('../lib/auth');
const routeSchemas = require('../lib/chatRouteSchemas');

function serializeFriendship(friendship, currentUserId) {
  if (!friendship) return null;

  return {
    id: friendship.id,
    status: friendship.status,
    direction: friendship.userId === currentUserId ? 'outgoing' : 'incoming'
  };
}

async function registerUsersRoutes(app) {
  app.get('/users/search', { schema: routeSchemas.usersSearchGet }, async (request, reply) => {
    const currentUserId = await requireUserId(app, request);
    const qRaw = request.query?.q;
    const q = z.string().min(2).max(64).parse(qRaw);
    const limitRaw = request.query?.limit;
    const limit = Math.max(1, Math.min(20, Number(limitRaw ?? 10)));

    const users = await prisma.user.findMany({
      where: {
        id: { not: currentUserId },
        OR: [
          { username: { contains: q, mode: 'insensitive' } },
          { email: { contains: q, mode: 'insensitive' } }
        ]
      },
      orderBy: { username: 'asc' },
      take: limit,
      select: { id: true, username: true, email: true, profileImageUrl: true }
    });

    return reply.send({ users });
  });

  app.get('/users/:userId/profile', { schema: routeSchemas.usersProfileGet }, async (request, reply) => {
    const currentUserId = await requireUserId(app, request);
    const { userId } = z.object({ userId: z.string().uuid() }).parse(request.params ?? {});

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        username: true,
        email: true,
        profileImageUrl: true,
        profilePreviewTheme: true,
        profilePreviewAccent: true,
        profilePreviewBackgroundUrl: true,
        profileBannerColor: true,
        profileNameColor: true,
        subscription: {
          select: {
            status: true,
            expiresAt: true
          }
        }
      }
    });

    if (!user) {
      return reply.status(404).send({ error: 'NOT_FOUND' });
    }

    const friendship = await prisma.friend.findFirst({
      where: {
        OR: [
          { userId: currentUserId, friendId: userId },
          { userId, friendId: currentUserId }
        ]
      },
      orderBy: { updatedAt: 'desc' }
    });

    const subscriptionActive =
      user.subscription?.status === 'active' &&
      (!user.subscription.expiresAt || user.subscription.expiresAt.getTime() > Date.now());

    return reply.send({
      user: {
        id: user.id,
        username: user.username,
        email: user.email,
        profileImageUrl: user.profileImageUrl,
        profilePreviewTheme: user.profilePreviewTheme,
        profilePreviewAccent: user.profilePreviewAccent,
        profilePreviewBackgroundUrl: user.profilePreviewBackgroundUrl,
        profileBannerColor: user.profileBannerColor,
        profileNameColor: user.profileNameColor,
        subscription: {
          status: user.subscription?.status || 'inactive',
          active: Boolean(subscriptionActive)
        }
      },
      friendship: serializeFriendship(friendship, currentUserId),
      isCurrentUser: currentUserId === user.id
    });
  });
}

module.exports = { registerUsersRoutes };
