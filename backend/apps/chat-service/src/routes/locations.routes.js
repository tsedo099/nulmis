const { z } = require('zod');
const { prisma } = require('../lib/prisma');
const { requireUserId } = require('../lib/auth');
const routeSchemas = require('../lib/chatRouteSchemas');
const { errorBody } = require('../lib/errors');
const { createAndEmitUserNotification } = require('../lib/userNotifications');

const LIVE_ACTIVE_WINDOW_MS = 35_000;

const historyLocationSchema = z.object({
  lat: z.number().gte(-90).lte(90),
  lng: z.number().gte(-180).lte(180),
});

const liveLocationSchema = z.object({
  lat: z.number().gte(-90).lte(90),
  lng: z.number().gte(-180).lte(180),
  inviteId: z.string().uuid().optional(),
});

const shareInviteSchema = z.object({
  targetUserId: z.string().uuid(),
});

function serializeUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    username: user.username,
    email: user.email,
    profileImageUrl: user.profileImageUrl,
  };
}

function serializePresence(row) {
  if (!row) return null;
  return {
    lat: row.lat,
    lng: row.lng,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function getPeerFromShare(share, currentUserId) {
  return share.inviterId === currentUserId ? share.invitee : share.inviter;
}

function serializeShare(share, currentUserId, activePresenceByUserId, rawPresenceByUserId) {
  const peer = getPeerFromShare(share, currentUserId);
  const activePresence = peer?.id ? activePresenceByUserId.get(peer.id) || null : null;
  const rawPresence = peer?.id ? rawPresenceByUserId.get(peer.id) || null : null;

  return {
    id: share.id,
    status: share.status,
    invitedByUserId: share.inviterId,
    acceptedAt: share.acceptedAt ? share.acceptedAt.toISOString() : null,
    createdAt: share.createdAt.toISOString(),
    updatedAt: share.updatedAt.toISOString(),
    peer: serializeUser(peer),
    liveLocation: serializePresence(activePresence),
    sharingActive: Boolean(activePresence),
    lastSeenAt: rawPresence ? rawPresence.updatedAt.toISOString() : null,
  };
}

async function hasAcceptedFriendship(userId, targetUserId) {
  const row = await prisma.friend.findFirst({
    where: {
      status: 'accepted',
      OR: [
        { userId, friendId: targetUserId },
        { userId: targetUserId, friendId: userId },
      ],
    },
    select: { id: true },
  });

  return Boolean(row);
}

async function findExistingShare(userId, targetUserId) {
  return prisma.liveLocationShare.findFirst({
    where: {
      OR: [
        { inviterId: userId, inviteeId: targetUserId },
        { inviterId: targetUserId, inviteeId: userId },
      ],
    },
    include: {
      inviter: { select: { id: true, username: true, email: true, profileImageUrl: true } },
      invitee: { select: { id: true, username: true, email: true, profileImageUrl: true } },
    },
  });
}

async function registerLocationsRoutes(app, deps = {}) {
  const getIo = typeof deps.getIo === 'function' ? deps.getIo : () => deps.io ?? null;

  app.post('/locations', { schema: routeSchemas.locationsPost }, async (request, reply) => {
    const userId = await requireUserId(app, request);
    const body = historyLocationSchema.parse(request.body);

    const loc = await prisma.location.create({
      data: { userId, lat: body.lat, lng: body.lng },
    });

    return reply.status(201).send({
      location: {
        id: loc.id,
        lat: loc.lat,
        lng: loc.lng,
        createdAt: loc.createdAt,
      },
    });
  });

  app.get('/locations/me', { schema: routeSchemas.locationsMeGet }, async (request, reply) => {
    const userId = await requireUserId(app, request);
    const limitRaw = request.query?.limit;
    const limit = Math.max(1, Math.min(100, Number(limitRaw ?? 50)));

    const locations = await prisma.location.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: limit,
      select: { id: true, lat: true, lng: true, createdAt: true },
    });

    return reply.send({ locations });
  });

  app.post('/locations/live', { schema: routeSchemas.locationsLivePost }, async (request, reply) => {
    const userId = await requireUserId(app, request);
    const body = liveLocationSchema.parse(request.body ?? {});

    const liveLocation = await prisma.liveLocationPresence.upsert({
      where: { userId },
      create: {
        userId,
        lat: body.lat,
        lng: body.lng,
      },
      update: {
        lat: body.lat,
        lng: body.lng,
      },
    });

    let acceptedShareId = null;

    if (body.inviteId) {
      const share = await prisma.liveLocationShare.findUnique({
        where: { id: body.inviteId },
        select: {
          id: true,
          inviterId: true,
          inviteeId: true,
          status: true,
          acceptedAt: true,
        },
      });

      if (share && share.inviteeId === userId) {
        if (share.status !== 'active') {
          const updated = await prisma.liveLocationShare.update({
            where: { id: share.id },
            data: {
              status: 'active',
              acceptedAt: share.acceptedAt || new Date(),
            },
            select: { id: true },
          });
          acceptedShareId = updated.id;
        } else {
          acceptedShareId = share.id;
        }
      }
    }

    return reply.send({
      liveLocation: serializePresence(liveLocation),
      acceptedShareId,
    });
  });

  app.get('/locations/live/state', { schema: routeSchemas.locationsLiveStateGet }, async (request, reply) => {
    const userId = await requireUserId(app, request);
    const shares = await prisma.liveLocationShare.findMany({
      where: {
        OR: [{ inviterId: userId }, { inviteeId: userId }],
      },
      include: {
        inviter: { select: { id: true, username: true, email: true, profileImageUrl: true } },
        invitee: { select: { id: true, username: true, email: true, profileImageUrl: true } },
      },
      orderBy: { updatedAt: 'desc' },
    });

    const peerIds = [...new Set(
      shares
        .filter((share) => share.status === 'active')
        .map((share) => (share.inviterId === userId ? share.inviteeId : share.inviterId))
        .filter(Boolean),
    )];

    const peerPresences = peerIds.length
      ? await prisma.liveLocationPresence.findMany({
          where: {
            userId: { in: peerIds },
          },
          select: {
            userId: true,
            lat: true,
            lng: true,
            createdAt: true,
            updatedAt: true,
          },
        })
      : [];

    const rawPresenceByUserId = new Map(peerPresences.map((row) => [row.userId, row]));
    const activeCutoff = new Date(Date.now() - LIVE_ACTIVE_WINDOW_MS);
    const activePresenceByUserId = new Map(
      peerPresences
        .filter((row) => row.updatedAt >= activeCutoff)
        .map((row) => [row.userId, row]),
    );

    const selfPresence = await prisma.liveLocationPresence.findUnique({
      where: { userId },
      select: {
        userId: true,
        lat: true,
        lng: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    const peers = shares
      .filter((share) => share.status === 'active')
      .map((share) => serializeShare(share, userId, activePresenceByUserId, rawPresenceByUserId));

    const incomingInvites = shares
      .filter((share) => share.status === 'pending' && share.inviteeId === userId)
      .map((share) => ({
        id: share.id,
        status: share.status,
        invitedByUserId: share.inviterId,
        createdAt: share.createdAt.toISOString(),
        updatedAt: share.updatedAt.toISOString(),
        peer: serializeUser(share.inviter),
      }));

    const outgoingInvites = shares
      .filter((share) => share.status === 'pending' && share.inviterId === userId)
      .map((share) => ({
        id: share.id,
        status: share.status,
        invitedByUserId: share.inviterId,
        createdAt: share.createdAt.toISOString(),
        updatedAt: share.updatedAt.toISOString(),
        peer: serializeUser(share.invitee),
      }));

    return reply.send({
      me: {
        sharingActive: Boolean(selfPresence && selfPresence.updatedAt >= activeCutoff),
        liveLocation: selfPresence && selfPresence.updatedAt >= activeCutoff ? serializePresence(selfPresence) : null,
        lastSeenAt: selfPresence ? selfPresence.updatedAt.toISOString() : null,
      },
      peers,
      incomingInvites,
      outgoingInvites,
    });
  });

  app.post('/locations/share-invites', { schema: routeSchemas.locationsShareInvitesPost }, async (request, reply) => {
    const userId = await requireUserId(app, request);
    const body = shareInviteSchema.parse(request.body ?? {});

    if (body.targetUserId === userId) {
      return reply.status(400).send(errorBody({ request, code: 'INVALID_TARGET', message: 'Invalid target' }));
    }

    const targetUser = await prisma.user.findUnique({
      where: { id: body.targetUserId },
      select: { id: true, username: true, email: true, profileImageUrl: true },
    });

    if (!targetUser) {
      return reply.status(404).send(errorBody({ request, code: 'USER_NOT_FOUND', message: 'User not found' }));
    }

    const acceptedFriendship = await hasAcceptedFriendship(userId, body.targetUserId);
    if (!acceptedFriendship) {
      return reply
        .status(403)
        .send(errorBody({ request, code: 'FRIEND_REQUIRED', message: 'Accepted friendship required' }));
    }

    const inviter = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, username: true, email: true, profileImageUrl: true },
    });

    const existing = await findExistingShare(userId, body.targetUserId);

    let share;
    let created = false;

    if (!existing) {
      share = await prisma.liveLocationShare.create({
        data: {
          inviterId: userId,
          inviteeId: body.targetUserId,
          status: 'pending',
        },
        include: {
          inviter: { select: { id: true, username: true, email: true, profileImageUrl: true } },
          invitee: { select: { id: true, username: true, email: true, profileImageUrl: true } },
        },
      });
      created = true;
    } else if (existing.status === 'active') {
      share = existing;
    } else {
      share = await prisma.liveLocationShare.update({
        where: { id: existing.id },
        data: {
          inviterId: userId,
          inviteeId: body.targetUserId,
          status: 'pending',
          acceptedAt: null,
        },
        include: {
          inviter: { select: { id: true, username: true, email: true, profileImageUrl: true } },
          invitee: { select: { id: true, username: true, email: true, profileImageUrl: true } },
        },
      });
    }

    if (share.status !== 'active') {
      try {
        await createAndEmitUserNotification(prisma, getIo(), {
          userId: body.targetUserId,
          type: 'live_location_invite',
          meta: {
            shareId: share.id,
            inviterId: userId,
            inviterName: inviter?.username || inviter?.email || 'Member',
          },
          sourceKey: `live_location_invite:${share.id}:${userId}`,
          throttleMs: null,
        });
      } catch {
        /* non-fatal */
      }
    }

    return reply.status(created ? 201 : 200).send({
      share: serializeShare(share, userId, new Map(), new Map()),
    });
  });
}

module.exports = { registerLocationsRoutes };
