const Fastify = require('fastify');
const cookie = require('@fastify/cookie');
const cors = require('@fastify/cors');
const rateLimit = require('@fastify/rate-limit');
const helmet = require('@fastify/helmet');
const swagger = require('@fastify/swagger');
const swaggerUi = require('@fastify/swagger-ui');
const multipart = require('@fastify/multipart');
const Redis = require('ioredis');
const { ZodError } = require('zod');

const { config } = require('./config');
const { prisma } = require('./lib/prisma');
const { redis, redisPub, redisSub } = require('./lib/redis');
const { registerChatRoutes } = require('./routes');
const { createSocketServer } = require('./socket');
const { registerVoicemailLocalFileRoute } = require('./lib/voicemailStorage');
const { registerMessageFileLocalRoute } = require('./lib/messageFileStorage');
const { errorBody } = require('./lib/errors');
const { isDatabaseUnavailableError } = require('./lib/prismaErrors');
const routeSchemas = require('./lib/chatRouteSchemas');

function isPrivateIpv4Hostname(hostname) {
  const parts = hostname.split('.').map((part) => Number(part));
  if (parts.length !== 4 || parts.some((part) => Number.isNaN(part) || part < 0 || part > 255)) {
    return false;
  }

  const [a, b] = parts;
  if (a === 10) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 169 && b === 254) return true;
  return false;
}

function isDevFriendlyOrigin(origin, nodeEnv) {
  if (nodeEnv === 'production' || typeof origin !== 'string' || origin.length === 0) {
    return false;
  }

  let parsed;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return false;
  }

  const hostname = parsed.hostname.toLowerCase();
  if (hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1') {
    return true;
  }

  return isPrivateIpv4Hostname(hostname);
}

/**
 * @param {{ attachSocket?: boolean, logger?: boolean | object, csrfProtection?: boolean }} [opts]
 */
