const { z } = require('zod');
const { prisma } = require('../lib/prisma');
const { requireUserId } = require('../lib/auth');
const { uploadVoicemailBuffer } = require('../lib/voicemailStorage');
const { buildAbilityForUser } = require('../lib/ability');
const { errorBody } = require('../lib/errors');
const { roomForUser } = require('../lib/socketRooms');

async function streamToBuffer(stream) {
  const chunks = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

async function registerVoicemailRoutes(app, deps = {}) {
  const getIo = typeof deps.getIo === 'function' ? deps.getIo : () => deps.io ?? null;

  app.post('/voicemail', async (request, reply) => {
    const userId = await requireUserId(app, request);

    const fields = {};
    let audioPart = null;

    const parts = request.parts();
    for await (const part of parts) {
      if (part.type === 'file') {
        audioPart = part;
      } else {
        fields[part.fieldname] = part.value;
      }
    }

    const toUserId = z.string().uuid().parse(fields.toUserId);
    const durationSecondsRaw = fields.durationSeconds;
    const durationSeconds = durationSecondsRaw ? Number(durationSecondsRaw) : undefined;
    if (durationSeconds != null && !Number.isFinite(durationSeconds)) {
      return reply.status(400).send(errorBody({ request, code: 'INVALID_DURATION', message: 'Invalid duration' }));
    }

    if (!audioPart) {
      return reply.status(400).send(errorBody({ request, code: 'MISSING_AUDIO_FILE', message: 'Missing audio file' }));
    }

    const ability = await buildAbilityForUser({ userId });
    const canUpload =
      ability.can('create', { type: 'Voicemail', fromUserId: userId }) ||
      ability.can('send', { type: 'Voicemail', fromUserId: userId });
    if (!canUpload) {
      return reply
        .status(403)
        .send(errorBody({ request, code: 'INSUFFICIENT_PERMISSIONS', message: 'Insufficient permissions' }));
    }

    const buffer = await streamToBuffer(audioPart.file);
    const filename = audioPart.filename ?? 'audio.webm';
    const contentType = audioPart.mimetype ?? 'application/octet-stream';

    const uploaded = await uploadVoicemailBuffer({
      filename,
      contentType,
      buffer
    });

    const voicemail = await prisma.voicemail.create({
      data: {
        fromUserId: userId,
        toUserId,
        audioUrl: uploaded.url,
        durationSeconds: durationSeconds != null ? Math.trunc(durationSeconds) : null
      }
    });

    const fromUser = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, username: true, email: true, profileImageUrl: true }
    });

    const io = getIo();
    if (io) {
      io.to(roomForUser(toUserId)).emit('voicemailReceived', {
        voicemail: {
          id: voicemail.id,
          fromUserId: userId,
          toUserId,
          audioUrl: voicemail.audioUrl,
          durationSeconds: voicemail.durationSeconds,
          createdAt: voicemail.createdAt,
          fromUser
        }
      });
    }

    return reply.status(201).send({ voicemail });
  });
}

module.exports = { registerVoicemailRoutes };

