const { z } = require('zod');
const dotenv = require('dotenv');
const path = require('node:path');

const envPath = path.resolve(__dirname, '../../../.env');
const dotenvResult = dotenv.config({ path: envPath });
if (dotenvResult.parsed) {
  for (const [key, value] of Object.entries(dotenvResult.parsed)) {
    if (process.env[key] == null || process.env[key] === '') {
      process.env[key] = value;
    }
  }
}

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
    .default('info'),
  AUTH_PORT: z.coerce.number().default(3001),
  DATABASE_URL: z.string().min(1),
  JWT_ACCESS_SECRET: z.string().min(16),
  JWT_REFRESH_SECRET: z.string().min(16),
  JWT_ACCESS_EXPIRES_SECONDS: z.coerce.number().default(15 * 60),
  JWT_REFRESH_EXPIRES_SECONDS: z.coerce.number().default(30 * 24 * 60 * 60),
  LOGIN_LOCKOUT_MAX_ATTEMPTS: z.coerce.number().default(5),
  LOGIN_LOCKOUT_WINDOW_SECONDS: z.coerce.number().default(15 * 60),
  LOGIN_LOCKOUT_SECONDS: z.coerce.number().default(10 * 60),
  PASSWORD_RESET_EXPIRES_SECONDS: z.coerce.number().default(15 * 60),
  PASSWORD_RESET_CLEANUP_INTERVAL_SECONDS: z.coerce.number().default(10 * 60),
  APP_BASE_URL: z.string().url().default('http://localhost:5173'),
  GOOGLE_CLIENT_ID: z.preprocess((v) => (v === '' || v == null ? undefined : v), z.string().min(10).optional()),
  GOOGLE_CLIENT_SECRET: z.preprocess((v) => (v === '' || v == null ? undefined : v), z.string().min(10).optional()),
  GOOGLE_AUTH_ROLLBACK_URL: z.preprocess((v) => (v === '' || v == null ? undefined : v), z.string().url().optional()),
  SMTP_HOST: z.preprocess((v) => (v === '' || v == null ? undefined : v), z.string().min(1).optional()),
  SMTP_PORT: z.coerce.number().default(587),
  SMTP_USER: z.preprocess((v) => (v === '' || v == null ? undefined : v), z.string().min(1).optional()),
  SMTP_PASS: z.preprocess((v) => (v === '' || v == null ? undefined : v), z.string().min(1).optional()),
  SMTP_FROM: z.preprocess((v) => (v === '' || v == null ? undefined : v), z.string().email().optional()),
  ADMIN_EMAIL: z.string().email().optional(),
  CORS_ORIGINS: z
    .string()
    .optional()
    .transform((v) =>
      (v ?? '')
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean)
    ),
  REDIS_URL: z.preprocess((v) => (v === '' || v == null ? undefined : v), z.string().min(1).optional()),
  // HttpOnly cookie: жишээ нь `.example.com` (SPA ба API өөр subdomain үед).
  COOKIE_DOMAIN: z.preprocess((v) => (v === '' || v == null ? undefined : v), z.string().min(1).optional()),
  // Өөр subdomain дээр SPA+API: `none` (заавал HTTPS / secure cookie). Анхдагч `lax`.
  COOKIE_SAME_SITE: z.enum(['lax', 'strict', 'none']).optional(),
  // OpenAPI Swagger UI (`GET /docs`). Production-д анхдагчид унтраалттай; VPN/дотоод орчинд `ENABLE_API_DOCS=true`.
  ENABLE_API_DOCS: z
    .preprocess((v) => {
      if (v === undefined || v === '' || v == null) return undefined;
      const s = String(v).toLowerCase();
      if (['true', '1', 'yes'].includes(s)) return true;
      if (['false', '0', 'no'].includes(s)) return false;
      return undefined;
    }, z.boolean().optional()),
  CSRF_ENABLED: z
    .preprocess((v) => {
      if (v === undefined || v === '' || v == null) return undefined;
      const s = String(v).toLowerCase();
      if (['false', '0', 'no'].includes(s)) return false;
      if (['true', '1', 'yes'].includes(s)) return true;
      return undefined;
    }, z.boolean().optional())
  ,

  STRIPE_SECRET_KEY: z.preprocess((v) => (v === '' || v == null ? undefined : v), z.string().min(10).optional()),
  // Optional: if it's not a real Stripe secret, ignore it.
  STRIPE_WEBHOOK_SECRET: z.preprocess((v) => {
    if (v === '' || v == null) return undefined;
    const s = String(v).trim();
    if (s === 'whsec_...' || s === '...') return undefined;
    if (!s.startsWith('whsec_')) return undefined;
    return s;
  }, z.string().optional()),
  // Optional: Price ID for subscription checkout; ignore placeholders.
  STRIPE_PRICE_ID: z.preprocess((v) => {
    if (v === '' || v == null) return undefined;
    const s = String(v).trim();
    if (s === 'price_...' || s === '...') return undefined;
    if (!s.startsWith('price_')) return undefined;
    return s;
  }, z.string().optional()),
  STRIPE_PRODUCT_ID: z.preprocess((v) => {
    if (v === '' || v == null) return undefined;
    const s = String(v).trim();
    if (s === 'prod_...' || s === '...') return undefined;
    if (!s.startsWith('prod_')) return undefined;
    return s;
  }, z.string().optional())
});

const parsed = EnvSchema.parse(process.env);
const enableApiDocs =
  parsed.ENABLE_API_DOCS === true ||
  (parsed.ENABLE_API_DOCS !== false && parsed.NODE_ENV !== 'production');
const csrfEnabled = parsed.CSRF_ENABLED !== false;

const config = { ...parsed, enableApiDocs, csrfEnabled };

module.exports = { config };

