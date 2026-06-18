const { PutObjectCommand, S3Client } = require('@aws-sdk/client-s3');
const crypto = require('node:crypto');
const { config } = require('../config');

async function uploadBufferToS3(params) {
  if (
    !config.S3_BUCKET ||
    !config.S3_REGION ||
    !config.AWS_ACCESS_KEY_ID ||
    !config.AWS_SECRET_ACCESS_KEY
  ) {
    throw new Error('S3_NOT_CONFIGURED');
  }

  const s3 = new S3Client({
    region: config.S3_REGION,
    credentials: {
      accessKeyId: config.AWS_ACCESS_KEY_ID,
      secretAccessKey: config.AWS_SECRET_ACCESS_KEY
    }
  });

  const safeName = params.filename.replace(/[^a-zA-Z0-9._-]/g, '_');
  const key = `${params.folder}/${Date.now()}-${crypto.randomBytes(6).toString('hex')}-${safeName}`;

  await s3.send(
    new PutObjectCommand({
      Bucket: config.S3_BUCKET,
      Key: key,
      Body: params.buffer,
      ContentType: params.contentType
    })
  );

  const url =
    config.S3_PUBLIC_BASE_URL ??
    `https://${config.S3_BUCKET}.s3.${config.S3_REGION}.amazonaws.com/${key}`;

  return { key, url };
}

module.exports = { uploadBufferToS3 };

