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
const LocalStore = require('@fastify/rate-limit/store/LocalStore');
const RedisStore = require('@fastify/rate-limit/store/RedisStore');
const rawBody = require('fastify-raw-body');

const { config } = require('./config');
const { registerRoutes } = require('./routes');
const { prisma } = require('./lib/prisma');
const { errorBody } = require('./lib/errors');
const { isDatabaseUnavailableError } = require('./lib/prismaErrors');
const routeSchemas = require('./lib/authRouteSchemas');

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
 * @param {{ logger?: boolean | object, startSchedulers?: boolean, csrfProtection?: boolean }} [opts]
 */
async function buildAuthApp(opts = {}) {
  const { logger = true, startSchedulers = true, csrfProtection } = opts;
  const useCsrf = typeof csrfProtection === 'boolean' ? csrfProtection : config.csrfEnabled;

  const app = Fastify({
    logger,
    redact: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]'],
    trustProxy: true
  });

  let rateLimitRedis = null;
  let cleanupTimer = null;
  const rateLimitCache = 5000;
  const rateLimitOpts = {
    max: 120,
    timeWindow: '1 minute',
    allowList: ['/health', '/auth/csrf'],
    skipOnError: true,
    cache: rateLimitCache
  };

  function createResilientRateLimitStore({ redisClient, namespaceKey }) {
    // Store interface: incr(key, cb, timeWindow, max) + child(routeOptions)
    return class ResilientRateLimitStore {
      constructor({ continueExceeding, exponentialBackoff }) {
        this.localStore = new LocalStore(continueExceeding, exponentialBackoff, rateLimitCache);
        this.redisStore = redisClient
          ? new RedisStore(continueExceeding, exponentialBackoff, redisClient, namespaceKey)
          : null;
      }

      incr(ip, cb, timeWindow, max) {
        if (!this.redisStore) return this.localStore.incr(ip, cb, timeWindow, max);

        // Redis дээрээс инк хийх. Алдаа гарвал in-memory рүү fallback хийнэ.
        this.redisStore.incr(ip, (err, res) => {
          if (err || !res) {
            return this.localStore.incr(ip, cb, timeWindow, max);
          }
          return cb(null, res);
        }, timeWindow, max);
      }

      child(routeOptions) {
        // child() дуудагдах үед LocalStore/RedisStore тус тусдаа endpoint-ийн
        // өөр хязгаар авахын тулд өөр store instances гаргана.
        const childStore = Object.create(Object.getPrototypeOf(this));
        childStore.localStore = this.localStore.child(routeOptions);
        childStore.redisStore = this.redisStore ? this.redisStore.child(routeOptions) : null;
        return childStore;
      }
    };
  }

  if (config.REDIS_URL) {
    const redisCandidate = new Redis(config.REDIS_URL, {
      connectTimeout: 2_000,
      maxRetriesPerRequest: 1,
      lazyConnect: true,
      retryStrategy() {
        return null;
      }
    });

    const timeoutMs = 1500;
    const timeoutPromise = new Promise((_, reject) => setTimeout(() => reject(new Error('redis ping timeout')), timeoutMs));
    try {
      // Redis store ажиллахгүй бол rate-limit-г skip хийх магадлалыг бууруулж,
      // эхлээд ping хийгээд амжилтгүй бол in-memory (redisгүй) fallback ашиглуулна.
      await Promise.race([redisCandidate.ping(), timeoutPromise]);

      rateLimitRedis = redisCandidate;
      let lastRedisErrorLog = 0;
      rateLimitRedis.on('error', (err) => {
        const now = Date.now();
        if (now - lastRedisErrorLog > 60_000) {
          lastRedisErrorLog = now;
          app.log.warn({ err }, 'rate-limit Redis store error — enforcement may skipOnError');
        }
      });
      rateLimitRedis.on('connect', () => {
        app.log.info('rate-limit Redis connected');
      });

      rateLimitOpts.redis = rateLimitRedis;
      rateLimitOpts.nameSpace = 'auth-rl-';
    } catch (err) {
      app.log.warn(
        { err },
        'rate-limit Redis unreachable; falling back to in-memory rate limiting (redis store not registered, so skipOnError is irrelevant)'
      );
      redisCandidate.disconnect();
      rateLimitRedis = null;
    }
  }

  // NOTE: Rate-limit plugin-ийн `store` option-оор resilient store өгснөөр
  // runtime үед Redis тасарсан ч in-memory fallback руу шилжинэ.
  const ResilientStoreCtor = createResilientRateLimitStore({
    redisClient: rateLimitRedis,
    namespaceKey: 'auth-rl-'
  });

  app.addHook('onClose', async () => {
    if (cleanupTimer) clearInterval(cleanupTimer);
    await prisma.$disconnect();
    if (rateLimitRedis) rateLimitRedis.disconnect();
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
        info: { title: 'Tears Auth API', version: '1.0.0' },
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
      files: 1,
      fileSize: 5 * 1024 * 1024
    }
  });
  // Stripe webhook signature verification needs raw body.
  await app.register(rawBody, {
    field: 'rawBody',
    global: false,
    encoding: false,
    runFirst: true
  });

  // `redis` / `nameSpace` талбар plugin дээр ашиглахгүй, resilient store өөрөө fallback хийнэ.
  const pluginRateLimitOpts = { ...rateLimitOpts };
  delete pluginRateLimitOpts.redis;
  delete pluginRateLimitOpts.nameSpace;
  pluginRateLimitOpts.store = ResilientStoreCtor;
  app.register(rateLimit, pluginRateLimitOpts);

  if (startSchedulers) {
    const cleanupPasswordResetTokens = async () => {
      const now = new Date();
      const result = await prisma.passwordResetToken.deleteMany({
        where: {
          OR: [{ expiresAt: { lt: now } }, { usedAt: { not: null } }]
        }
      });
      const deletedCount = result.count;
      if (deletedCount > 0) {
        app.log.info({ deletedCount }, 'cleaned password reset tokens');
      }
    };

    const cleanupIntervalMs = Math.max(60, config.PASSWORD_RESET_CLEANUP_INTERVAL_SECONDS) * 1000;
    cleanupTimer = setInterval(() => {
      cleanupPasswordResetTokens().catch((err) => {
        app.log.warn({ err }, 'password reset token cleanup failed');
      });
    }, cleanupIntervalMs);
    if (typeof cleanupTimer.unref === 'function') cleanupTimer.unref();
  }

  app.get('/health', { schema: routeSchemas.healthGet }, async () => ({
    ok: true,
    service: 'auth',
    uptimeSec: Math.round(process.uptime())
  }));
  app.get('/ready', { schema: routeSchemas.readyGet }, async (request, reply) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      let redisOk = false;
      if (rateLimitRedis) {
        try {
          await Promise.race([
            rateLimitRedis.ping(),
            new Promise((_, reject) => setTimeout(() => reject(new Error('redis ping timeout')), 1500))
          ]);
          redisOk = true;
        } catch {
          redisOk = false;
        }
      }
      return reply.send({ ok: true, redis: redisOk });
    } catch (err) {
      request.log.error({ err }, 'readiness check failed');
      return reply.status(503).send({ ok: false });
    }
  });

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
    if (String(err?.message) === 'UNAUTHORIZED') {
      return reply.status(401).send(errorBody({ request, code: 'UNAUTHORIZED', message: 'Unauthorized' }));
    }
    if (String(err?.message) === 'CORS_NOT_ALLOWED') {
      return reply.status(403).send(errorBody({ request, code: 'CORS_NOT_ALLOWED', message: 'Origin is not allowed' }));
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

  if (useCsrf) {
    const { registerMutatingCsrfHook } = require('./lib/csrf');
    registerMutatingCsrfHook(app);
  }

  await registerRoutes(app, { csrfEnabled: useCsrf });

  return app;
}

module.exports = { buildAuthApp };
