const crypto = require('node:crypto');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { config } = require('../config');
const { uploadBufferToS3 } = require('./s3');

const MESSAGE_FILE_DIR = path.join(__dirname, '../../../uploads/message-files');

function s3Configured() {
  return Boolean(
    config.S3_BUCKET &&
      config.S3_REGION &&
      config.AWS_ACCESS_KEY_ID &&
      config.AWS_SECRET_ACCESS_KEY,
  );
}

function safeFileExtension(contentType, filename) {
  const explicitExt = path.extname(filename || '').toLowerCase();
  if (explicitExt) return explicitExt;

  const ct = String(contentType || '').toLowerCase();
  if (ct.includes('png')) return '.png';
  if (ct.includes('jpeg') || ct.includes('jpg')) return '.jpg';
  if (ct.includes('gif')) return '.gif';
  if (ct.includes('webp')) return '.webp';
  if (ct.includes('pdf')) return '.pdf';
  if (ct.includes('zip')) return '.zip';
  if (ct.includes('plain')) return '.txt';
  if (ct.includes('json')) return '.json';
  return '.bin';
}

function publicChatBaseUrl() {
  if (config.CHAT_PUBLIC_BASE_URL) {
    return String(config.CHAT_PUBLIC_BASE_URL).replace(/\/$/, '');
  }
  return `http://127.0.0.1:${config.CHAT_PORT}`;
}

async function uploadMessageFileBuffer({ buffer, contentType, filename }) {
  const safeName = (filename || 'file').replace(/[^a-zA-Z0-9._-]/g, '_');

  if (s3Configured()) {
    return uploadBufferToS3({
      folder: 'message-files',
      filename: safeName,
      contentType,
      buffer,
    });
  }

  await fsp.mkdir(MESSAGE_FILE_DIR, { recursive: true });
  const ext = safeFileExtension(contentType, safeName);
  const localName = `${crypto.randomUUID()}${ext}`;
  const fullPath = path.join(MESSAGE_FILE_DIR, localName);
  await fsp.writeFile(fullPath, buffer);

  const base = publicChatBaseUrl();
  const url = `${base}/message-files/local/${localName}`;
  return { key: localName, url };
}

function registerMessageFileLocalRoute(app) {
  app.get('/message-files/local/:name', async (request, reply) => {
    const name = request.params.name;
    if (!/^[0-9a-f-]+(?:\.[a-z0-9]+)?$/i.test(name)) {
      return reply.status(400).send({ error: 'INVALID_NAME' });
    }

    const fullPath = path.join(MESSAGE_FILE_DIR, name);
    const resolved = path.resolve(fullPath);
    const dirResolved = path.resolve(MESSAGE_FILE_DIR);
    if (!resolved.startsWith(dirResolved)) {
      return reply.status(400).send({ error: 'INVALID_PATH' });
    }

    try {
      await fsp.access(resolved);
    } catch {
      return reply.status(404).send({ error: 'NOT_FOUND' });
    }

    reply.header('Cache-Control', 'private, max-age=3600');
    reply.header('Access-Control-Allow-Origin', '*');
    reply.header('Cross-Origin-Resource-Policy', 'cross-origin');
    return reply.send(fs.createReadStream(resolved));
  });
}

module.exports = { uploadMessageFileBuffer, registerMessageFileLocalRoute };
