const { z } = require('zod');
const dotenv = require('dotenv');
const path = require('node:path');

// Match auth-service: apply .env on top of process.env so shell/System env cannot
// shadow backend/.env only when runtime env is missing (e.g. local dev on Windows).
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
  CHAT_PORT: z.coerce.number().default(3002),
  CHAT_PUBLIC_BASE_URL: z
    .preprocess((v) => (v === '' || v == null ? undefined : v), z.string().min(1).optional())
    .transform((value) => (value ? value.replace(/\/$/, '') : value)),
  DATABASE_URL: z.string().min(1),

  JWT_ACCESS_SECRET: z.string().min(16),

  REDIS_URL: z.string().min(1),
  LIVEKIT_URL: z.preprocess((v) => (v === '' ? undefined : v), z.string().min(1).optional()),
  LIVEKIT_API_KEY: z.preprocess((v) => (v === '' ? undefined : v), z.string().min(1).optional()),
  LIVEKIT_API_SECRET: z.preprocess((v) => (v === '' ? undefined : v), z.string().min(1).optional()),
  NVIDIA_API_KEY: z.preprocess((v) => (v === '' ? undefined : v), z.string().min(1).optional()),
  NVIDIA_CHAT_API_KEY: z.preprocess((v) => (v === '' ? undefined : v), z.string().min(1).optional()),
  NVIDIA_EMBED_API_KEY: z.preprocess((v) => (v === '' ? undefined : v), z.string().min(1).optional()),
  NVIDIA_BASE_URL: z
    .string()
    .min(1)
    .default('https://integrate.api.nvidia.com/v1')
    .transform((value) => value.replace(/\/$/, '')),
  NVIDIA_CHAT_MODEL: z.string().min(1).default('meta/llama-3.3-70b-instruct'),
  NVIDIA_EMBED_MODEL: z.string().min(1).default('nvidia/nv-embed-v1'),
  NVIDIA_WHISPER_MODEL: z.string().min(1).default('nvidia/whisper-large-v3'),
  // true: POST /ai/* (/search, /llm-query, /chat) баталгаажуулалт шаардана — chat-тай ижил: HttpOnly access_token cookie эсвэл Authorization: Bearer. Анхдагч: production=true, dev=false.
  AI_REQUIRE_AUTH: z
    .preprocess((v) => {
      if (v === undefined || v === '' || v == null) return undefined;
      const s = String(v).toLowerCase();
      if (['true', '1', 'yes'].includes(s)) return true;
      if (['false', '0', 'no'].includes(s)) return false;
      return undefined;
    }, z.boolean().optional()),
  CORS_ORIGINS: z
    .string()
    .optional()
    .transform((v) =>
      (v ?? '')
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean)
    ),

  COOKIE_DOMAIN: z.preprocess((v) => (v === '' || v == null ? undefined : v), z.string().min(1).optional()),
  COOKIE_SAME_SITE: z.enum(['lax', 'strict', 'none']).optional(),
  CSRF_ENABLED: z
    .preprocess((v) => {
      if (v === undefined || v === '' || v == null) return undefined;
      const s = String(v).toLowerCase();
      if (['false', '0', 'no'].includes(s)) return false;
      if (['true', '1', 'yes'].includes(s)) return true;
      return undefined;
    }, z.boolean().optional()),

  S3_BUCKET: z.preprocess((v) => (v === '' ? undefined : v), z.string().min(1).optional()),
  S3_REGION: z.preprocess((v) => (v === '' ? undefined : v), z.string().min(1).optional()),
  AWS_ACCESS_KEY_ID: z.preprocess((v) => (v === '' ? undefined : v), z.string().min(1).optional()),
  AWS_SECRET_ACCESS_KEY: z.preprocess((v) => (v === '' ? undefined : v), z.string().min(1).optional()),

  // Example: https://<bucket>.s3.<region>.amazonaws.com
  S3_PUBLIC_BASE_URL: z.preprocess((v) => (v === '' ? undefined : v), z.string().optional()),
  // OpenAPI Swagger UI (`GET /docs`). Production-д анхдагчид унтраалттай; шаардлагатай бол `ENABLE_API_DOCS=true`.
  ENABLE_API_DOCS: z
    .preprocess((v) => {
      if (v === undefined || v === '' || v == null) return undefined;
      const s = String(v).toLowerCase();
      if (['true', '1', 'yes'].includes(s)) return true;
      if (['false', '0', 'no'].includes(s)) return false;
      return undefined;
    }, z.boolean().optional())
});

const parsed = EnvSchema.parse(process.env);
const { AI_REQUIRE_AUTH, ENABLE_API_DOCS, CSRF_ENABLED, ...rest } = parsed;
const enableApiDocs =
  ENABLE_API_DOCS === true || (ENABLE_API_DOCS !== false && rest.NODE_ENV !== 'production');
const csrfEnabled = CSRF_ENABLED !== false;
const config = {
  ...rest,
  aiRequireAuth: AI_REQUIRE_AUTH ?? rest.NODE_ENV === 'production',
  enableApiDocs,
  csrfEnabled
};

module.exports = { config };