async function buildChatApp(opts = {}) {
  const { attachSocket = true, logger = true, csrfProtection } = opts;
  const useCsrf = typeof csrfProtection === 'boolean' ? csrfProtection : config.csrfEnabled;

  const app = Fastify({
    logger,
    redact: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]'],
    trustProxy: true
  });

  const rateLimitRedis = new Redis(config.REDIS_URL, {
    connectTimeout: 10_000,
    maxRetriesPerRequest: 3
  });
  rateLimitRedis.on('error', (err) => {
    app.log.warn({ err }, 'rate-limit redis connection error');
  });

  app.addHook('onClose', async () => {
    await prisma.$disconnect();
    redis.disconnect();
    redisPub.disconnect();
    redisSub.disconnect();
    rateLimitRedis.disconnect();
  });

  const allowAnyOrigin = config.NODE_ENV !== 'production' && config.CORS_ORIGINS.length === 0;
  app.register(cors, {
    credentials: true,
    allowedHeaders: ['Content-Type', 'Authorization', 'X-CSRF-Token', 'X-Idempotency-Key'],
    origin: (origin, cb) => {
      if (!origin) return cb(null, true);
      if (allowAnyOrigin || config.CORS_ORIGINS.includes(origin) || isDevFriendlyOrigin(origin, config.NODE_ENV)) {
        return cb(null, true);
      }
      return cb(new Error('CORS_NOT_ALLOWED'), false);
    }
  });
  app.register(helmet, { global: true });
  await app.register(cookie);
  if (config.enableApiDocs) {
    await app.register(swagger, {
      openapi: {
        info: { title: 'Tears Chat API', version: '1.0.0' },
        components: {
          securitySchemes: {
            bearerAuth: {
              type: 'http',
              scheme: 'bearer',
              bearerFormat: 'JWT'
            }
          }
        }
      }
    });
    await app.register(swaggerUi, { routePrefix: '/docs' });
  } else if (config.NODE_ENV === 'production') {
    app.log.info('OpenAPI Swagger UI (/docs) is disabled in production; set ENABLE_API_DOCS=true to enable');
  }
  app.register(multipart, {
    limits: {
      fileSize: 500 * 1024 * 1024 // 500MB hard ceiling; per-route logic enforces lower limits
    }
  });

  app.register(rateLimit, {
    max: 240,
    timeWindow: '1 minute',
    allowList: ['/health', '/ready', '/csrf'],
    redis: rateLimitRedis,
    nameSpace: 'chat-rl-',
    skipOnError: true
  });

  app.get('/health', { schema: routeSchemas.healthGet }, async () => ({
    ok: true,
    service: 'chat',
    uptimeSec: Math.round(process.uptime())
  }));
  app.get('/ready', { schema: routeSchemas.readyGet }, async (request, reply) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      await redis.ping();
      await rateLimitRedis.ping();
      return reply.send({ ok: true });
    } catch (err) {
      request.log.error({ err }, 'readiness check failed');
      return reply.status(503).send({ ok: false });
    }
  });

  if (useCsrf) {
    const { generateToken, setCsrfCookie, registerMutatingCsrfHook } = require('./lib/csrf');
    registerMutatingCsrfHook(app);
    app.get('/csrf', { schema: routeSchemas.csrfGet }, async (_request, reply) => {
      const token = generateToken();
      setCsrfCookie(reply, config, token);
      return reply.send({ csrfToken: token });
    });
  }

  app.setErrorHandler((err, request, reply) => {
    if (err.validation) {
      return reply.status(400).send(
        errorBody({
          request,
          code: 'VALIDATION_ERROR',
          message: 'Request validation failed',
          details: err.validation
        })
      );
    }
    if (err instanceof ZodError) {
      return reply.status(400).send(
        errorBody({
          request,
          code: 'VALIDATION_ERROR',
          message: 'Validation failed',
          details: err.issues
        })
      );
    }
    if (err?.name === 'JsonWebTokenError' || err?.name === 'TokenExpiredError') {
      return reply.status(401).send(errorBody({ request, code: 'UNAUTHORIZED', message: 'Unauthorized' }));
    }
    if (err?.code === 'FST_REQ_FILE_TOO_LARGE') {
      return reply.status(413).send(
        errorBody({
          request,
          code: 'FILE_TOO_LARGE',
          message: 'File exceeds 25MB limit'
        })
      );
    }
    if (String(err?.message) === 'UNAUTHORIZED') {
      return reply.status(401).send(errorBody({ request, code: 'UNAUTHORIZED', message: 'Unauthorized' }));
    }
    if (String(err?.message) === 'CORS_NOT_ALLOWED') {
      return reply.status(403).send(errorBody({ request, code: 'CORS_NOT_ALLOWED', message: 'Origin is not allowed' }));
    }
    const errMsg = String(err?.message ?? '');
    if (errMsg === 'INVALID_TOKEN') {
      return reply.status(401).send(errorBody({ request, code: 'INVALID_TOKEN', message: 'Invalid token' }));
    }
    if (errMsg === 'FORBIDDEN') {
      return reply.status(403).send(errorBody({ request, code: 'FORBIDDEN', message: 'Forbidden' }));
    }
    if (errMsg === 'INSUFFICIENT_PERMISSIONS') {
      return reply.status(403).send(
        errorBody({ request, code: 'INSUFFICIENT_PERMISSIONS', message: 'Insufficient permissions' })
      );
    }
    if (isDatabaseUnavailableError(err)) {
      return reply.status(503).send(
        errorBody({
          request,
          code: 'DATABASE_UNAVAILABLE',
          message:
            'PostgreSQL ажиллахгүй байна. Docker: docker compose -f backend/docker-compose.yml up -d postgres'
        })
      );
    }
    request.log.error({ err }, 'unhandled request error');
    return reply.status(500).send(
      errorBody({
        request,
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Internal server error'
      })
    );
  });

  registerVoicemailLocalFileRoute(app);
  registerMessageFileLocalRoute(app);

  const socketCtx = { io: null };
  await registerChatRoutes(app, { getIo: () => socketCtx.io });

  await app.ready();
  if (attachSocket) {
    socketCtx.io = createSocketServer(app.server);
  }

  return app;
}

module.exports = { buildChatApp };
