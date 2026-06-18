const { z } = require('zod');
const { prisma } = require('../lib/prisma');
const { requireUserId } = require('../lib/auth');
const { buildAbilityForUser } = require('../lib/ability');
const { redis } = require('../lib/redis');
const {
  invalidateChannelMessagesCache,
  getChannelMessagesVersion,
  messagesCacheKey
} = require('../lib/messageCache');
const { roomForChannel } = require('../lib/socketRooms');
const {
  beginIdempotentRequest,
  finishIdempotentRequest,
  cancelIdempotentRequest
} = require('../lib/idempotency');
const { writeAuditLog } = require('../lib/audit');
const routeSchemas = require('../lib/chatRouteSchemas');
const { errorBody } = require('../lib/errors');
const { uploadMessageFileBuffer } = require('../lib/messageFileStorage');
const DEFAULT_MAX_MESSAGE_FILE_SIZE = 25 * 1024 * 1024;
const SUBSCRIBER_MAX_MESSAGE_FILE_SIZE = 500 * 1024 * 1024;

async function streamToBuffer(stream) {
  const chunks = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

async function registerMessagesRoutes(app, deps = {}) {
  function mapReplyPreview(row) {
    if (!row) return null;
    return {
      id: row.id,
      content: row.content,
      attachment: row.attachmentUrl
        ? {
            url: row.attachmentUrl,
            name: row.attachmentName,
            contentType: row.attachmentContentType,
            size: row.attachmentSize,
          }
        : null,
      createdAt: row.createdAt,
      user: row.user
        ? {
            id: row.user.id,
            username: row.user.username,
            email: row.user.email,
            profileImageUrl: row.user.profileImageUrl
          }
        : null
    };
  }

  function mapMessage(row) {
    return {
      id: row.id,
      channelId: row.channelId,
      userId: row.userId,
      content: row.content,
      attachment: row.attachmentUrl
        ? {
            url: row.attachmentUrl,
            name: row.attachmentName,
            contentType: row.attachmentContentType,
            size: row.attachmentSize,
          }
        : null,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      replyTo: mapReplyPreview(row.replyTo),
      voicemail: null,
      user: row.user
        ? {
            id: row.user.id,
            username: row.user.username,
            email: row.user.email,
            profileImageUrl: row.user.profileImageUrl
          }
        : null
    };
  }

  function mapVoicemail({ row, channelId }) {
    return {
      id: `vm-${row.id}`,
      channelId,
      userId: row.fromUserId,
      content: '',
      attachment: null,
      createdAt: row.createdAt,
      updatedAt: row.createdAt,
      voicemail: {
        id: row.id,
        audioUrl: row.audioUrl,
        durationSeconds: row.durationSeconds ?? null,
      },
      user: row.sender
        ? {
            id: row.sender.id,
            username: row.sender.username,
            email: row.sender.email,
            profileImageUrl: row.sender.profileImageUrl
          }
        : null
    };
  }

  const getIo = typeof deps.getIo === 'function' ? deps.getIo : () => deps.io ?? null;
  const createMessageSchema = z.object({
    content: z.string().min(1).max(8000),
    replyToMessageId: z.string().uuid().optional()
  });

  const reactionSchema = z.object({
    messageId: z.string().uuid(),
    emoji: z.string().min(1).max(16)
  });
  const messageSelect = {
    id: true,
    channelId: true,
    userId: true,
    content: true,
    attachmentUrl: true,
    attachmentName: true,
    attachmentContentType: true,
    attachmentSize: true,
    replyTo: {
      select: {
        id: true,
        content: true,
        attachmentUrl: true,
        attachmentName: true,
        attachmentContentType: true,
        attachmentSize: true,
        createdAt: true,
        user: { select: { id: true, username: true, email: true, profileImageUrl: true } }
      }
    },
    createdAt: true,
    updatedAt: true,
    user: { select: { id: true, username: true, email: true, profileImageUrl: true } }
  };

  async function requireChannelMembership(channelId, userId) {
    const membership = await prisma.channelMember.findUnique({
      where: { channelId_userId: { channelId, userId } }
    });
    if (!membership) throw new Error('FORBIDDEN');
    return membership;
  }

  async function ensureChannelMemberCanSendMessages(channelId, userId) {
    const membership = await prisma.channelMember.findUnique({
      where: { channelId_userId: { channelId, userId } },
      select: { canSendMessages: true }
    });
    if (!membership) throw new Error('FORBIDDEN');
    if (membership.canSendMessages === false) throw new Error('MESSAGE_SEND_DISABLED');
    return membership;
  }

  async function getUserMessageFileLimit(userId) {
    const subscription = await prisma.subscription.findUnique({
      where: { userId },
      select: { status: true, expiresAt: true }
    });

    const subscriptionActive =
      subscription?.status === 'active' &&
      (!subscription.expiresAt || subscription.expiresAt.getTime() > Date.now());

    return subscriptionActive ? SUBSCRIBER_MAX_MESSAGE_FILE_SIZE : DEFAULT_MAX_MESSAGE_FILE_SIZE;
  }

  app.get('/channels/:channelId/messages', { schema: routeSchemas.messagesListGet }, async (request, reply) => {
    const userId = await requireUserId(app, request);
    const { channelId } = request.params;
    const limitRaw = request.query?.limit;
    const limit = Math.max(1, Math.min(100, Number(limitRaw ?? 50)));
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

    try {
      await ensureChannelMemberCanSendMessages(channelId, userId);
    } catch (err) {
      if (err?.message === 'MESSAGE_SEND_DISABLED') {
        return reply.status(403).send(errorBody({ request, code: 'MESSAGE_SEND_DISABLED', message: 'You cannot send messages in this group' }));
      }
      return reply.status(403).send(errorBody({ request, code: 'FORBIDDEN', message: 'Forbidden' }));
    }

    const shouldCache = !cursor;
    let cacheKey = null;
    if (shouldCache) {
      const version = await getChannelMessagesVersion(channelId);
      cacheKey = messagesCacheKey({ channelId, version, limit, cursor });
      const cached = await redis.get(cacheKey);
      if (cached) {
        return reply.send(JSON.parse(cached));
      }
    }

    const channel = await prisma.channel.findUnique({
      where: { id: channelId },
      select: {
        id: true,
        type: true,
        members: {
          select: { userId: true }
        }
      }
    });
    if (!channel) {
      return reply.status(404).send(errorBody({ request, code: 'NOT_FOUND', message: 'Not found' }));
    }

    const where = {
      channelId,
      ...(cursorDate ? { createdAt: { lt: cursorDate } } : {})
    };

    const [rows, voicemailRows] = await Promise.all([
      prisma.message.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: limit + 1,
        select: {
          ...messageSelect
        }
      }),
      channel.type === 'dm' && channel.members.length === 2
        ? prisma.voicemail.findMany({
            where: {
              OR: [
                { fromUserId: channel.members[0].userId, toUserId: channel.members[1].userId },
                { fromUserId: channel.members[1].userId, toUserId: channel.members[0].userId }
              ],
              ...(cursorDate ? { createdAt: { lt: cursorDate } } : {})
            },
            orderBy: { createdAt: 'desc' },
            take: limit + 1,
            select: {
              id: true,
              fromUserId: true,
              toUserId: true,
              audioUrl: true,
              durationSeconds: true,
              createdAt: true,
              sender: {
                select: { id: true, username: true, email: true, profileImageUrl: true }
              }
            }
          })
        : Promise.resolve([])
    ]);

    const mergedRows = [
      ...rows.map(mapMessage),
      ...voicemailRows.map((row) => mapVoicemail({ row, channelId }))
    ].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    const hasMore = mergedRows.length > limit;
    const messages = hasMore ? mergedRows.slice(0, limit) : mergedRows;
    const nextCursor = hasMore ? messages[messages.length - 1].createdAt.toISOString() : null;
    const payload = { messages, nextCursor };

    if (cacheKey) await redis.set(cacheKey, JSON.stringify(payload), 'EX', 15);
    return reply.send(payload);
  });

  app.post('/channels/:channelId/messages', { schema: routeSchemas.messagesPost }, async (request, reply) => {
    const userId = await requireUserId(app, request);
    const { channelId } = request.params;
    const body = createMessageSchema.parse(request.body);
    const replyToMessageId = body.replyToMessageId ?? null;

    try {
      await requireChannelMembership(channelId, userId);
    } catch {
      return reply.status(403).send(errorBody({ request, code: 'FORBIDDEN', message: 'Forbidden' }));
    }

    if (replyToMessageId) {
      const replyTarget = await prisma.message.findUnique({
        where: { id: replyToMessageId },
        select: { id: true, channelId: true }
      });
      if (!replyTarget || replyTarget.channelId !== channelId) {
        return reply.status(404).send(errorBody({ request, code: 'REPLY_TARGET_NOT_FOUND', message: 'Reply target not found' }));
      }
    }

    const ability = await buildAbilityForUser({ userId });
    const canSend =
      ability.can('send', { type: 'Message', userId }) ||
      ability.can('create', { type: 'Message', userId });
    if (!canSend) {
      return reply
        .status(403)
        .send(errorBody({ request, code: 'INSUFFICIENT_PERMISSIONS', message: 'Insufficient permissions' }));
    }

    const idem = await beginIdempotentRequest({
      scope: `messages:${channelId}:create`,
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
      const created = await prisma.message.create({
        data: { channelId, userId, content: body.content, replyToId: replyToMessageId }
      });
      const message = await prisma.message.findUnique({
        where: { id: created.id },
        select: messageSelect
      });

      try {
        await invalidateChannelMessagesCache(channelId);
      } catch {
        /* ignore cache errors */
      }
      const io = getIo();
      if (io) {
        io.to(roomForChannel(channelId)).emit('messageCreated', { message: mapMessage(message) });
      }

      const payload = { message: mapMessage(message) };
      await finishIdempotentRequest(idem, { statusCode: 201, body: payload });
      await writeAuditLog({
        actorUserId: userId,
        action: 'message.create',
        subject: 'Message',
        subjectId: message.id,
        metadata: { channelId }
      });
      return reply.status(201).send(payload);
    } catch (err) {
      await cancelIdempotentRequest(idem);
      throw err;
    }
  });

  app.post('/channels/:channelId/reactions', { schema: routeSchemas.reactionsPost }, async (request, reply) => {
    const userId = await requireUserId(app, request);
    const { channelId } = request.params;
    const body = reactionSchema.parse(request.body);

    try {
      await requireChannelMembership(channelId, userId);
    } catch {
      return reply.status(403).send(errorBody({ request, code: 'FORBIDDEN', message: 'Forbidden' }));
    }

    // Check message belongs to channel.
    const message = await prisma.message.findUnique({
      where: { id: body.messageId },
      select: { id: true, channelId: true }
    });
    if (!message || message.channelId !== channelId) {
      return reply.status(404).send(errorBody({ request, code: 'NOT_FOUND', message: 'Not found' }));
    }

    const reaction = await prisma.reaction.upsert({
      where: { messageId_userId: { messageId: body.messageId, userId } },
      update: { emoji: body.emoji },
      create: { messageId: body.messageId, userId, emoji: body.emoji }
    });

    const io = getIo();
    if (io) {
      io.to(roomForChannel(channelId)).emit('reactionUpdated', {
        channelId,
        messageId: body.messageId,
        userId,
        emoji: reaction.emoji,
        reactionId: reaction.id
      });
    }
    await writeAuditLog({
      actorUserId: userId,
      action: 'message.reaction.upsert',
      subject: 'Reaction',
      subjectId: reaction.id,
      metadata: { channelId, messageId: body.messageId }
    });

    return reply.send({ reaction });
  });

  app.post('/channels/:channelId/messages/file', async (request, reply) => {
    const userId = await requireUserId(app, request);
    const { channelId } = request.params;

    try {
      await ensureChannelMemberCanSendMessages(channelId, userId);
    } catch (err) {
      if (err?.message === 'MESSAGE_SEND_DISABLED') {
        return reply.status(403).send(errorBody({ request, code: 'MESSAGE_SEND_DISABLED', message: 'You cannot send messages in this group' }));
      }
      return reply.status(403).send(errorBody({ request, code: 'FORBIDDEN', message: 'Forbidden' }));
    }

    const ability = await buildAbilityForUser({ userId });
    const canSend =
      ability.can('send', { type: 'Message', userId }) ||
      ability.can('create', { type: 'Message', userId });
    if (!canSend) {
      return reply
        .status(403)
        .send(errorBody({ request, code: 'INSUFFICIENT_PERMISSIONS', message: 'Insufficient permissions' }));
    }

    const fields = {};
    let filePart = null;
    for await (const part of request.parts()) {
      if (part.type === 'file') {
        filePart = part;
      } else {
        fields[part.fieldname] = part.value;
      }
    }

    if (!filePart) {
      return reply.status(400).send(errorBody({ request, code: 'MISSING_FILE', message: 'Missing file' }));
    }

    const caption = typeof fields.content === 'string' ? fields.content.trim().slice(0, 8000) : '';
    const replyToMessageId =
      typeof fields.replyToMessageId === 'string' && fields.replyToMessageId.trim()
        ? fields.replyToMessageId.trim()
        : null;
    const filename = filePart.filename ?? 'file';
    const contentType = filePart.mimetype ?? 'application/octet-stream';
    const buffer = await streamToBuffer(filePart.file);

    if (!buffer.length) {
      return reply.status(400).send(errorBody({ request, code: 'EMPTY_FILE', message: 'Empty file' }));
    }
    if (replyToMessageId) {
      const replyTarget = await prisma.message.findUnique({
        where: { id: replyToMessageId },
        select: { id: true, channelId: true }
      });
      if (!replyTarget || replyTarget.channelId !== channelId) {
        return reply.status(404).send(errorBody({ request, code: 'REPLY_TARGET_NOT_FOUND', message: 'Reply target not found' }));
      }
    }
    const maxMessageFileSize = await getUserMessageFileLimit(userId);
    if (buffer.length > maxMessageFileSize) {
      return reply.status(413).send(
        errorBody({
          request,
          code: 'FILE_TOO_LARGE',
          message: `File exceeds ${Math.round(maxMessageFileSize / (1024 * 1024))}MB limit`
        })
      );
    }

    const uploaded = await uploadMessageFileBuffer({
      filename,
      contentType,
      buffer,
    });

    const created = await prisma.message.create({
      data: {
        channelId,
        userId,
        content: caption,
        replyToId: replyToMessageId,
        attachmentUrl: uploaded.url,
        attachmentName: filename,
        attachmentContentType: contentType,
        attachmentSize: buffer.length,
      }
    });

    const message = await prisma.message.findUnique({
      where: { id: created.id },
      select: messageSelect
    });

    try {
      await invalidateChannelMessagesCache(channelId);
    } catch {
      /* ignore cache errors */
    }

    const io = getIo();
    if (io) {
      io.to(roomForChannel(channelId)).emit('messageCreated', { message: mapMessage(message) });
    }

    await writeAuditLog({
      actorUserId: userId,
      action: 'message.file.create',
      subject: 'Message',
      subjectId: message.id,
      metadata: { channelId, attachmentName: filename, attachmentSize: buffer.length }
    });

    return reply.status(201).send({ message: mapMessage(message) });
  });

  app.delete('/channels/:channelId/messages/:messageId', { schema: routeSchemas.messagesByIdDelete }, async (request, reply) => {
    const userId = await requireUserId(app, request);
    const { channelId, messageId } = request.params;

    try {
      await requireChannelMembership(channelId, userId);
    } catch {
      return reply.status(403).send(errorBody({ request, code: 'FORBIDDEN', message: 'Forbidden' }));
    }

    const message = await prisma.message.findUnique({
      where: { id: messageId },
      select: { id: true, channelId: true, userId: true }
    });

    if (!message || message.channelId !== channelId) {
      return reply.status(404).send(errorBody({ request, code: 'NOT_FOUND', message: 'Not found' }));
    }

    const ability = await buildAbilityForUser({ userId });
    const canDelete =
      message.userId === userId ||
      ability.can('delete', { type: 'Message', userId: message.userId }) ||
      ability.can('manage', 'all');

    if (!canDelete) {
      return reply
        .status(403)
        .send(errorBody({ request, code: 'INSUFFICIENT_PERMISSIONS', message: 'Insufficient permissions' }));
    }

    await prisma.message.delete({
      where: { id: messageId }
    });

    try {
      await invalidateChannelMessagesCache(channelId);
    } catch {
      /* ignore cache errors */
    }

    const io = getIo();
    if (io) {
      io.to(roomForChannel(channelId)).emit('messageDeleted', {
        channelId,
        messageId,
      });
    }

    await writeAuditLog({
      actorUserId: userId,
      action: 'message.delete',
      subject: 'Message',
      subjectId: messageId,
      metadata: { channelId }
    });

    return reply.send({ ok: true, messageId });
  });
}

module.exports = { registerMessagesRoutes };

