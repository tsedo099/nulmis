const crypto = require('node:crypto');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { config } = require('../config');
const { uploadBufferToS3 } = require('./s3');

const VOICEMAIL_DIR = path.join(__dirname, '../../../uploads/voicemail');

function s3Configured() {
  return Boolean(
    config.S3_BUCKET &&
      config.S3_REGION &&
      config.AWS_ACCESS_KEY_ID &&
      config.AWS_SECRET_ACCESS_KEY,
  );
}

function extensionForMime(contentType, filename) {
  const lower = (filename || '').toLowerCase();
  if (lower.endsWith('.webm')) return '.webm';
  if (lower.endsWith('.mp4') || lower.endsWith('.m4a')) return '.mp4';
  if (lower.endsWith('.ogg')) return '.ogg';
  const ct = (contentType || '').toLowerCase();
  if (ct.includes('webm')) return '.webm';
  if (ct.includes('mp4') || ct.includes('m4a')) return '.mp4';
  if (ct.includes('ogg')) return '.ogg';
  return '.webm';
}

function publicChatBaseUrl() {
  if (config.CHAT_PUBLIC_BASE_URL) {
    return String(config.CHAT_PUBLIC_BASE_URL).replace(/\/$/, '');
  }
  return `http://127.0.0.1:${config.CHAT_PORT}`;
}

async function uploadVoicemailBuffer({ buffer, contentType, filename }) {
  if (s3Configured()) {
    return uploadBufferToS3({
      folder: 'voicemail',
      filename: filename || 'voice.webm',
      contentType,
      buffer,
    });
  }

  await fsp.mkdir(VOICEMAIL_DIR, { recursive: true });
  const ext = extensionForMime(contentType, filename);
  const localName = `${crypto.randomUUID()}${ext}`;
  const fullPath = path.join(VOICEMAIL_DIR, localName);
  await fsp.writeFile(fullPath, buffer);

  const base = publicChatBaseUrl();
  const url = `${base}/voicemail/local/${localName}`;
  return { key: localName, url };
}

function registerVoicemailLocalFileRoute(app) {
  app.get('/voicemail/local/:name', async (request, reply) => {
    const name = request.params.name;
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.[a-z0-9]+$/i.test(name)
    ) {
      return reply.status(400).send({ error: 'INVALID_NAME' });
    }

    const fullPath = path.join(VOICEMAIL_DIR, name);
    const resolved = path.resolve(fullPath);
    const dirResolved = path.resolve(VOICEMAIL_DIR);
    if (!resolved.startsWith(dirResolved)) {
      return reply.status(400).send({ error: 'INVALID_PATH' });
    }

    try {
      await fsp.access(resolved);
    } catch {
      return reply.status(404).send({ error: 'NOT_FOUND' });
    }

    const ext = path.extname(name).toLowerCase();
    const type =
      ext === '.webm'
        ? 'audio/webm'
        : ext === '.mp4'
          ? 'audio/mp4'
          : ext === '.ogg'
            ? 'audio/ogg'
            : 'application/octet-stream';

    reply.header('Content-Type', type);
    reply.header('Cache-Control', 'private, max-age=3600');
    reply.header('Access-Control-Allow-Origin', '*');
    reply.header('Cross-Origin-Resource-Policy', 'cross-origin');
    const stream = fs.createReadStream(resolved);
    return reply.send(stream);
  });
}

module.exports = { uploadVoicemailBuffer, registerVoicemailLocalFileRoute, s3Configured };

