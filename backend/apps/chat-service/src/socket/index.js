const { Server } = require('socket.io');
const { createAdapter } = require('@socket.io/redis-adapter');

const { redis, redisPub, redisSub } = require('../lib/redis');
const { verifyAccessToken } = require('../lib/jwt');
const { prisma } = require('../lib/prisma');
const { buildAbilityForUser } = require('../lib/ability');
const { roomForChannel, roomForUser } = require('../lib/socketRooms');
const { invalidateChannelMessagesCache } = require('../lib/messageCache');
const { buildSocketIoCors } = require('../lib/socketCors');
const { uploadVoicemailBuffer } = require('../lib/voicemailStorage');
const { config } = require('../config');
const { ACCESS_TOKEN_COOKIE } = require('../lib/authCookies');
const { parseCookieHeader } = require('../lib/parseCookieHeader');
const {
  notifyChannelMembersNewMessage,
  createAndEmitUserNotification,
} = require('../lib/userNotifications');

const onlineCounts = new Map();
const presenceIntervals = new Map();

function createSocketServer(httpServer) {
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

  const io = new Server(httpServer, {
    cors: buildSocketIoCors(config),
    transports: ['websocket', 'polling'],
    // Base64 voicemail payloads (~2.5MB cap in handler).
    maxHttpBufferSize: 4 * 1024 * 1024
  });

  // Redis adapter for multi-instance scaling.
  io.adapter(createAdapter(redisPub, redisSub));

  io.on('connection', async (socket) => {
    const cookies = parseCookieHeader(socket.handshake.headers?.cookie);
    const fromCookie = cookies[ACCESS_TOKEN_COOKIE];
    const fromAuth = socket.handshake.auth?.token;
    const token =
      typeof fromCookie === 'string' && fromCookie.length > 0
        ? fromCookie
        : typeof fromAuth === 'string'
          ? fromAuth
          : null;
    if (!token) {
      socket.disconnect(true);
      return;
    }

    let userId;
    try {
      userId = verifyAccessToken(token).sub;
    } catch {
      socket.disconnect(true);
      return;
    }

    socket.data.userId = userId;
    socket.data.ability = await buildAbilityForUser({ userId });
    socket.join(roomForUser(userId));

    // Presence: set online key in Redis and track multiple sockets per user.
    const prev = onlineCounts.get(userId) ?? 0;
    onlineCounts.set(userId, prev + 1);
    await redis.set(`online:user:${userId}`, '1', 'EX', 60);
    if (!presenceIntervals.has(userId)) {
      // Refresh TTL while at least one socket is connected.
      const interval = setInterval(async () => {
        try {
          if ((onlineCounts.get(userId) ?? 0) > 0) {
            await redis.set(`online:user:${userId}`, '1', 'EX', 60);
          }
        } catch {
          // ignore
        }
      }, 25_000);
      presenceIntervals.set(userId, interval);
    }

    socket.on('joinChannel', async (payload, ack) => {
      const channelId = payload?.channelId;
      if (!channelId) return ack?.({ error: 'INVALID_CHANNEL' });

      const isMember = await prisma.channelMember.findUnique({
        where: { channelId_userId: { channelId, userId } }
      });
      if (!isMember) return ack?.({ error: 'FORBIDDEN' });

      socket.join(roomForChannel(channelId));
      socket.data.channels = socket.data.channels ?? new Set();
      socket.data.channels.add(channelId);
      return ack?.({ ok: true });
    });

    socket.on('leaveChannel', (payload) => {
      const channelId = payload?.channelId;
      if (!channelId) return;
      socket.leave(roomForChannel(channelId));
      socket.data.channels?.delete?.(channelId);
    });

    socket.on('typing', async (payload) => {
      const channelId = payload?.channelId;
      if (!channelId) return;

      const isMember = await prisma.channelMember.findUnique({
        where: { channelId_userId: { channelId, userId } }
      });
      if (!isMember) return;

      const key = `typing:${channelId}:${userId}`;
      await redis.set(key, '1', 'EX', 10);
      io.to(roomForChannel(channelId)).emit('typing', { channelId, userId });
    });

    socket.on('stopTyping', async (payload) => {
      const channelId = payload?.channelId;
      if (!channelId) return;
      const key = `typing:${channelId}:${userId}`;
      await redis.del(key);
      io.to(roomForChannel(channelId)).emit('stopTyping', { channelId, userId });
    });

    socket.on('sendMessage', async (payload, ack) => {
      try {
        const channelId = payload?.channelId;
        const content = payload?.content;
        const replyToMessageId =
          typeof payload?.replyToMessageId === 'string' && payload.replyToMessageId.trim().length > 0
            ? payload.replyToMessageId.trim()
            : null;
        if (!channelId || typeof content !== 'string' || content.trim().length === 0) {
          return ack?.({ error: 'INVALID_PAYLOAD' });
        }

        const membership = await prisma.channelMember.findUnique({
          where: { channelId_userId: { channelId, userId } },
          select: { canSendMessages: true }
        });
        if (!membership) return ack?.({ error: 'FORBIDDEN' });
        if (membership.canSendMessages === false) return ack?.({ error: 'MESSAGE_SEND_DISABLED' });

        const ability = socket.data.ability;
        const canSend =
          ability?.can?.('send', { type: 'Message', userId }) ||
          ability?.can?.('create', { type: 'Message', userId });

        if (!canSend) return ack?.({ error: 'INSUFFICIENT_PERMISSIONS' });

        if (replyToMessageId) {
          const replyTarget = await prisma.message.findUnique({
            where: { id: replyToMessageId },
            select: { id: true, channelId: true }
          });
          if (!replyTarget || replyTarget.channelId !== channelId) {
            return ack?.({ error: 'REPLY_TARGET_NOT_FOUND' });
          }
        }

        const created = await prisma.message.create({
          data: { channelId, userId, content: content.trim(), replyToId: replyToMessageId }
        });
        const message = await prisma.message.findUnique({
          where: { id: created.id },
          select: {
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
          }
        });

        try {
          await invalidateChannelMessagesCache(channelId);
        } catch {
          // non-fatal: cache is optional; message is persisted
        }
        io.to(roomForChannel(channelId)).emit('messageCreated', { message: mapMessage(message) });
        try {
          await notifyChannelMembersNewMessage(prisma, io, {
            channelId,
            authorUserId: userId,
            content: content.trim(),
            author: message.user,
            messageId: message.id,
          });
        } catch (err) {
          console.warn({ err, channelId, userId }, 'socket message notification dispatch failed');
        }
        return ack?.({ ok: true });
      } catch (err) {
        return ack?.({
          error: 'SEND_MESSAGE_FAILED',
          details: String(err?.message ?? err)
        });
      }
    });

    socket.on('sendVoicemail', async (payload, ack) => {
      try {
        const channelId = payload?.channelId;
        const toUserId = payload?.toUserId;
        const audioBase64 = payload?.audioBase64;
        const mimeType =
          typeof payload?.mimeType === 'string' && payload.mimeType.length > 0 ? payload.mimeType : 'audio/webm';
        const filename =
          typeof payload?.filename === 'string' && payload.filename.length > 0 ? payload.filename : 'voice.webm';
        let durationSeconds = payload?.durationSeconds != null ? Number(payload.durationSeconds) : undefined;
        if (durationSeconds != null && !Number.isFinite(durationSeconds)) durationSeconds = undefined;

        if (!channelId || typeof channelId !== 'string') {
          return ack?.({ error: 'INVALID_CHANNEL' });
        }
        if (!toUserId || typeof toUserId !== 'string') {
          return ack?.({ error: 'INVALID_TO_USER' });
        }
        if (toUserId === userId) {
          return ack?.({ error: 'INVALID_TARGET' });
        }
        if (!audioBase64 || typeof audioBase64 !== 'string') {
          return ack?.({ error: 'MISSING_AUDIO' });
        }

        const membership = await prisma.channelMember.findUnique({
          where: { channelId_userId: { channelId, userId } }
        });
        if (!membership) {
          return ack?.({ error: 'FORBIDDEN' });
        }

        const targetMembership = await prisma.channelMember.findUnique({
          where: { channelId_userId: { channelId, userId: toUserId } }
        });
        if (!targetMembership) {
          return ack?.({ error: 'INVALID_TARGET' });
        }

        const receiver = await prisma.user.findUnique({ where: { id: toUserId }, select: { id: true } });
        if (!receiver) {
          return ack?.({ error: 'USER_NOT_FOUND' });
        }

        const ability = socket.data.ability;
        const canSend =
          ability?.can?.('send', { type: 'Voicemail', fromUserId: userId }) ||
          ability?.can?.('create', { type: 'Voicemail', fromUserId: userId });
        if (!canSend) {
          return ack?.({ error: 'INSUFFICIENT_PERMISSIONS' });
        }

        let buffer;
        try {
          buffer = Buffer.from(audioBase64, 'base64');
        } catch {
          return ack?.({ error: 'INVALID_AUDIO_ENCODING' });
        }
        if (buffer.length < 32) {
          return ack?.({ error: 'AUDIO_TOO_SMALL' });
        }
        if (buffer.length > 2.5 * 1024 * 1024) {
          return ack?.({ error: 'AUDIO_TOO_LARGE' });
        }

        let uploaded;
        try {
          uploaded = await uploadVoicemailBuffer({
            filename,
            contentType: mimeType,
            buffer
          });
        } catch (err) {
          return ack?.({ error: 'UPLOAD_FAILED', details: String(err?.message ?? err) });
        }

        const row = await prisma.voicemail.create({
          data: {
            fromUserId: userId,
            toUserId,
            audioUrl: uploaded.url,
            durationSeconds: durationSeconds != null ? Math.trunc(durationSeconds) : null
          }
        });

        try {
          await invalidateChannelMessagesCache(channelId);
        } catch {
          // ignore cache errors
        }

        const fromUser = await prisma.user.findUnique({
          where: { id: userId },
          select: { id: true, username: true, email: true, profileImageUrl: true }
        });

        io.to(roomForUser(toUserId)).emit('voicemailReceived', {
          voicemail: {
            id: row.id,
            fromUserId: userId,
            toUserId,
            audioUrl: row.audioUrl,
            durationSeconds: row.durationSeconds,
            createdAt: row.createdAt,
            fromUser
          }
        });

        return ack?.({ ok: true, voicemail: row });
      } catch (err) {
        return ack?.({ error: 'SEND_VOICEMAIL_FAILED', details: String(err?.message ?? err) });
      }
    });

    socket.on('callInvite', async (payload, ack) => {
      try {
        const channelId = payload?.channelId;
        const roomName = payload?.roomName;
        const mode = payload?.mode === 'audio' ? 'audio' : 'video';
        if (typeof channelId !== 'string' || typeof roomName !== 'string' || roomName.trim().length < 1) {
          return ack?.({ error: 'INVALID_PAYLOAD' });
        }

        const isMember = await prisma.channelMember.findUnique({
          where: { channelId_userId: { channelId, userId } }
        });
        if (!isMember) return ack?.({ error: 'FORBIDDEN' });

        const members = await prisma.channelMember.findMany({
          where: { channelId },
          select: { userId: true }
        });
        const targets = members.map((m) => m.userId).filter((id) => id !== userId);

        const inviter = await prisma.user.findUnique({
          where: { id: userId },
          select: { username: true, email: true, profileImageUrl: true }
        });
        const incomingPayload = {
          fromUserId: userId,
          channelId,
          roomName: roomName.trim(),
          mode,
          fromUsername: inviter?.username ?? null,
          fromEmail: inviter?.email ?? null,
          fromProfileImageUrl: inviter?.profileImageUrl ?? null
        };

        for (const targetId of targets) {
          io.to(roomForUser(targetId)).emit('incomingCall', incomingPayload);
          try {
            await createAndEmitUserNotification(prisma, io, {
              userId: targetId,
              type: 'incoming_call',
              meta: {
                fromUserId: userId,
                fromUsername: inviter?.username ?? null,
                fromEmail: inviter?.email ?? null,
                fromProfileImageUrl: inviter?.profileImageUrl ?? null,
                channelId,
                roomName: roomName.trim(),
                mode
              },
              sourceKey: `call:${roomName.trim()}:${userId}`,
              throttleMs: 8000,
            });
          } catch {
            /* non-fatal */
          }
        }

        return ack?.({ ok: true });
      } catch (err) {
        return ack?.({ error: 'CALL_INVITE_FAILED', details: String(err?.message ?? err) });
      }
    });

    socket.on('callDecline', async (payload, ack) => {
      try {
        const callerUserId = payload?.callerUserId;
        const channelId = payload?.channelId;
        if (typeof callerUserId !== 'string' || callerUserId === userId) {
          return ack?.({ error: 'INVALID_PAYLOAD' });
        }
        if (!channelId || typeof channelId !== 'string') {
          return ack?.({ error: 'INVALID_PAYLOAD' });
        }

        const callerMember = await prisma.channelMember.findUnique({
          where: { channelId_userId: { channelId, userId: callerUserId } }
        });
        const calleeMember = await prisma.channelMember.findUnique({
          where: { channelId_userId: { channelId, userId } }
        });
        if (!callerMember || !calleeMember) {
          return ack?.({ error: 'FORBIDDEN' });
        }

        const callMode = payload?.mode === 'video' ? 'video' : 'audio';
        io.to(roomForUser(callerUserId)).emit('callDeclined', {
          declinedByUserId: userId,
          roomName: typeof payload?.roomName === 'string' ? payload.roomName : null,
          channelId,
          mode: callMode
        });

        return ack?.({ ok: true });
      } catch (err) {
        return ack?.({ error: 'CALL_DECLINE_FAILED', details: String(err?.message ?? err) });
      }
    });

    socket.on('callCancel', async (payload, ack) => {
      try {
        const channelId = payload?.channelId;
        const roomName = typeof payload?.roomName === 'string' ? payload.roomName.trim() : '';
        const mode = payload?.mode === 'video' ? 'video' : 'audio';
        if (typeof channelId !== 'string' || channelId.length < 1 || roomName.length < 1) {
          return ack?.({ error: 'INVALID_PAYLOAD' });
        }

        const isMember = await prisma.channelMember.findUnique({
          where: { channelId_userId: { channelId, userId } }
        });
        if (!isMember) return ack?.({ error: 'FORBIDDEN' });

        const members = await prisma.channelMember.findMany({
          where: { channelId },
          select: { userId: true }
        });
        const targets = members.map((m) => m.userId).filter((id) => id !== userId);

        for (const targetId of targets) {
          io.to(roomForUser(targetId)).emit('callCancelled', {
            cancelledByUserId: userId,
            channelId,
            roomName,
            mode
          });
        }

        return ack?.({ ok: true });
      } catch (err) {
        return ack?.({ error: 'CALL_CANCEL_FAILED', details: String(err?.message ?? err) });
      }
    });

    socket.on('disconnect', async () => {
      const prev2 = onlineCounts.get(userId) ?? 0;
      const next2 = Math.max(0, prev2 - 1);
      onlineCounts.set(userId, next2);
      if (next2 === 0) {
        await redis.del(`online:user:${userId}`);
        const interval = presenceIntervals.get(userId);
        if (interval) clearInterval(interval);
        presenceIntervals.delete(userId);
      }
    });
  });

  return io;
}

module.exports = { createSocketServer };

