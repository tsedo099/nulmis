const { z } = require('zod');
const { prisma } = require('../lib/prisma');
const { requireUserId } = require('../lib/auth');
const routeSchemas = require('../lib/chatRouteSchemas');
const { errorBody } = require('../lib/errors');
const { roomForUser } = require('../lib/socketRooms');
const { createAndEmitUserNotification } = require('../lib/userNotifications');

function serializeFriendship(f, me, otherUser = null) {
  const otherUserId = f.userId === me ? f.friendId : f.userId;
  const row = {
    id: f.id,
    otherUserId,
    status: f.status,
    direction: f.userId === me ? 'outgoing' : 'incoming',
    createdAt: f.createdAt
  };
  if (otherUser) {
    row.otherUser = {
      id: otherUser.id,
      username: otherUser.username,
      email: otherUser.email,
      profileImageUrl: otherUser.profileImageUrl
    };
  }
  return row;
}

async function registerFriendsRoutes(app, deps = {}) {
  const getIo = typeof deps.getIo === 'function' ? deps.getIo : () => deps.io ?? null;
  const requestSchema = z.object({
    targetUserId: z.string().uuid()
  });

  async function notifyFriendAccepted({ requesterUserId, acceptedByUserId, friendshipId }) {
    const io = getIo();
    const acceptedBy = await prisma.user.findUnique({
      where: { id: acceptedByUserId },
      select: { id: true, username: true, email: true, profileImageUrl: true },
    });

    if (io) {
      io.to(roomForUser(requesterUserId)).emit('friendInviteAccepted', {
        friendshipId,
        acceptedBy,
      });
    }

    await createAndEmitUserNotification(prisma, io, {
      userId: requesterUserId,
      type: 'crew_info',
      meta: {
        friendshipId,
        acceptedByUserId,
        acceptedByUsername: acceptedBy?.username ?? null,
        title: 'Crew request accepted',
        message: `${acceptedBy?.username || acceptedBy?.email || 'Someone'} accepted your Crew+ request.`,
      },
      sourceKey: `crew_info:friend_accept:${friendshipId}`,
      throttleMs: null,
    });
  }

  app.post('/friends/request', { schema: routeSchemas.friendsRequestPost }, async (request, reply) => {
    const userId = await requireUserId(app, request);
    const body = requestSchema.parse(request.body);

    if (body.targetUserId === userId) {
      return reply.status(400).send(errorBody({ request, code: 'INVALID_TARGET', message: 'Invalid target' }));
    }

    const target = await prisma.user.findUnique({ where: { id: body.targetUserId }, select: { id: true } });
    if (!target) return reply.status(404).send(errorBody({ request, code: 'USER_NOT_FOUND', message: 'User not found' }));

    const anyBlocked = await prisma.friend.findFirst({
      where: {
        OR: [
          { userId, friendId: body.targetUserId, status: 'blocked' },
          { userId: body.targetUserId, friendId: userId, status: 'blocked' }
        ]
      }
    });
    if (anyBlocked) return reply.status(403).send(errorBody({ request, code: 'BLOCKED', message: 'Blocked' }));

    const existingMine = await prisma.friend.findUnique({
      where: { userId_friendId: { userId, friendId: body.targetUserId } }
    });
    if (existingMine?.status === 'accepted') {
      return reply.status(400).send(errorBody({ request, code: 'ALREADY_FRIENDS', message: 'Already friends' }));
    }
    if (existingMine?.status === 'blocked') {
      return reply.status(403).send(errorBody({ request, code: 'BLOCKED', message: 'Blocked' }));
    }
    if (existingMine?.status === 'pending') {
      return reply.send({ friendship: serializeFriendship(existingMine, userId) });
    }

    const incoming = await prisma.friend.findUnique({
      where: { userId_friendId: { userId: body.targetUserId, friendId: userId } }
    });
    if (incoming?.status === 'pending') {
      const accepted = await prisma.friend.update({
        where: { id: incoming.id },
        data: { status: 'accepted' }
      });
      try {
        await notifyFriendAccepted({
          requesterUserId: body.targetUserId,
          acceptedByUserId: userId,
          friendshipId: accepted.id,
        });
      } catch {
        /* non-fatal */
      }
      return reply.send({ friendship: serializeFriendship(accepted, userId), autoAccepted: true });
    }
    if (incoming?.status === 'blocked') {
      return reply.status(403).send(errorBody({ request, code: 'BLOCKED', message: 'Blocked' }));
    }

    const created = await prisma.friend.create({
      data: { userId, friendId: body.targetUserId, status: 'pending' }
    });
    const friendship = serializeFriendship(created, userId);
    try {
      const io = getIo();
      const fromUser = await prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, username: true, email: true }
      });
      if (io) {
        io.to(roomForUser(body.targetUserId)).emit('friendRequestReceived', {
          friendshipId: created.id,
          fromUserId: userId,
          fromUsername: fromUser?.username ?? null,
          fromEmail: fromUser?.email ?? null
        });
      }
      await createAndEmitUserNotification(prisma, io, {
        userId: body.targetUserId,
        type: 'friend_request',
        meta: {
          friendshipId: created.id,
          fromUserId: userId,
          fromUsername: fromUser?.username ?? null
        },
        sourceKey: `friend_request:${created.id}`,
        throttleMs: null
      });
    } catch {
      /* non-fatal: realtime notify optional */
    }
    return reply.status(201).send({ friendship });
  });

  app.get('/friends', { schema: routeSchemas.friendsListGet }, async (request, reply) => {
    const userId = await requireUserId(app, request);

    const rows = await prisma.friend.findMany({
      where: {
        OR: [{ userId }, { friendId: userId }]
      },
      orderBy: { updatedAt: 'desc' }
    });

    const otherIds = [...new Set(rows.map((r) => (r.userId === userId ? r.friendId : r.userId)))];
    const users =
      otherIds.length === 0
        ? []
        : await prisma.user.findMany({
            where: { id: { in: otherIds } },
            select: { id: true, username: true, email: true, profileImageUrl: true }
          });
    const userById = Object.fromEntries(users.map((u) => [u.id, u]));

    const withUser = (r) => serializeFriendship(r, userId, userById[r.userId === userId ? r.friendId : r.userId]);

    const friends = rows.filter((r) => r.status === 'accepted').map(withUser);
    const incoming = rows.filter((r) => r.status === 'pending' && r.friendId === userId).map(withUser);
    const outgoing = rows.filter((r) => r.status === 'pending' && r.userId === userId).map(withUser);
    const blocked = rows.filter((r) => r.status === 'blocked').map(withUser);

    return reply.send({ friends, incoming, outgoing, blocked });
  });

  app.post('/friends/:friendshipId/accept', { schema: routeSchemas.friendsAcceptPost }, async (request, reply) => {
    const userId = await requireUserId(app, request);
    const { friendshipId } = request.params;

    const f = await prisma.friend.findUnique({ where: { id: friendshipId } });
    if (!f) return reply.status(404).send(errorBody({ request, code: 'NOT_FOUND', message: 'Not found' }));
    if (f.friendId !== userId) {
      return reply.status(403).send(errorBody({ request, code: 'FORBIDDEN', message: 'Forbidden' }));
    }
    if (f.status !== 'pending') {
      return reply.status(400).send(errorBody({ request, code: 'INVALID_STATE', message: 'Invalid state' }));
    }

    const updated = await prisma.friend.update({
      where: { id: f.id },
      data: { status: 'accepted' }
    });
    try {
      await notifyFriendAccepted({
        requesterUserId: f.userId,
        acceptedByUserId: userId,
        friendshipId: updated.id,
      });
    } catch {
      /* non-fatal */
    }
    return reply.send({ friendship: serializeFriendship(updated, userId) });
  });

  app.delete('/friends/:friendshipId', { schema: routeSchemas.friendsByIdDelete }, async (request, reply) => {
    const userId = await requireUserId(app, request);
    const { friendshipId } = request.params;

    const f = await prisma.friend.findUnique({ where: { id: friendshipId } });
    if (!f) return reply.status(404).send(errorBody({ request, code: 'NOT_FOUND', message: 'Not found' }));
    if (f.userId !== userId && f.friendId !== userId) {
      return reply.status(403).send(errorBody({ request, code: 'FORBIDDEN', message: 'Forbidden' }));
    }

    await prisma.friend.delete({ where: { id: f.id } });
    return reply.status(204).send();
  });

  app.post('/friends/:friendshipId/block', { schema: routeSchemas.friendsBlockPost }, async (request, reply) => {
    const userId = await requireUserId(app, request);
    const { friendshipId } = request.params;

    const f = await prisma.friend.findUnique({ where: { id: friendshipId } });
    if (!f) return reply.status(404).send(errorBody({ request, code: 'NOT_FOUND', message: 'Not found' }));
    if (f.userId !== userId && f.friendId !== userId) {
      return reply.status(403).send(errorBody({ request, code: 'FORBIDDEN', message: 'Forbidden' }));
    }

    const updated = await prisma.friend.update({
      where: { id: f.id },
      data: { status: 'blocked' }
    });
    return reply.send({ friendship: serializeFriendship(updated, userId) });
  });

  app.post('/friends/block-user', { schema: routeSchemas.friendsBlockUserPost }, async (request, reply) => {
    const userId = await requireUserId(app, request);
    const body = requestSchema.parse(request.body ?? {});

    if (body.targetUserId === userId) {
      return reply.status(400).send(errorBody({ request, code: 'INVALID_TARGET', message: 'Invalid target' }));
    }

    const target = await prisma.user.findUnique({
      where: { id: body.targetUserId },
      select: { id: true }
    });
    if (!target) {
      return reply.status(404).send(errorBody({ request, code: 'USER_NOT_FOUND', message: 'User not found' }));
    }

    const existingMine = await prisma.friend.findUnique({
      where: { userId_friendId: { userId, friendId: body.targetUserId } }
    });
    const existingIncoming = await prisma.friend.findUnique({
      where: { userId_friendId: { userId: body.targetUserId, friendId: userId } }
    });

    const targetRow = existingMine || existingIncoming;
    const blocked = targetRow
      ? await prisma.friend.update({
          where: { id: targetRow.id },
          data: { status: 'blocked' }
        })
      : await prisma.friend.create({
          data: {
            userId,
            friendId: body.targetUserId,
            status: 'blocked'
          }
        });

    return reply.send({ friendship: serializeFriendship(blocked, userId) });
  });
}

module.exports = { registerFriendsRoutes };
