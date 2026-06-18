const { z } = require('zod');
const { prisma } = require('../lib/prisma');
const { requireUserId } = require('../lib/auth');
const {
  beginIdempotentRequest,
  finishIdempotentRequest,
  cancelIdempotentRequest
} = require('../lib/idempotency');
const { writeAuditLog } = require('../lib/audit');
const { roomForUser } = require('../lib/socketRooms');
const routeSchemas = require('../lib/chatRouteSchemas');
const { errorBody } = require('../lib/errors');
const { createAndEmitUserNotification } = require('../lib/userNotifications');

async function registerChannelsRoutes(app, deps = {}) {
  const getIo = typeof deps.getIo === 'function' ? deps.getIo : () => deps.io ?? null;
  function mapMember(member) {
    return {
      id: member.user.id,
      username: member.user.username,
      email: member.user.email,
      profileImageUrl: member.user.profileImageUrl,
      canSendMessages: member.canSendMessages !== false
    };
  }

  const dmBodySchema = z.object({
    withUserId: z.string().uuid().optional(),
    withUsername: z.string().min(3).max(64).optional()
  }).refine((v) => !!(v.withUserId || v.withUsername), {
    message: 'withUserId or withUsername is required'
  });

  const groupBodySchema = z.object({
    name: z.string().min(1).max(64),
    memberIds: z.array(z.string().uuid()).max(200).optional(),
    memberUsernames: z.array(z.string().min(3).max(64)).max(200).optional()
  });

  const patchChannelSchema = z.object({
    name: z.string().min(1).max(64)
  });

  const addMembersSchema = z.object({
    userIds: z.array(z.string().uuid()).min(1).max(100)
  });
  const patchMemberSchema = z.object({
    canSendMessages: z.boolean()
  });

  async function requireMembership(channelId, userId) {
    const m = await prisma.channelMember.findUnique({
      where: { channelId_userId: { channelId, userId } }
    });
    if (!m) throw new Error('FORBIDDEN');
  }

  async function userHasAnyRole(userId, roleNames) {
    const roleLink = await prisma.userRole.findFirst({
      where: {
        userId,
        role: {
          roleName: { in: roleNames }
        }
      },
      select: { id: true }
    });
    return Boolean(roleLink);
  }

  app.post('/channels/dm', { schema: routeSchemas.channelsDmPost }, async (request, reply) => {
    const userId = await requireUserId(app, request);
    const body = dmBodySchema.parse(request.body);
    let targetUserId = body.withUserId;
    if (!targetUserId && body.withUsername) {
      const user = await prisma.user.findUnique({
        where: { username: body.withUsername },
        select: { id: true }
      });
      if (!user) return reply.status(404).send(errorBody({ request, code: 'USER_NOT_FOUND', message: 'User not found' }));
      targetUserId = user.id;
    }
    if (!targetUserId) return reply.status(400).send(errorBody({ request, code: 'INVALID_USER', message: 'Invalid user' }));

    if (targetUserId === userId) {
      return reply.status(400).send(errorBody({ request, code: 'INVALID_USER', message: 'Invalid user' }));
    }

    const dmKey = [userId, targetUserId].sort().join(':');
    const idem = await beginIdempotentRequest({
      scope: `channels:dm:${dmKey}`,
      userId,
      request
    });
    if (idem.mode === 'replay') return reply.status(idem.replay.statusCode).send(idem.replay.body);
    if (idem.mode === 'in_progress') {
      return reply
        .status(409)
        .send(errorBody({ request, code: 'IDEMPOTENCY_IN_PROGRESS', message: 'Idempotent request in progress' }));
    }

    try {
      const result = await prisma.$transaction(async (tx) => {
        const existing = await tx.channel.findUnique({ where: { dmKey } });
        if (existing) {
          const targetUser = await tx.user.findUnique({
            where: { id: targetUserId },
            select: { id: true, username: true, email: true, profileImageUrl: true }
          });
          return {
            statusCode: 200,
            body: {
              channel: {
                id: existing.id,
                type: existing.type,
                peer: targetUser
              }
            }
          };
        }

        const channel = await tx.channel.create({
          data: {
            type: 'dm',
            dmKey,
            members: {
              create: [{ userId }, { userId: targetUserId }]
            }
          },
          include: {
            members: {
              include: {
                user: {
                  select: { id: true, username: true, email: true, profileImageUrl: true }
                }
              }
            }
          }
        });

        return {
          statusCode: 201,
          body: {
            channel: {
              id: channel.id,
              type: channel.type,
              members: channel.members.map(mapMember),
              peer: channel.members.map(mapMember).find((member) => member.id !== userId) ?? null
            }
          }
        };
      });

      await finishIdempotentRequest(idem, result);
      const io = getIo();
      if (io && result.body?.channel) {
        const envelope = { channel: result.body.channel, initiatedByUserId: userId };
        io.to(roomForUser(userId)).emit('channelCreated', envelope);
        io.to(roomForUser(targetUserId)).emit('channelCreated', envelope);
      }
      await writeAuditLog({
        actorUserId: userId,
        action: 'channel.dm.create',
        subject: 'Channel',
        subjectId: result.body?.channel?.id ?? null
      });
      return reply.status(result.statusCode).send(result.body);
    } catch (err) {
      // Race on unique dmKey can happen on concurrent requests; make it retry-safe.
      if (err?.code === 'P2002') {
        const existing = await prisma.channel.findUnique({ where: { dmKey } });
        if (existing) {
          const targetUser = await prisma.user.findUnique({
            where: { id: targetUserId },
            select: { id: true, username: true, email: true, profileImageUrl: true }
          });
          const bodyOut = { channel: { id: existing.id, type: existing.type, peer: targetUser } };
          await finishIdempotentRequest(idem, { statusCode: 200, body: bodyOut });
          return reply.send(bodyOut);
        }
      }
      await cancelIdempotentRequest(idem);
      throw err;
    }
  });

  app.post('/channels/group', { schema: routeSchemas.channelsGroupPost }, async (request, reply) => {
    const userId = await requireUserId(app, request);
    const body = groupBodySchema.parse(request.body);
    let resolvedIds = body.memberIds ?? [];
    if (body.memberUsernames?.length) {
      const users = await prisma.user.findMany({
        where: { username: { in: body.memberUsernames } },
        select: { id: true, username: true }
      });
      const found = new Set(users.map((u) => u.username));
      const missing = body.memberUsernames.filter((u) => !found.has(u));
      if (missing.length > 0) {
        return reply.status(400).send(
          errorBody({
            request,
            code: 'UNKNOWN_USERNAMES',
            message: 'Unknown usernames',
            details: { missingUsernames: missing }
          })
        );
      }
      resolvedIds = [...resolvedIds, ...users.map((u) => u.id)];
    }

    const memberIds = Array.from(new Set([userId, ...resolvedIds]));
    const idem = await beginIdempotentRequest({
      scope: `channels:group:${body.name}`,
      userId,
      request
    });
    if (idem.mode === 'replay') return reply.status(idem.replay.statusCode).send(idem.replay.body);
    if (idem.mode === 'in_progress') {
      return reply
        .status(409)
        .send(errorBody({ request, code: 'IDEMPOTENCY_IN_PROGRESS', message: 'Idempotent request in progress' }));
    }

    try {
      const channel = await prisma.$transaction(async (tx) =>
        tx.channel.create({
          data: {
            type: 'group',
            name: body.name,
            members: {
              create: memberIds.map((id) => ({ userId: id }))
            }
          }
        })
      );

      const payload = { channel: { id: channel.id, name: channel.name, type: channel.type, membersCount: memberIds.length } };
      try {
        const io = getIo();
        const creator = await prisma.user.findUnique({
          where: { id: userId },
          select: { username: true, email: true },
        });
        for (const memberId of memberIds) {
          if (memberId === userId) continue;
          await createAndEmitUserNotification(prisma, io, {
            userId: memberId,
            type: 'group_request',
            meta: {
              channelId: channel.id,
              channelName: channel.name,
              addedByUserId: userId,
              addedByUsername: creator?.username ?? creator?.email ?? null,
            },
            sourceKey: `group_request:${channel.id}:${memberId}`,
            throttleMs: null,
          });
        }
      } catch {
        /* non-fatal */
      }
      await finishIdempotentRequest(idem, { statusCode: 201, body: payload });
      await writeAuditLog({
        actorUserId: userId,
        action: 'channel.group.create',
        subject: 'Channel',
        subjectId: channel.id
      });
      return reply.status(201).send(payload);
    } catch (err) {
      await cancelIdempotentRequest(idem);
      throw err;
    }
  });

  app.get('/channels', { schema: routeSchemas.channelsListGet }, async (request, reply) => {
    const userId = await requireUserId(app, request);
    const limitRaw = request.query?.limit;
    const limit = Math.max(1, Math.min(50, Number(limitRaw ?? 20)));
    const cursorRaw = request.query?.cursor;
    const cursor = typeof cursorRaw === 'string' && cursorRaw.trim() ? cursorRaw.trim() : null;
    let cursorDate = null;
    if (cursor) {
      const parsed = new Date(cursor);
      if (Number.isNaN(parsed.getTime())) {
        return reply.status(400).send(errorBody({ request, code: 'INVALID_CURSOR', message: 'Invalid cursor' }));
      }
      cursorDate = parsed;
    }

    const channels = await prisma.channel.findMany({
      where: {
        members: { some: { userId } },
        ...(cursorDate ? { updatedAt: { lt: cursorDate } } : {})
      },
      select: {
        id: true,
        name: true,
        type: true,
        updatedAt: true,
        members: {
          select: {
            canSendMessages: true,
            user: {
              select: { id: true, username: true, email: true, profileImageUrl: true }
            }
          }
        },
        _count: { select: { members: true } }
      },
      orderBy: { updatedAt: 'desc' },
      take: limit + 1
    });
    const hasMore = channels.length > limit;
    const page = hasMore ? channels.slice(0, limit) : channels;
    const nextCursor = hasMore ? page[page.length - 1].updatedAt.toISOString() : null;

    return reply.send({
      channels: page.map((c) => ({
        id: c.id,
        name:
          c.type === 'dm'
            ? (c.members.map(mapMember).find((member) => member.id !== userId)?.username ?? c.name)
            : c.name,
        type: c.type,
        membersCount: c._count.members,
        members: c.members.map(mapMember),
        peer: c.type === 'dm' ? (c.members.map(mapMember).find((member) => member.id !== userId) ?? null) : null
      })),
      nextCursor
    });
  });

  app.get('/channels/:channelId', { schema: routeSchemas.channelByIdGet }, async (request, reply) => {
    const userId = await requireUserId(app, request);
    const { channelId } = request.params;

    const membership = await prisma.channelMember.findUnique({
      where: { channelId_userId: { channelId, userId } }
    });
    if (!membership) return reply.status(403).send(errorBody({ request, code: 'FORBIDDEN', message: 'Forbidden' }));

    const channel = await prisma.channel.findUnique({
      where: { id: channelId },
      include: {
        members: {
          include: {
            canSendMessages: true,
            user: {
              select: { id: true, username: true, email: true, profileImageUrl: true }
            }
          }
        }
      }
    });
    if (!channel) return reply.status(404).send(errorBody({ request, code: 'NOT_FOUND', message: 'Not found' }));

    return reply.send({
      channel: {
        id: channel.id,
        name: channel.name,
        type: channel.type,
        members: channel.members.map(mapMember),
        peer: channel.type === 'dm' ? (channel.members.map(mapMember).find((member) => member.id !== userId) ?? null) : null
      }
    });
  });

  app.patch('/channels/:channelId', { schema: routeSchemas.channelPatch }, async (request, reply) => {
    const userId = await requireUserId(app, request);
    const { channelId } = request.params;
    try {
      await requireMembership(channelId, userId);
    } catch {
      return reply.status(403).send(errorBody({ request, code: 'FORBIDDEN', message: 'Forbidden' }));
    }

    const channel = await prisma.channel.findUnique({ where: { id: channelId } });
    if (!channel) return reply.status(404).send(errorBody({ request, code: 'NOT_FOUND', message: 'Not found' }));
    if (channel.type !== 'group') {
      return reply.status(400).send(errorBody({ request, code: 'NOT_GROUP', message: 'Not a group channel' }));
    }

    const body = patchChannelSchema.parse(request.body);
    const updated = await prisma.channel.update({
      where: { id: channelId },
      data: { name: body.name }
    });

    return reply.send({
      channel: { id: updated.id, name: updated.name, type: updated.type }
    });
  });

  app.post('/channels/:channelId/members', { schema: routeSchemas.channelMembersPost }, async (request, reply) => {
    const userId = await requireUserId(app, request);
    const { channelId } = request.params;
    try {
      await requireMembership(channelId, userId);
    } catch {
      return reply.status(403).send(errorBody({ request, code: 'FORBIDDEN', message: 'Forbidden' }));
    }

    const body = addMembersSchema.parse(request.body);
    try {
      const toAdd = await prisma.$transaction(async (tx) => {
        const channel = await tx.channel.findUnique({
          where: { id: channelId },
          include: { members: true }
        });
        if (!channel) return { error: 'NOT_FOUND' };
        if (channel.type !== 'group') return { error: 'NOT_GROUP' };

        const existing = new Set(channel.members.map((m) => m.userId));
        const next = body.userIds.filter((id) => !existing.has(id));
        if (next.length === 0) return { addedUserIds: [] };

        await tx.channelMember.createMany({
          data: next.map((uid) => ({ channelId, userId: uid })),
          skipDuplicates: true
        });
        return { addedUserIds: next };
      });

      if (toAdd.error === 'NOT_FOUND') {
        return reply.status(404).send(errorBody({ request, code: 'NOT_FOUND', message: 'Not found' }));
      }
      if (toAdd.error === 'NOT_GROUP') {
        return reply.status(400).send(errorBody({ request, code: 'NOT_GROUP', message: 'Not a group channel' }));
      }
      return reply.status(201).send({ addedUserIds: toAdd.addedUserIds });
    } catch {
      return reply.status(400).send(errorBody({ request, code: 'INVALID_MEMBER', message: 'Invalid member' }));
    }
  });

  app.delete('/channels/:channelId/members/me', { schema: routeSchemas.channelMemberMeDelete }, async (request, reply) => {
    const userId = await requireUserId(app, request);
    const { channelId } = request.params;
    try {
      await requireMembership(channelId, userId);
    } catch {
      return reply.status(403).send(errorBody({ request, code: 'FORBIDDEN', message: 'Forbidden' }));
    }

    await prisma.channelMember.delete({
      where: { channelId_userId: { channelId, userId } }
    });

    const remaining = await prisma.channelMember.count({ where: { channelId } });
    if (remaining === 0) {
      await prisma.channel.delete({ where: { id: channelId } });
    }

    return reply.status(204).send();
  });

  app.patch('/channels/:channelId/members/:targetUserId', { schema: routeSchemas.channelMemberTargetPatch }, async (request, reply) => {
    const userId = await requireUserId(app, request);
    const { channelId, targetUserId } = request.params;
    const body = patchMemberSchema.parse(request.body);

    if (targetUserId === userId) {
      return reply.status(400).send(
        errorBody({
          request,
          code: 'CANNOT_UPDATE_SELF_MEMBER_SETTINGS',
          message: 'You cannot change your own group chat send setting'
        })
      );
    }

    try {
      await requireMembership(channelId, userId);
    } catch {
      return reply.status(403).send(errorBody({ request, code: 'FORBIDDEN', message: 'Forbidden' }));
    }

    const hasElevatedRole = await userHasAnyRole(userId, ['admin', 'subadmin']);
    if (!hasElevatedRole) {
      return reply.status(403).send(
        errorBody({
          request,
          code: 'INSUFFICIENT_PERMISSIONS',
          message: 'Only admin or subadmin can update member chat access'
        })
      );
    }

    const channel = await prisma.channel.findUnique({ where: { id: channelId } });
    if (!channel) return reply.status(404).send(errorBody({ request, code: 'NOT_FOUND', message: 'Not found' }));
    if (channel.type !== 'group') {
      return reply.status(400).send(errorBody({ request, code: 'NOT_GROUP', message: 'Not a group channel' }));
    }

    const targetMember = await prisma.channelMember.findUnique({
      where: { channelId_userId: { channelId, userId: targetUserId } },
      include: {
        user: {
          select: { id: true, username: true, email: true, profileImageUrl: true }
        }
      }
    });
    if (!targetMember) {
      return reply.status(404).send(errorBody({ request, code: 'NOT_MEMBER', message: 'User is not a member' }));
    }

    const updated = await prisma.channelMember.update({
      where: { channelId_userId: { channelId, userId: targetUserId } },
      data: { canSendMessages: body.canSendMessages },
      include: {
        user: {
          select: { id: true, username: true, email: true, profileImageUrl: true }
        }
      }
    });

    return reply.send({ member: mapMember(updated) });
  });

  app.delete('/channels/:channelId/members/:targetUserId', { schema: routeSchemas.channelMemberTargetDelete }, async (request, reply) => {
    const userId = await requireUserId(app, request);
    const { channelId, targetUserId } = request.params;

    if (targetUserId === userId) {
      return reply
        .status(400)
        .send(errorBody({ request, code: 'USE_MEMBERS_ME', message: 'Use DELETE /channels/:id/members/me' }));
    }

    try {
      await requireMembership(channelId, userId);
    } catch {
      return reply.status(403).send(errorBody({ request, code: 'FORBIDDEN', message: 'Forbidden' }));
    }

    const channel = await prisma.channel.findUnique({ where: { id: channelId } });
    if (!channel) return reply.status(404).send(errorBody({ request, code: 'NOT_FOUND', message: 'Not found' }));
    if (channel.type !== 'group') {
      return reply.status(400).send(errorBody({ request, code: 'NOT_GROUP', message: 'Not a group channel' }));
    }

    const targetMember = await prisma.channelMember.findUnique({
      where: { channelId_userId: { channelId, userId: targetUserId } }
    });
    if (!targetMember) {
      return reply.status(404).send(errorBody({ request, code: 'NOT_MEMBER', message: 'User is not a member' }));
    }

    await prisma.channelMember.delete({
      where: { channelId_userId: { channelId, userId: targetUserId } }
    });

    const remaining = await prisma.channelMember.count({ where: { channelId } });
    if (remaining === 0) {
      await prisma.channel.delete({ where: { id: channelId } });
    }

    return reply.status(204).send();
  });

  app.delete('/channels/:channelId', { schema: routeSchemas.channelDelete }, async (request, reply) => {
    const userId = await requireUserId(app, request);
    const { channelId } = request.params;
    try {
      await requireMembership(channelId, userId);
    } catch {
      return reply.status(403).send(errorBody({ request, code: 'FORBIDDEN', message: 'Forbidden' }));
    }

    const channel = await prisma.channel.findUnique({ where: { id: channelId } });
    if (!channel) return reply.status(404).send(errorBody({ request, code: 'NOT_FOUND', message: 'Not found' }));

    await prisma.channel.delete({ where: { id: channelId } });
    await writeAuditLog({
      actorUserId: userId,
      action: 'channel.delete',
      subject: 'Channel',
      subjectId: channelId
    });

    return reply.status(204).send();
  });
}

module.exports = { registerChannelsRoutes };

