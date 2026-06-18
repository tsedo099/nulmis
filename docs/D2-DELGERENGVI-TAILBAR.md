# Tears (D2 Backend) — төслийн бүрэн техникийн тайлбар

Энэ файл нь **эхнээс нь** репозиторид байгаа бүх үндсэн хэсгийг (өгөгдлийн сан, auth, chat, socket, redis, seed, frontend, Docker) мөн **D2 нэмэлт өөрчлөлтүүдийг** нэг дор дэлгэрэнгүй тайлбарлана. Ажиллуулах алхмууд `README.md`-д; энд **_яаж ажилладаг_** тал дээр төвлөрнө.

---

## Агуулгын хүснэгт

| # | Хэсэг |
|---|--------|
| 0 | [Танилцуулга ба зорилго](#0-танилцуулга-ба-зорилго) |
| 1 | [Репозиторийн бүтэц](#1-репозиторийн-бүтэц-monorepo) |
| 2 | [PostgreSQL + Prisma](#2-postgresql--prisma-бүх-загвар) |
| 3 | [Root script ба `.env`](#3-root-npm-scripts-ба-env) |
| 4 | [Auth service](#4-auth-service-appsauth-service) |
| 5 | [Chat service — REST](#5-chat-service-rest-бүх-endpoint) |
| 6 | [Socket.IO](#6-socketio-realtime) |
| 7 | [Redis-ийн бүх ашиглалт](#7-redis-ийн-бүх-ашиглалт) |
| 8 | [S3 + Voicemail](#8-s3--voicemail) |
| 9 | [Docker Compose](#9-docker-compose) |
| 10 | [Seed (`prisma/seed.js`)](#10-seed-prismaseedjs) |
| 11 | [Frontend](#11-frontend-nulmisfront) |
| 12 | [D2 нэмэлтүүд + сүүлд хийсэн шинэчлэлт](#12-d2-нэмэлтүүд--сүүлд-хийсэн-шинэчлэлт) |
| 12.13 | [2026-03 сарын сайжруулалт (тест, нууц үг, CORS, AI, Swagger, Redis)](#1213-2026-03-сарын-сайжруулалт) |
| 12.14 | [buildApp, integration тест, Swagger өргөтгөл, Chat DB 503, schema validation](#1214-buildapp-integration-тест-swagger-өргөтгөл-chat-db-503-schema-validation) |
| 12.15 | [Chat `setErrorHandler` — FORBIDDEN / эрх, INVALID_TOKEN → 403/401](#1215-chat-seterrorhandler--forbidden--эрх-invalid_token--403401) |
| 13 | [Файлуудын индекс](#13-шинээр-нэмэгдсэнэсвэл-өөрчлөгдсөн-файлууд) |
| 14 | [Backend deep-dive (юу хийдэг + яагаад)](#14-backend-deep-dive-юу-хийдэг--яагаад) |
| 15 | [Эхнээс нь бүрэн шалгах заавар](#15-эхнээс-нь-бүрэн-шалгах-заавар) |
| — | [Нэгтгэсэн сайжруулалт ба дутуу (security / backend / front)](./NEGTGEGDSEN-SAJRUULALT-BA-DUTUU.md) |

---

## 0. Танилцуулга ба зорилго

**Tears** нь **Auth** (нэвтрэх систем) ба **Chat** (суваг, мессеж, realtime) гэсэн хоёр тусдаа Fastify сервертэй backend юм. Нэг PostgreSQL өгөгдлийн санг **Prisma**-аар хуваан ашиглана. Realtime хэсэг **Socket.IO** + **Redis** (adapter, presence, typing, cache). Эрхийн загвар **CASL** (permission-оос ability үүсгэнэ).

**Яагаад хоёр порт:** Auth (ихэвчлэн `3001`) нь таамаглалгүй login/refresh; Chat (ихэвчлэн `3002`) нь суваг + JWT-д суурилсан хамгаалалт. Клиент хоёуланг нь дуудна.

---

## 1. Репозиторийн бүтэц (monorepo)

```
tears/
├── apps/
│   ├── auth-service/     # Fastify, нэвтрэх
│   ├── chat-service/     # Fastify + Socket.IO
│
├── nulmis/
│   └── front/             # Vite + React frontend
├── prisma/
│   ├── schema.prisma      # DB загвар (гэнэтийн эх үүсвэр)
│   └── seed.js            # Role, permission, demo user
├── docs/
│   ├── D2-DELGERENGVI-TAILBAR.md   # Бүрэн техникийн тайлбар
│   └── NEGTGEGDSEN-SAJRUULALT-BA-DUTUU.md   # Сайжруулалт + дутуу (security/backend/front)
├── docker-compose.yml      # Postgres + Redis
├── package.json           # workspaces: apps/*
└── .env                   # DATABASE_URL, JWT, REDIS, S3 г.м. (root)
```

**Ажиллуулах:** `npm run dev` нь `concurrently` ашиглан `apps/auth-service` болон `apps/chat-service`-ийн `dev` script-ийг зэрэг асаадаг. Prisma командууд **root**-оос (`npm run prisma:generate`, `npm run prisma:seed`, `npx prisma migrate dev`) — учир нь `schema.prisma` root-д байрлана.

---

## 2. PostgreSQL + Prisma (бүх загвар)

Файл: `prisma/schema.prisma`.

**Анхаар:** `gen_random_uuid()` ашиглагддаг тул Postgres дээр `CREATE EXTENSION IF NOT EXISTS pgcrypto;` шаардлагатай (`README`-д заасан).

### Enum-үүд

| Enum | Утгууд | Утга |
|------|--------|------|
| `ChannelType` | `group`, `dm` | Бүлгийн чат эсвэл хоёр хүний DM |
| `FriendStatus` | `pending`, `accepted`, `blocked` | Найзын хүсэлтийн төлөв |
| `PermissionScope` | `any`, `own` | CASL дээр өөрийн мөрөнд л хязгаарлах эсэх |

### Загварууд (товч үүрэг)

| Загвар | Гол талбар / онцлог |
|--------|------------------------|
| **User** | `username`, `email`, `passwordHash`, `profileImageUrl`. Role, channel, message, friend, voicemail, refreshToken, location, auditLog-той холбогдоно. |
| **Role** | `roleName` (жишээ нь `user`, `tester`). |
| **Permission** | `action`, `subject`, `scope`. `@@unique([action, subject, scope])`. |
| **RolePermission** | Role ↔ Permission many-to-many. |
| **UserRole** | User ↔ Role many-to-many. |
| **Channel** | `type`, `name` (group-д), `dmKey` (DM-д: хоёр user ID-г эрэмбэлсэн string — ижил хос хүнд нэг суваг). |
| **ChannelMember** | `channelId` + `userId` уникаль — гишүүн эсэхийг энэ мөрөөр шалгана. |
| **Message** | Сувгийн текст мессеж. |
| **Reaction** | Нэг мессеж + нэг хэрэглэгчид нэг emoji (`@@unique([messageId, userId])`). |
| **Friend** | `userId` (илгээгч), `friendId` (хүлээн авагч), `status`. |
| **Voicemail** | `fromUserId`, `toUserId`, `audioUrl` (ихэвчлэн S3), `durationSeconds`. |
| **RefreshToken** | JWT refresh rotation — `tokenHash`, `expiresAt`, `revokedAt`. |
| **Location** | Хэрэглэгчийн `lat`, `lng`, цаг. |
| **AuditLog** | `actorUserId`, `action`, `subject`, `subjectId`, `metadata`, `createdAt` — auth/chat critical үйлдлийн мөр хадгална. |

**Cascade:** Олон газар `onDelete: Cascade` — жишээ нь User уствал холбоотой refresh token, member мөрүүд цэвэрлэгдэнэ (бодит prod-д “soft delete” сонголт байж болно).

---

## 3. Root `npm` scripts ба `.env`

### `package.json` (root)

| Script | Утга |
|--------|------|
| `npm run dev` | Auth + Chat хоёуланг `backend/apps/*` workspace-оор зэрэг асаана. |
| `npm run dev:front` | `front` (Vite) асаана. |
| `npm run dev:all` | Auth + Chat + Front зэрэг. |
| `npm run prisma:generate` | Prisma Client үүсгэнэ (`backend/prisma/schema.prisma`). |
| `npm run prisma:studio` | Prisma Studio (`--schema backend/prisma/schema.prisma`). |
| `npm run prisma:seed` | `backend/prisma/seed.js` ажиллуулна. |
| `npm test` | Node built-in test runner: нэгж тестүүд (`password`, `socketCors`, `aiResponse`, `prismaErrors`) + **integration** (`backend/test/integration/http.integration.test.js`) — `buildAuthApp`/`buildChatApp` + `inject()`. |

### `.env` (root — хоёр service `../../../.env` гэж уншина)

**Auth** (`apps/auth-service/src/config.js`): `DATABASE_URL`, `JWT_ACCESS_SECRET` (≥16 тэмдэгт), `JWT_REFRESH_SECRET` (≥16), `AUTH_PORT`, хугацаанууд; сонголттой `REDIS_URL`.

**Chat** (`apps/chat-service/src/config.js`): `DATABASE_URL`, `JWT_ACCESS_SECRET`, `CHAT_PORT`, `REDIS_URL` (заавал), сонголттой S3 талбарууд.

**Socket** нэвтрэхэд access token шалгахдаа auth-той **ижил** `JWT_ACCESS_SECRET` байх ёстой. `NODE_ENV`, `LOG_LEVEL`, `CORS_ORIGINS` мөн аль аль service дээр env-ээр удирдагдана. **Cookie auth:** auth нэвтрэлт `access_token` / `refresh_token` HttpOnly cookie; chat REST болон Socket нь `Cookie` эсвэл `Authorization: Bearer` (script client) уншина. `COOKIE_DOMAIN`, `COOKIE_SAME_SITE` (жишээ нь өөр subdomain-д `none` + HTTPS) — `backend/.env.example`.

**Swagger UI (`/docs`):** `ENABLE_API_DOCS` (`true`/`false`) сонголттой. **Анхдагч:** `NODE_ENV=production` үед **унтраалттай** (API гадаргуу нээлттэй үлдэхгүй); development/test-д асаалттай. Дотоод сүлжээ/VPN-д production-д ч нээхийг хүсвэл `ENABLE_API_DOCS=true` (`backend/.env.example`-д тайлбартай).

---

## 4. Auth service (`apps/auth-service`)

### Файлуудын үүрэг (гол нь)

| Файл | Үүрэг |
|------|--------|
| `src/app.js` | **(12.14)** `buildAuthApp()` — Fastify апп бүртгэх, `/health`, `/ready`, алдаа баригч, route; `inject()` тестэд ашиглана. `config.enableApiDocs` үнэн үед л Swagger + `/docs`. |
| `src/index.js` | `buildAuthApp()` + `listen` + graceful shutdown. |
| `src/config.js` | `dotenv` + Zod-оор env баталгаажуулах. |
| `src/routes/auth.routes.js` | Бүх `/auth/*` endpoint. |
| `src/routes/admin.routes.js` | `/admin/audit-logs` endpoint (admin-only, cursor pagination/filter). |
| `src/lib/password.js` | bcrypt агшаалт/шалгалт. |
| `src/lib/jwt.js` | access / refresh JWT гаргах, шалгах. |
| `src/lib/prisma.js` | Prisma client singleton. |
| `src/lib/ability.js` | Хэрэглэгчийн role → CASL `Ability` (chat-тай ижил загвар). |
| `src/lib/audit.js` | AuditLog-д best-effort бичилт (flow эвдэхгүйгээр). |
| `src/lib/errors.js` | Нэг хэлбэрийн алдааны body (`code`, `message`, `details`, `requestId`). |
| `src/lib/prismaErrors.js` | **(12.14)** `isDatabaseUnavailableError` — DB холбогдохгүй үед **503** (хуучнаас хойш `app.js` дээр төвлөрсөн). |
| `src/lib/authRouteSchemas.js` | **(12.14)** OpenAPI `schema` объектууд — `/auth/*`, `/admin/*`. |

### Endpoint-ууд — хэрхэн ажилладаг

| Метод | Зам | Логик товч |
|--------|-----|------------|
| **POST** | `/auth/register` | Zod: username 3–32, email, password **≥10** (уртын доод хязгаар нь `validatePasswordStrength`-тай нийцсэн). Давхар username/email бол **409**. Чанарын дүрэм (том/жижиг үсэг, тоо, тусгай тэмдэгт) зөрчвөл **400 WEAK_PASSWORD**. Хэрэглэгч үүсгэж, `roleName: user` байвал `UserRole` холбоно. |
| **POST** | `/auth/login` | Email + password. `bcrypt` шалгана. **HttpOnly** `access_token` болон `refresh_token` cookie (`Set-Cookie`); JSON-д зөвхөн `user` (access/refresh body-д **үгүй**). Refresh token DB логик өмнөхтэй ижил (`jti` = SHA-256 hash). |
| **POST** | `/auth/refresh` | `refresh_token` HttpOnly cookie эсвэл body `refreshToken` (API client). Rotation ижил; шинэ cookie + JSON `{ ok: true }`. |
| **POST** | `/auth/logout` | Cookie эсвэл body-оос refresh уншиж revoke; **хоёр** auth cookie `clearCookie`; үргэлж **204**. |
| **GET** | `/auth/me` | `Authorization: Bearer <access>`. Хэрэглэгч + role нэрүүд. |
| **GET** | `/auth/permissions` | Хэрэглэгчийн бүх permission (action, subject, scope) жагсаалт. |
| **GET** | `/admin/audit-logs` | Зөвхөн `ADMIN_EMAIL`-тэй user. Cursor pagination (`nextCursor`), `action`/`actorUserId` filter дэмжинэ. |
| **GET** | `/docs` | OpenAPI UI (`@fastify/swagger` + `@fastify/swagger-ui`). **Production-д анхдагчид бүртгэгдэхгүй** — `ENABLE_API_DOCS=true` бол идэвхжинэ. |

**Алдаа:** Ижил contract-р буцна: `code`, `message`, `details`, `requestId`. Validation бол **400**, token/auth асуудал **401**, бусад нь **500**.

---

## 5. Chat service — REST (бүх endpoint)

Бүх protected замуудад `Authorization: Bearer <accessToken>` (chat-ийн `requireUserId`).

### Суваг (`channels.routes.js`)

| Метод | Зам | Утга |
|--------|-----|------|
| POST | `/channels/dm` | `{ withUserId }` эсвэл `{ withUsername }` — deterministic `dmKey`. Retry-safe, duplicate channel үүсгэхгүй. |
| POST | `/channels/group` | `{ name, memberIds?, memberUsernames? }` — username resolve дутуу байвал `UNKNOWN_USERNAMES`. |
| GET | `/channels?limit=&cursor=` | Cursor pagination-тай сувгийн жагсаалт (`nextCursor`). |
| GET | `/channels/:channelId` | Гишүүн бол гишүүдийн ID жагсаалттай дэлгэрэнгүй. |
| PATCH | `/channels/:channelId` | **D2:** Зөвхөн group, `{ name }`. |
| POST | `/channels/:channelId/members` | **D2:** Зөвхөн group, `{ userIds }`. |
| DELETE | `/channels/:channelId/members/me` | **D2:** Өөрийг хасах; гишүүн 0 бол сувгийг устгана. |
| DELETE | `/channels/:channelId/members/:targetUserId` | **D2:** Group-д бусадыг хасах. |
| DELETE | `/channels/:channelId` | **D2:** Гишүүн бол бүх сувгийг устгана. |

### Мессеж ба reaction (`messages.routes.js`)

| Метод | Зам | Утга |
|--------|-----|------|
| GET | `/channels/:channelId/messages?limit=&cursor=` | Cursor pagination + `nextCursor`. Эхний хуудсанд Redis cache ашиглана. |
| POST | `/channels/:channelId/messages` | `{ content }` — CASL check. `X-Idempotency-Key` дэмждэг, duplicate submit хамгаалалттай. |
| POST | `/channels/:channelId/reactions` | `{ messageId, emoji }` — upsert. **D2:** `reactionUpdated` socket. |

### Voicemail (`voicemail.routes.js`)

| Метод | Зам | Утга |
|--------|-----|------|
| POST | `/voicemail` | Multipart: талбар `toUserId`, `durationSeconds?`, файл `audio`. S3 руу оруулсны дараа `Voicemail` мөр. CASL: Voicemail `create`/`send` + `fromUserId`. |

### Presence (`presence.routes.js`)

| Метод | Зам | Утга |
|--------|-----|------|
| GET | `/presence/:userId` | Redis `online:user:<uuid>` түлхүүр байгаа эсэхээр `{ online: boolean }`. |

### Найз (`friends.routes.js`) — **D2**

`POST /friends/request`, `GET /friends`, `POST .../accept`, `DELETE ...`, `POST .../block` — логикийг доор [хэсэг 12](#12-d2-нэмэлт-файлууд-ба-өөрчлөлт-дэлгэрэнгүй)-д дэлгэрүүлсэн.

### Байршил (`locations.routes.js`) — **D2**

`POST /locations`, `GET /locations/me`.

### AI (`ai.routes.js`) — Groq (вектор сан биш)

Бүх замууд `prefix: '/ai'` доор бүртгэгдэнэ (жишээ нь `POST /ai/chat`).

| Метод | Зам | Утга |
|--------|-----|------|
| POST | `/ai/chat` | `{ message }` → Groq-оор хариу `{ answer }`. `GROQ_API_KEY` хоосон бол **503**. |
| POST | `/ai/llm-query` | **Шинэ канон зам:** `{ query, top_k? }` → `{ kind: 'groq_llm_answer', description, query, results[] }`. Энэ нь embedding/FAISS биш гэдгийг `description` + `kind`-ээр илэрхийлнэ. |
| POST | `/ai/search` | `/llm-query`-тай **ижил логик**, ижил JSON хариу; нэр нь хуучин клиентийн хувьд хадгалагдсан. |

**Аюулгүй байдал:** `AI_REQUIRE_AUTH` env (`true`/`false`). **Анхдагч:** `NODE_ENV=production` үед `true` — `Authorization: Bearer <access>` заавал; development-д ихэвчлэн `false`. Chat service `config.js` дээр `aiRequireAuth` талбараар тооцогдоно.

**Swagger:** дээрх гурван замд `tags`, `summary`, `body`/`response` schema тодорхойлогдсон.

### Chat — `app` / `index`

| Файл | Утга |
|------|------|
| `src/app.js` | **(12.14)** `buildChatApp()` — Fastify + бүх plugin, `/health`, `/ready`, алдаа баригч, route, `ready()` дараа сонголттой Socket.IO. **(12.15)** `setErrorHandler`: `FORBIDDEN` / `INSUFFICIENT_PERMISSIONS` → **403**, `INVALID_TOKEN` → **401** (`errorBody`). Swagger `/docs` нь `config.enableApiDocs`-тай ижил дүрмээр. |
| `src/index.js` | `buildChatApp({ attachSocket: true })` + `listen` + signal. |

### Chat — нэмэлт lib файлууд

| Файл | Утга |
|------|------|
| `src/lib/auth.js` | Bearer token → JWT verify → `sub` (userId). |
| `src/lib/jwt.js` | Chat service зөвхөн **access** token шалгана (auth-тай ижил нууц). |
| `src/lib/prisma.js` | Prisma client. |
| `src/lib/redis.js` | `ioredis`: нэг үндсэн клиент + `duplicate()`-аар pub/sub (Socket.IO adapter) — subscriber/command холилдох алдааг багасгана. |
| `src/lib/socketCors.js` | Socket.IO-ийн CORS: **production** дээр зөвхөн `CORS_ORIGINS` жагсаалтад байгаа origin; жагсаалт хоосон бол тохиргоо алдаа. |
| `src/lib/aiResponse.js` | LLM хайлтын нэг мөр хариуг `{ kind, description, query, results }` бүтэц болгон оруулна. |
| `src/lib/ability.js` | Permission-оос CASL ability; `own` scope нь Message-д `userId`, Voicemail-д `fromUserId` нөхцөлтэй. |
| `src/lib/s3.js` | AWS SDK `PutObject` — env дутвал алдаа. |
| `src/lib/idempotency.js` | Redis-backed idempotency (`X-Idempotency-Key`) helper. |
| `src/lib/messageCache.js` | Message cache versioning (`cache:messages:ver:<channelId>`). |
| `src/lib/audit.js` | Channel/message critical action бүрт audit log best-effort бичнэ. |
| `src/lib/errors.js` | Нэг мөр error contract (`code/message/details/requestId`). |
| `src/lib/prismaErrors.js` | **(12.14)** `isDatabaseUnavailableError` — chat `setErrorHandler` дээр **503 DATABASE_UNAVAILABLE**. |

---

## 6. Socket.IO (realtime)

Файл: `apps/chat-service/src/socket/index.js`.

### Холболт

- Клиент: `io(CHAT_URL, { path: '/socket.io', auth: { token: accessToken }, transports: [...] })`.
- Сервер handshake-д token байхгүй эсвэл JWT буруу бол холболтыг таслана.

### CORS (production бодлого)

- Файл: `backend/apps/chat-service/src/lib/socketCors.js` — `buildSocketIoCors(config)`.
- **Development / test:** бүх origin зөвшөөрнө (хөгжүүлэлтэд хялбар).
- **Production (`NODE_ENV=production`):** зөвхөн `CORS_ORIGINS` (таслалаар тусгаарласан жагсаалт)-д орсон origin л зөвшөөрнө. Жагсаалт **хоосон** бол холболт амжилтгүй (тохиргоог заавал бөглөх ёстой).
- HTTP API-ийн CORS (Fastify `@fastify/cors`) өмнө нь ижил `CORS_ORIGINS` ашигладагтай уялдуулсан зарчим.

### Сервер талын үйл явц

1. **Ability:** `buildAbilityForUser` — ямар нэг event/web-д ижил эрхийн загвар.  
2. **Presence:** `online:user:<userId>` Redis-д TTL ~60 сек; олон tab/socket нэг user-д `onlineCounts` Map + `setInterval` TTL сэргээлт (heartbeat). Сүүлийн socket таслахад key устгана.  
3. **Redis adapter:** `io.adapter(createAdapter(redisPub, redisSub))` — олон процесс горимд room/event зөв тархана.

### Client → server event-үүд

| Event | Ачаа | Утга |
|--------|------|------|
| `joinChannel` | `{ channelId }` | `ChannelMember` шалгаад `channel:<id>` room-д оруулна. Ack: `{ ok }` эсвэл `{ error }`. |
| `leaveChannel` | `{ channelId }` | Room-оос гаргана. |
| `typing` | `{ channelId }` | Гишүүн бол Redis `typing:<channelId>:<userId>` TTL ~10с; room-д `typing` emit. |
| `stopTyping` | `{ channelId }` | Redis key устгана; `stopTyping` emit. |
| `sendMessage` | `{ channelId, content }` | Гишүүн + CASL Message илгээх. DB-д бичиж, **D2:** message cache invalidate, дараа нь `messageCreated`. |

### Server → client event-үүд

| Event | Утга |
|--------|------|
| `messageCreated` | `{ message }` — REST эсвэл socket-оор үүссэн (D2-оос REST ч мөн илгээнэ). |
| `reactionUpdated` | `{ channelId, messageId, userId, emoji, reactionId }` — REST reaction-ийн дараа (D2). |
| `typing` / `stopTyping` | `{ channelId, userId }` |

---

## 7. Redis-ийн бүх ашиглалт

| Зориулалт | Түлхүүр / механизм | Тайлбар |
|------------|-------------------|---------|
| Socket.IO олон сервер | `redisPub`, `redisSub` | `@socket.io/redis-adapter`. Холболт: үндсэн `redis` клиентийн **`duplicate()`**-аар pub/sub үүсгэнэ (ioredis зөвлөмж). Subscriber горимын “шум” алдааны мессежийг `redis.js` дээр доогуур түвшинд дарах боломжтой. |
| Presence | `online:user:<uuid>` | String, EX ~60. |
| Typing тэмдэг | `typing:<channelId>:<userId>` | EX ~10. |
| Message list cache | `cache:messages:<channelId>:v:<ver>:limit:<n>:cursor:<x>` | Versioned cache; invalidate хийхдээ key scan устгах биш, version bump хийдэг. |
| Idempotency | `idem:<scope>:<userId>:<key>` | POST retry duplicate-ийг replay эсвэл in-progress хамгаалалттай барина. |
| Rate limit (chat) | `chat-rl-*` namespace | `@fastify/rate-limit` + тусдаа Redis client. |
| Rate limit (auth) | `auth-rl-*` (сонголттой) | `REDIS_URL` заасан үед. |

**Docker:** `docker-compose.yml` ихэвчлэн Redis-ийг host дээр **6380** портод гаргана — `.env` дээр `REDIS_URL=redis://localhost:6380` тааруул.

---

## 8. S3 + Voicemail

- `apps/chat-service/src/lib/s3.js`: `PutObjectCommand`, файлын `Key` нь `voicemail/<цаг>-<random>-<filename>`.  
- Шаардлагатай env: `S3_BUCKET`, `S3_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`; сонголттой `S3_PUBLIC_BASE_URL`.  
- Бүх зүйл дутвал upload үед `S3_NOT_CONFIGURED` алдаа.

---

## 9. Docker Compose

`docker-compose.yml`:

- **postgres:16** — `tears` user/db, порт 5432, volume `tears_pgdata`.  
- **redis:7** — AOF, порт (жишээ) host **6380** → container 6379.

Эхлүүлэх: `docker compose up -d`. Дараа нь root `.env`-ийн `DATABASE_URL` болон `REDIS_URL`-ийг эдгээртэй тааруулна.

---

## 10. Seed (`prisma/seed.js`)

**Permissions:** `Message` болон `Voicemail` дээр `send` + `create`, `scope: own` (CASL-д өөрийн мөртэй уялдана).

**Roles:** `user`, `tester` — хоёуланд дээрх permission-уудыг холбоно.

**Сонголттой admin:** `ADMIN_EMAIL`, `ADMIN_PASSWORD` (ба `ADMIN_USERNAME`) заавал бол admin user үүсгэж `user` role өгнө.

**Demo хэрэглэгчид:** `tester1@test.local`, `tester2@test.local` — анхдагч нууц **`Password123!`** (бүртгэлийн API-ийн чанарын дүрэмтэй ойролцоо; `TEST_USER1_*` / `TEST_USER2_*` env-ээр солино) — `tester` role.

Ажиллуулах: `npm run prisma:seed` (migration дууссаны дараа).

---

## 11. Frontend (`nulmis/front`)

- **Vite + React + Tailwind + Zustand** — нэвтрэх, суваг, мессеж, Socket (`socket.io-client`).  
- `VITE_AUTH_API_BASE_URL`, `VITE_CHAT_API_BASE_URL`, `VITE_AI_SEARCH_URL` — `.env.example` хар (`front/.env`).  
- `authStore`: login/register/logout гэх мэт; access token ихэвчлэн **localStorage** (`connect-auth` persist).  
- `chatStore`: суваг, мессеж, Socket холболт (`CHAT_API_BASE_URL`).  
- **Бүртгэлийн нууц үг:** input `minLength={10}` — backend Zod + `WEAK_PASSWORD` дүрэмтэй тааруулсан.  
- **Хайлтын хуудас (`AISearchPanel`):** `POST .../ai/llm-query` руу дуудна; боломжтой бол `Authorization: Bearer` илгээнэ (production-д AI auth идэвхтэй үед шаардлагатай). Хариу нь `{ results, description }` эсвэл хуучин массив хэлбэрийг хоёуланг нь уншина.  
- `App.jsx`: навигаци, chat UI гэх мэт (дэлгэрэнгүйг кодоос хар).

Энэ нь **backoffice биш**, зөвхөн API/socket урсгалыг гараар шалгах хэрэгсэл.

---

## 12. D2 нэмэлтүүд + сүүлд хийсэн шинэчлэлт

Энэ хэсэг нь “D2 бүрэн болгох” хөгжүүлэлтийн агуулгыг бүрэн бичсэн хэсэг.

### 12.1 `apps/chat-service/src/lib/socketRooms.js`

Socket.IO-ийн суваг өрөөний нэрийг нэг газраас: `roomForChannel(id)` → `"channel:" + id`. Ингэснээр `socket/index.js` болон `messages.routes.js` ижил нэршил ашиглана.

### 12.2 `apps/chat-service/src/lib/messageCache.js`

Эхний хувилбар нь key scan устгал байсан; сүүлд **versioned key design** руу шилжсэн:

- version key: `cache:messages:ver:<channelId>`
- cache key: `cache:messages:<channelId>:v:<version>:limit:<limit>:cursor:<cursor>`
- invalidate: key устгах биш `version` increment хийнэ.

Ингэснээр invalidate latency тогтвортой, key-space том болсон үед аюул багатай.

### 12.2.1 `apps/chat-service/src/lib/idempotency.js`

Redis дээр idempotency state хадгална:

- `beginIdempotentRequest(...)`
- `finishIdempotentRequest(...)`
- `cancelIdempotentRequest(...)`

`X-Idempotency-Key` ижил байвал:
- өмнөх дууссан response-г replay
- эсвэл боловсруулж байгаа бол `409 IDEMPOTENCY_IN_PROGRESS`

### 12.3 `apps/chat-service/src/routes/friends.routes.js`

- `POST /friends/request` `{ targetUserId }`: хоёр чиглэлийн **blocked** шалгана; хэрэв `B→A` pending байхад `A` хүсэлт илгээвэл мөрийг **accepted** болгоно (auto-accept).  
- `GET /friends`: `{ friends, incoming, outgoing, blocked }`.  
- `accept`: зөвхөн `friendId === би` ба `pending`.  
- `DELETE`: хоёр талын аль нэг нь мөрийг устгана.  
- `block`: мөрийг `blocked` болгоно.

### 12.4 `apps/chat-service/src/routes/locations.routes.js`

`POST /locations` `{ lat, lng }` (Zod хязгаар), `GET /locations/me?limit=`.

### 12.5 `channels.routes.js` өргөтгөл

- Group rename, гишүүн нэмэх/хасах, сувгийн lifecycle
- DM create: `withUserId` + `withUsername`
- Group create: `memberUsernames` resolve
- `UNKNOWN_USERNAMES` алдаа
- **Cursor pagination**: `GET /channels?limit=&cursor=`
- **Idempotency + transaction**: DM/group create retry-safe

### 12.6 `messages.routes.js` өөрчлөлт

- Мессеж үүсгэхэд cache version bump + `messageCreated`
- Reaction дараа `reactionUpdated`
- **Cursor pagination**: `GET /channels/:id/messages?limit=&cursor=`
- **Idempotency**: POST message retry-safe (`X-Idempotency-Key`)
- `getIo()` / `socketCtx` ашиглалт хэвээр

### 12.7 `socket/index.js`

`sendMessage`-ийн дараа мөн cache invalidate (Redis алдаа гарвал мессежийг буцаахгүй).

### 12.8 `apps/chat-service/src/index.js` дараалал

**Шинэчлэлт (12.14):** Ижил дарааллыг одоо `backend/apps/chat-service/src/app.js` (`buildChatApp`) хариуцна; `index.js` нь `buildChatApp({ attachSocket: true })` + `listen` л үлдсэн. Доорх нь логикийн дараалал (өөрчлөгдөөгүй):

1. Plugin + health.  
2. `socketCtx = { io: null }`.  
3. `registerChatRoutes` (бүх route энд).  
4. `await app.ready()`.  
5. `socketCtx.io = createSocketServer(app.server)` (`attachSocket: true` үед).  
6. `listen` (`index.js`-аас).

**Яагаад:** Fastify “аль хэдийн listening” болсон үед route нэмэхыг зөвшөөрдөггүй; `ready()`-г route-ын дараа, `listen()`-ийн өмнө дуудаж socket холбоно.

**Redis rate limit (chat):** Тусдаа `ioredis` клиент, `skipOnError: true`.

### 12.9 Auth service

Сонголттой `REDIS_URL` — ижил Redis rate limit store. `ioredis` dependency нэмэгдсэн.

### 12.12 Production hardening (сүүлд нэмсэн)

- **Refresh token reuse detection** (`/auth/refresh`): revoke болсон refresh token-ийг дахин ашиглавал compromise гэж үзээд тухайн user-ийн идэвхтэй refresh token-уудыг revoke хийдэг.  
- **Unified error contract**: auth/chat аль алинд `code/message/details/requestId` нэг хэлбэрээр алдаа буцаана.  
- **OpenAPI docs endpoint**: `GET /docs` auth (`3001`), chat (`3002`) — **production-д анхдагчид унтраалттай** (`ENABLE_API_DOCS`); dev/test-д асаалттай.  
- **AuditLog бичилт**: login/refresh/logout, channel create/delete, message/reaction дээр DB audit мөр үүсгэнэ (best-effort).

### 12.10 Frontend сүүлийн засварууд

- Username/email хайлттай DM UI
- Tab тусдаа auth session (`sessionStorage`)
- Socket auto-connect/rejoin (refreshгүй realtime)
- Login/register input text visibility fix
- Channels/messages дээр `Load more` cursor pagination UI

### 12.11 `README.md`

Шинэ endpoint-ууд, socket event, rate limit, cache тайлбар шинэчлэгдсэн.

### 12.13 2026-03 сарын сайжруулалт

Дараах ажлыг **нэг дор** хийж, репозиторийн `nulmis/` (backend + front + root `package.json`) дээр тусгагдсан. Зорилго: тестгүй байдал, нууц үгийн зөрүү, production CORS/AI бодлого, “хайлт” гэсэн нэр ба LLM логикийн зөрүү, Swagger-ийн агуулга, Redis subscriber-тэй холбоотой шумыг сайжруулах.

#### 12.13.1 Автомат тест (`npm test`)

- **Ажиллуулах:** репо үндсэн хавтас (`nulmis/`) дээр `npm test`.
- **Технологи:** Node.js **встроен** `node:test` + `node:assert/strict` (нэмэлт Jest/Vitest суулгалтгүй).
- **Файлууд:**
  - `backend/apps/auth-service/src/lib/password.test.js` — `validatePasswordStrength`: хүчтэй нууц дамжих, богино болон төрөл дутуу үед унах.
  - `backend/apps/chat-service/src/lib/socketCors.test.js` — `buildSocketIoCors`: dev-д бүх origin; production + хоосон `CORS_ORIGINS` татгалзах; production + жагсаалтад байгаа origin зөвшөөрөх.
  - `backend/apps/chat-service/src/lib/aiResponse.test.js` — `buildLlmQueryResponse`: `kind`, `query`, `results` бүтэц.
- **Сүүлд нэмэгдсэн** (`npm test`-д орсон): `prismaErrors.test.js`, `http.integration.test.js` — [§12.14.4–12.14.8](#1214-buildapp-integration-тест-swagger-өргөтгөл-chat-db-503-schema-validation).

#### 12.13.2 Нууц үгийн дүрмийн нэгдмэл байдал

- **Асуудал:** Zod `password`/`newPassword` нь өмнө `min(8)` байсан бол `validatePasswordStrength` нь **хамгийн багадаа 10 тэмдэгт** + төрөл шаарддаг — API түвшинд зөрүүтэй.
- **Шийдэл:** `auth.routes.js` дээр бүртгэл болон `reset-password`-ийн Zod талбаруудыг **`min(10)`** болгосон; frontend `AuthPage.jsx` дээр register input **`minLength={10}`**.
- **Seed / жишээ орчин:** `backend/prisma/seed.js` болон `backend/.env.example` дэх туршилтын хэрэглэгчдийн анхдагч нууг **`Password123!`** (чанарын шаардлагыг хангахын тулд).

#### 12.13.3 Socket.IO CORS (production)

- **Файл:** `backend/apps/chat-service/src/lib/socketCors.js` (`buildSocketIoCors`).
- **Холболт:** `socket/index.js` дээр өмнөх `cors: { origin: true }`-ийг орлуулж, энэ helper-ээр удирддаг болгосон.
- **Дүрэм:** production-д зөвхөн `CORS_ORIGINS`-д байгаа origin; хоосон жагсаалт = тохиргоо алдаа (буруу ажиллагааг эрт илрүүлнэ).

#### 12.13.4 AI endpoint-ууд ба нэр/логик

- **Файлууд:** `backend/apps/chat-service/src/lib/aiResponse.js`, `backend/apps/chat-service/src/routes/ai.routes.js` (дахин зохион байгуулалт).
- **`POST /ai/llm-query`:** шинэ **канон** зам; хариу нь `{ kind: 'groq_llm_answer', description, query, results }` — энэ нь вектор/embeddings биш, **Groq LLM**-ээр үүссэн хариу гэдгийг тодорхой хэлнэ.
- **`POST /ai/search`:** хуучин замын нэр хадгалагдсан ч **ижил JSON** буцаана (шилжилтийн үеийн клиентүүд).
- **`POST /ai/chat`:** өмнөхийн адил `{ answer }`.
- **`AI_REQUIRE_AUTH`:** chat `config.js` дээр уншигдана. **Анхдагч:** `NODE_ENV=production` үед AI замууд `Bearer` access token шаардана; dev-д ихэвчлэн шаардахгүй. `.env.example` дээр тайлбар нэмэгдсэн.
- Бүх AI замуудыг Fastify `register(..., { prefix: '/ai' })` дотор `preHandler`-оор token шалгах боломжтой болгосон.

#### 12.13.5 Swagger (OpenAPI) агуулга

- `/ai/chat`, `/ai/llm-query`, `/ai/search` дээр `schema`: `tags`, `summary`, `description`, `body`, `response` талбарууд тодорхойлогдсон — `/docs` дээр уншихад “юу хийдэг вэ” илүү ойлгомжтой.
- **Дараа нь** бүх гол auth/chat REST замуудын баримт бичгийг нэмсэн нь [§12.14.6](#1214-buildapp-integration-тест-swagger-өргөтгөл-chat-db-503-schema-validation)-д нарийвчлан бичигдсэн.

#### 12.13.6 Redis (Socket.IO adapter)

- **`redis.js`:** гурван тусдаа `new Redis()`-ийн оронд нэг үндсэн клиент + **`redis.duplicate()`**-аар `redisPub` / `redisSub` — ioredis/Socket.IO зөвлөмжтэй ойртуулсан, subscriber/command холилдох алдааг багасгана.
- **`connectionName`:** commands / pub / sub — ажиглалт хялбар.
- Subscriber горимтой холбоотой **тодорхой “шум” алдааны мессеж**-ийг `sub` клиент дээр логлохгүй орхино (жинхэнэ алдааг `commands`/`pub` дээр хэвээр).

#### 12.13.7 Frontend (`nulmis/front`)

- **`components/search/AISearchPanel.jsx`:** `VITE_AI_SEARCH_URL` доорх суурь + **`/llm-query`**; localStorage `connect-auth`-аас token авч **`Authorization`** нэмнэ; шинэ `{ results, description }` болон хуучин массив хариуг хоёуланг нь дэмжинэ; UI текст “семантик вектор хайлт” биш **LLM асуулга** гэдгийг тодорхойлно.

#### 12.13.8 Root `package.json`

- **`"test"`** script нэмэгдсэн (дээрх `*.test.js` файлуудыг `node --test`-ээр ажиллуулна).
- **`workspaces`** дотор **`front`** нэмэгдсэн нь өмнөх өөр өөрчлөлттэй холбоотой (Vite суулгалт нэг `npm install`-д орно) — энэхүү баримтанд зөвхөн тест/script тал хэсгийг 12.13-д тэмдэглэв.

### 12.14 buildApp, integration тест, Swagger өргөтгөл, Chat DB 503, schema validation

Энэ хэсэг нь **12.13-аас хойш** хийгдсэн дараагийн давхар сайжруулалтыг нарийвчлан тайлбарлана: Fastify аппыг тест болон production-д дахин ашиглах зориулалтаар тусгаарлах, HTTP integration smoke, бүх гол REST замуудын OpenAPI баримт бичиг, chat service дээр PostgreSQL холболтын алдааг auth-тай ижил **503**-аар буцаах, мөн route `schema`-аас үүдэх Fastify validation-ийг **400** болгох.

#### 12.14.1 `app.js` болон `index.js`-ийн хуваарилалт

| Файл | Үүрэг |
|------|--------|
| `backend/apps/auth-service/src/app.js` | `buildAuthApp(opts)` — Fastify instance бүртгэнэ: CORS, helmet, swagger, multipart, rate limit, password-reset **interval** (сонголттой), `/health`, `/ready`, `setErrorHandler`, `registerRoutes`. **Портонд холбогдохгүй.** |
| `backend/apps/auth-service/src/index.js` | `buildAuthApp()` дуудаад `listen`, SIGINT/SIGTERM-д `close`. |
| `backend/apps/chat-service/src/app.js` | `buildChatApp(opts)` — ижил зарчмаар plugin + `/health`, `/ready`, алдаа баригч, `registerChatRoutes`, `await app.ready()`, дараа нь **`attachSocket`** үнэн бол `createSocketServer(app.server)`. Хуурамч тестэнд Socket.IO үүсгэхгүй. |
| `backend/apps/chat-service/src/index.js` | `buildChatApp({ attachSocket: true })` + `listen` + signal. |

**Яагаад ингэсэн бэ:** `app.inject()` нь сонсогчгүйгээр хүсэлт дуурайлгаж шалгах боломжтой; ингэснээр integration тест нь жинхэнэ HTTP сервер өргөдөггүй, хурдан бөгөөд CI-д тохиромжтой. Production ажиллагаа өмнөхтэй адил `index.js`-аар орно.

#### 12.14.2 `buildAuthApp` параметрүүд

| Параметр | Анхдагч | Утга |
|-----------|---------|------|
| `logger` | `true` | Тестэнд ихэвчлэн `false` — шуугиан багасгана. |
| `startSchedulers` | `true` | `false` бол password reset token-ийн `setInterval` **эхлүүлэхгүй** (тестэнд duplicate timer / санамсаргүй DB дуудлагаас зайлсхийх). |

#### 12.14.3 `buildChatApp` параметрүүд

| Параметр | Анхдагч | Утга |
|-----------|---------|------|
| `logger` | `true` | Тестэнд `false`. |
| `attachSocket` | `true` | `false` бол `createSocketServer` дуудагдахгүй — зөвхөн REST + `inject()` шалгалт хангалттай. |

**Анхаар:** Chat апп ачаалахад `lib/redis.js` шууд Redis руу холбогдоно; integration тест нь одоогоор гол төлөв `/health`-ийг шалгана (Redis/Postgres тохируулсан орчинд ажиллуулах нь зөв).

#### 12.14.4 Integration тест (`backend/test/integration/http.integration.test.js`)

- **Техник:** Fastify **`inject({ method, url, headers, payload })`** — сүлжээний порт нээхгүй.
- **Auth:**
  - `GET /health` → 200, `service: 'auth'`.
  - `POST /auth/register` хоосон `{}` body → **400** (`route schema`-д заавал талбарууд дутсан тул Fastify validation).
- **Chat:**
  - `GET /health` → 200, `service: 'chat'`.
- Апп бүрт: `await app.ready()` дууссаны дараа `inject`, эцэст `await app.close()` (Prisma/Redis холболтыг цэвэрлэнэ).

#### 12.14.5 `prismaErrors.js` ба Chat service **503 DATABASE_UNAVAILABLE**

- **Файл:** auth болон chat тус бүрт `backend/apps/*/src/lib/prismaErrors.js` (агуулга ижил) — `isDatabaseUnavailableError(err)`:
  - `PrismaClientInitializationError`
  - `err.code === 'P1001'`
  - мессежид `"Can't reach database server"` эсвэл `"P1001"` орсон тохиолдол
- **Өмнө нь:** зөвхөн **auth** `index.js` (одоо `app.js`)-ийн `setErrorHandler` дээр ийм шалгалт байсан; **chat** дээр Prisma холболт тасарвал ихэвчлэн **500** `INTERNAL_SERVER_ERROR` болж байсан.
- **Одоо:** chat `app.js` дээр ижил нөхцлөөр **503** + `errorBody({ code: 'DATABASE_UNAVAILABLE', message: '...docker compose...postgres' })` — клиент Postgres асаагүй эсэхийг ялгахад тусална.
- **Нэгж тест:** `backend/apps/auth-service/src/lib/prismaErrors.test.js` — `isDatabaseUnavailableError` үнэн/худал жишээнүүд.

#### 12.14.6 Swagger (OpenAPI) — бүх гол REST замууд

- **Auth:** `backend/apps/auth-service/src/lib/authRouteSchemas.js` — нэг объектоор export: `healthGet`, `readyGet`, `registerPost`, `loginPost`, `refreshPost`, `logoutPost`, `meGet`, `permissionsGet`, `forgotPasswordPost`, `resetPasswordPost`, `profileImagePost`, `adminAuditLogsGet`, `adminPasswordResetCleanupPost`. `auth.routes.js` болон `admin.routes.js` дээр `app.get/post(..., { schema: routeSchemas.xxx }, handler)`.
- **Chat:** `backend/apps/chat-service/src/lib/chatRouteSchemas.js` — `channels` (dm, group, жагсаалт, `:channelId`, patch, members нэмэх/хасах, суваг устгах), `messages` (жагсаалт, илгээх, reactions), `users/search`, `friends` (бүх зам), `presence`, `calls/token`, `locations`. Холбогдох `*.routes.js` файлуудад `schema` хавсаргасан.
- **Аюулгүй байдлын схем:** auth болон chat `register(swagger, { openapi: { components: { securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } } } } })` — зөвхөн `enableApiDocs` үед бүртгэгдэнэ; `/docs` дээр Bearer token турших боломжтой.
- **Swagger UI:** `GET /docs` (auth `3001`, chat `3002`) — **development/test**-д анхдагчид асаалттай; **production**-д `ENABLE_API_DOCS=true` байхгүй бол plugin бүртгэгдэхгүй (API гадаргуу нээлттэй үлдэхгүй).
- **Дутуу үлдсэн:** `POST /voicemail` (multipart) зэрэг нарийн замууд одоогоор `schema`-гүй — шаардлагатай бол дараа нь нэмж болно.

#### 12.14.7 Fastify route `schema` validation → **400 VALIDATION_ERROR**

- Route дээр JSON Schema (`body`, `querystring`, `params`) тодорхойлогдсон үед бие мэдүүлэг буруу бол Fastify **`err.validation`** үүсгэнэ — энэ нь Zod-ийн `ZodError` **биш**.
- **Асуудал:** эхний хувилбарт зөвхөн `ZodError` баригдаж байсан тул schema validation **500** руу унан байсан (жишээ нь бүртгэлийн хоосон body).
- **Шийдэл:** auth болон chat `app.js` дотор `setErrorHandler`-ийн **эхэнд** `if (err.validation) return reply.status(400).send(errorBody({ code: 'VALIDATION_ERROR', message: 'Request validation failed', details: err.validation }))` нэмсэн — нэгдмэл **400** + `code`/`requestId`.

#### 12.14.8 `npm test` бүрэлдэхүүн (одоогийн)

Дараах файлууд дараалан ажиллана:

1. `backend/apps/auth-service/src/lib/password.test.js`
2. `backend/apps/auth-service/src/lib/prismaErrors.test.js`
3. `backend/apps/chat-service/src/lib/socketCors.test.js`
4. `backend/apps/chat-service/src/lib/aiResponse.test.js`
5. `backend/test/integration/http.integration.test.js`

#### 12.14.9 Хэсэг 12.8-тай холбоо (chat дараалал)

Өмнө нь `index.js` дотор бичигдсэн байсан **plugin → route → ready → socket → listen** дарааллыг одоо **`app.js` (`buildChatApp`)** хариуцна; `index.js` нь зөвхөн `buildChatApp({ attachSocket: true })` дуудаж серверийг асаана. Ойлголтын хувьд логик өөрчлөгдөөгүй, зөвхөн файл хуваагдсан.

### 12.15 Chat `setErrorHandler` — FORBIDDEN / эрх, `INVALID_TOKEN` → 403/401

Энэ хэсэг нь **бага өөрчлөлт** боловч **клиент болон ажиглалт** (лог, алерт, HTTP статистик)-д ойлгомжтой болгох зорилгоор chat REST дээрх глобал алдаа баригчид нэмсэн тодорхойлолтыг нарийвчлан тайлбарлана.

#### 12.15.1 Асуудлын шалтгаан

Зарим замууд эрхийн шалгалтыг **`throw new Error('FORBIDDEN')`** хэлбэрээр (жишээ нь `requireMembership` preHandler) явуулдаг. Мөн `backend/apps/chat-service/src/lib/jwt.js` нь payload-д `sub` дутвал **`throw new Error('INVALID_TOKEN')`** хийнэ. Эдгээр нь Fastify-ийн **`setErrorHandler`**-т орж ирдэг ч өмнө нь Prisma/DB тусгай шалгалтаас өмнө **“танихгүй”** үлдэж, эцсийн `500 INTERNAL_SERVER_ERROR` + `INTERNAL_SERVER_ERROR` `code`-оор буцдаг байсан.

Үр дагавар:

- **Клиент:** “сервер дотоод алдаа” гэж тайлбарлахад хэцүү — эрх/токен асуудлыг **401/403**-аас ялгахгүй.
- **Ажиглалт:** жинхэнэ 500-той холих — SLO, алертын шуугиан нэмэгдэнэ.

`INSUFFICIENT_PERMISSIONS`-ийг ихэнх endpoint **`reply.status(403).send({ error: '...' })`**-ээр шууд буцаадаг тул HTTP түвшинд зөв; гэхдээ ирээдүйд эсвэл нэгтгэсэн `Error` message-ээр ижил нэртэй алдаа handler руу орвол **ижил 403 + unified `errorBody`** авна.

#### 12.15.2 Хийсэн өөрчлөлт (файл ба дараалал)

**Файл:** `backend/apps/chat-service/src/app.js` — `setErrorHandler` дотор `CORS_NOT_ALLOWED`-ийн дараа, **`isDatabaseUnavailableError(err)`** шалгалтын **өмнө** дараахыг нэмсэн:

| `err.message` (яг тэнцүү) | HTTP | `errorBody.code` | Товч утга |
|---------------------------|------|------------------|-----------|
| `INVALID_TOKEN` | **401** | `INVALID_TOKEN` | JWT decode дараах payload шалгалт (`sub` дутсан г.м.) |
| `FORBIDDEN` | **403** | `FORBIDDEN` | Сувгийн гишүүн биш зэрэг — `channels.routes.js`, `messages.routes.js` дахь `requireMembership` |
| `INSUFFICIENT_PERMISSIONS` | **403** | `INSUFFICIENT_PERMISSIONS` | CASL/эрх хангалтгүй — одоогоор ихэнхдээ route дээр шууд 403; `throw` хийвэл мөн энд баригдана |

Бүгд **`errorBody({ request, code, message })`** загвараар буцна — бусад chat алдаатай ижил `requestId` гэх мэт нэгдмэл гэрээ ([§14.12](#1412-unified-error-contract)).

#### 12.15.3 Юу хамрагдахгүй вэ (хүрээг тодорхойлох)

- **Socket.IO** event-үүдийн ack дээрх `{ error: 'FORBIDDEN' }` / `{ error: 'INSUFFICIENT_PERMISSIONS' }` нь **HTTP биш** — энэхүү `setErrorHandler` зөвхөн REST хүсэлтэд хамаарна (`backend/apps/chat-service/src/socket/index.js`).
- **`S3_NOT_CONFIGURED`**, Groq/API алдаа зэрэг өөр `throw`-ууд өөр статус/логикоор үлдэнэ; шаардлагатай бол дараагийн сайжруулалтаар тусад нь тодорхойлогдоно.

#### 12.15.4 Холбоотой кодын байршил (шалгахад хялбар)

- `throw new Error('FORBIDDEN')`: `messages.routes.js`, `channels.routes.js` (`requireMembership`).
- `throw new Error('INVALID_TOKEN')`: `lib/jwt.js`.
- `throw new Error('UNAUTHORIZED')`: `lib/auth.js` — өмнө нь баригддаг **401** логиктой (`setErrorHandler`-ийн `UNAUTHORIZED` мөрийг хадгалсан).

---

## 13. Шинээр нэмэгдсэн/эсвэл өөрчлөгдсөн файлууд

| Файл | Төрөл |
|------|--------|
| `apps/chat-service/src/lib/socketRooms.js` | Шинэ |
| `apps/chat-service/src/lib/messageCache.js` | Шинэ → versioned cache руу шинэчлэгдсэн |
| `apps/chat-service/src/lib/idempotency.js` | Шинэ |
| `apps/chat-service/src/routes/users.routes.js` | Шинэ |
| `apps/chat-service/src/routes/friends.routes.js` | Шинэ |
| `apps/chat-service/src/routes/locations.routes.js` | Шинэ |
| `apps/chat-service/src/routes/channels.routes.js` | Өргөтгөсөн |
| `apps/chat-service/src/routes/messages.routes.js` | Өргөтгөсөн |
| `apps/chat-service/src/routes/index.js` | Өргөтгөсөн |
| `apps/chat-service/src/socket/index.js` | Зассан |
| `apps/chat-service/src/index.js` | Зассан |
| `apps/auth-service/src/config.js` | Зассан |
| `apps/auth-service/src/index.js` | Зассан |
| `apps/auth-service/src/routes/admin.routes.js` | Шинэ |
| `apps/auth-service/src/lib/audit.js` | Шинэ |
| `apps/auth-service/src/lib/errors.js` | Шинэ |
| `apps/chat-service/src/lib/audit.js` | Шинэ |
| `apps/chat-service/src/lib/errors.js` | Шинэ |
| `apps/auth-service/package.json` | `ioredis`, `@fastify/swagger`, `@fastify/swagger-ui` |
| `apps/chat-service/package.json` | `@fastify/swagger`, `@fastify/swagger-ui` |
| `prisma/schema.prisma` | `AuditLog` model нэмсэн |
| `prisma/migrations/*add_audit_log_and_security*/migration.sql` | Шинэ migration |
| `nulmis/front/.env.example` | `VITE_AUTH_URL`, `VITE_CHAT_URL` тохиргоо |
| `nulmis/front/src/stores/chatStore.js` | cursor state + loadMore |
| `nulmis/front/src/App.jsx` | username DM + socket/rejoin + loadMore UI |
| `nulmis/front/src/components/chat/MessageThread.jsx` | chat message UI |
| `README.md` | Шинэчилсэн |
| `docs/D2-DELGERENGVI-TAILBAR.md` | Энэ баримт (бүтэн төслийн тайлбар) |
| `docs/NEGTGEGDSEN-SAJRUULALT-BA-DUTUU.md` | Security / backend / front сайжруулалт ба дутуу жагсаалт (нэгтгэсэн) |
| `backend/apps/chat-service/src/lib/socketCors.js` | **12.13** Шинэ — Socket.IO CORS helper |
| `backend/apps/chat-service/src/lib/aiResponse.js` | **12.13** Шинэ — LLM хариуны бүтэц |
| `backend/apps/chat-service/src/lib/socketCors.test.js` | **12.13** Шинэ — тест |
| `backend/apps/chat-service/src/lib/aiResponse.test.js` | **12.13** Шинэ — тест |
| `backend/apps/auth-service/src/lib/password.test.js` | **12.13** Шинэ — тест |
| `backend/apps/chat-service/src/lib/redis.js` | **12.13** duplicate() + connectionName + sub шум дарах |
| `backend/apps/chat-service/src/routes/ai.routes.js` | **12.13** prefix `/ai`, auth hook, llm-query, Swagger schema |
| `backend/apps/chat-service/src/config.js` | **12.13** `AI_REQUIRE_AUTH` / `aiRequireAuth` |
| `backend/apps/chat-service/src/socket/index.js` | **12.13** `buildSocketIoCors` |
| `backend/apps/auth-service/src/routes/auth.routes.js` | **12.13** password `min(10)` |
| `backend/prisma/seed.js` | **12.13** туршилтын нууц `Password123!` |
| `backend/.env.example` | **12.13** `AI_REQUIRE_AUTH`, CORS тайлбар, нууц жишээ |
| `nulmis/package.json` | **12.13** `test` script; `workspaces` + `front` (өмнөх) |
| `nulmis/front/src/pages/AuthPage.jsx` | **12.13** `minLength={10}` |
| `nulmis/front/src/components/search/AISearchPanel.jsx` | **12.13** llm-query + Bearer + шинэ хариу |
| `backend/apps/auth-service/src/app.js` | **12.14** `buildAuthApp`, health/ready schema, error handler (validation + DB) |
| `backend/apps/auth-service/src/index.js` | **12.14** зөвхөн listen + signal (логик `app.js` руу шилжсэн) |
| `backend/apps/auth-service/src/lib/authRouteSchemas.js` | **12.14** OpenAPI route schemas (auth + admin) |
| `backend/apps/auth-service/src/lib/prismaErrors.js` | **12.14** `isDatabaseUnavailableError` (auth-д ашиглагдсан хэвээр) |
| `backend/apps/auth-service/src/lib/prismaErrors.test.js` | **12.14** нэгж тест |
| `backend/apps/chat-service/src/app.js` | **12.14** `buildChatApp`, DB 503, validation 400, Swagger components; **12.15** `FORBIDDEN` / `INSUFFICIENT_PERMISSIONS` → **403**, `INVALID_TOKEN` → **401** (`setErrorHandler`) |
| `backend/apps/chat-service/src/index.js` | **12.14** listen + signal |
| `backend/apps/chat-service/src/lib/chatRouteSchemas.js` | **12.14** OpenAPI route schemas (гол chat REST) |
| `backend/apps/chat-service/src/lib/prismaErrors.js` | **12.14** chat `DATABASE_UNAVAILABLE` 503 |
| `backend/apps/auth-service/src/routes/auth.routes.js` | **12.14** бүх замд `schema` хавсаргасан |
| `backend/apps/auth-service/src/routes/admin.routes.js` | **12.14** admin замууд `schema` |
| `backend/apps/chat-service/src/routes/channels.routes.js` | **12.14** бүх замд `schema` |
| `backend/apps/chat-service/src/routes/messages.routes.js` | **12.14** `schema` |
| `backend/apps/chat-service/src/routes/users.routes.js` | **12.14** `schema` |
| `backend/apps/chat-service/src/routes/friends.routes.js` | **12.14** `schema` |
| `backend/apps/chat-service/src/routes/presence.routes.js` | **12.14** `schema` |
| `backend/apps/chat-service/src/routes/calls.routes.js` | **12.14** `schema` |
| `backend/apps/chat-service/src/routes/locations.routes.js` | **12.14** `schema` |
| `backend/test/integration/http.integration.test.js` | **12.14** `inject()` integration smoke |

---

## Дараагийн том ажлууд (энэ репо хүрээнээс гадуур)

Workspace/tenant, төлбөр, и-мэйл баталгаа, нууц сэргээх, cursor pagination-ийг бүх list endpoint-д жигд нэвтрүүлэх, профайл зураг/presigned URL зэрэг үлдсэн SaaS ажлууд — `README` төгсгөлийн “SaaS” хэсэгтэй нийцнэ.

---

*Энэ файлыг “эхнээс нь бүх зүйлийн тайлбар” гэх хүсэлтэд нийцүүлж бүрэн шинэчилсэн.*

---

## 14. Backend deep-dive (юу хийдэг + яагаад)

Энэ хэсэг нь “backend дотор байгаа **бүх** гол шийдэл юуг хийдэг, **яагаад иймээр хийсэн**” гэдгийг нэг дор тайлбарлана.

### 14.1 Яагаад auth/chat-г салгасан бэ?

- **Юу хийдэг:** Auth service нь identity/token lifecycle (register/login/refresh/logout), Chat service нь domain logic (channel/message/realtime)-ийг хариуцна.  
- **Яагаад:** Нэг том серверт бүгдийг хийхээс илүү fault domain тусгаарлагдана; auth дээр load spike гарахад chat realtime-д шууд нөлөө багасна; deployment strategy тусдаа хийхэд хялбар.

### 14.2 JWT + Refresh token rotation

- **Юу хийдэг:** Access token богино настай; refresh token DB дээр hash-р хадгалагдаж, refresh бүр дээр rotate хийнэ.  
- **Яагаад:** Access token алдагдлаа гэхэд богино хугацаанд хүчингүй болно; refresh rotation нь урт настай credential reuse халдлагыг илүү эрт илрүүлнэ.

### 14.3 Refresh reuse detection

- **Юу хийдэг:** Revoked refresh token-оор дахин refresh орвол `REFRESH_TOKEN_REUSE_DETECTED` өгч тухайн user-ийн бүх active refresh-г revoke хийдэг.  
- **Яагаад:** Нэг refresh token алдагдсан магадлалтай үед бүх сессийг хүчээр дахин нэвтрүүлэх нь account takeover эрсдэлийг багасгана.

### 14.4 CASL permission model

- **Юу хийдэг:** `Role -> Permission -> Ability` урсгалаар endpoint/socket action бүр дээр authorization шалгана (`own` scope-г `userId/fromUserId` нөхцөлөөр).  
- **Яагаад:** Hardcoded `if role == ...` загвараас илүү уян хатан; permission нэмэхэд код эвдэхгүйгээр seed/config түвшинд өргөтгөх боломжтой.

### 14.5 Channels/DM deterministic design

- **Юу хийдэг:** DM сувгийг `dmKey = sort(userA,userB).join(':')`-оор unique болгодог; group-д member list тусдаа table (`ChannelMember`).  
- **Яагаад:** Ижил 2 user-д олон DM суваг үүсэхгүй; membership query/permission check хурдан, Prisma дээр энгийн unique constraint-оор race condition дарна.

### 14.6 Idempotency (Redis-backed)

- **Юу хийдэг:** Write request дээр `X-Idempotency-Key` ирвэл ижил key-тэй request-ийг replay эсвэл in-progress 409 хэлбэрээр буцаана.  
- **Яагаад:** Client timeout, retry, double-click үед duplicate channel/message үүсэхээс хамгаална.

### 14.7 Cursor pagination

- **Юу хийдэг:** `limit + cursor` схемээр `GET /channels`, `GET /messages` хуудсалж `nextCursor` буцаана.  
- **Яагаад:** `offset` pagination-аас илүү тогтвортой (insert/delete үед хуудас алгасалт багатай), их өгөгдөлтэй үед query cost буурна.

### 14.8 Redis usage (presence/typing/cache/rate-limit)

- **Юу хийдэг:** Presence (`online:user:*`), typing TTL, message cache (versioned key), Socket.IO pub/sub adapter, rate-limit counter хадгална.  
- **Яагаад:** Realtime state-г Postgres дээр барих нь хэт үнэтэй; TTL-based ephemeral state-д Redis илүү тохиромжтой.

### 14.9 Versioned message cache

- **Юу хийдэг:** Cache key дотор version ашиглаж, invalidate үед key scan/delete хийхийн оронд version increment хийнэ.  
- **Яагаад:** `KEYS/SCAN + delete` ажиллагааны latency/өртгийг бууруулж, cache invalidation-г O(1)-д ойртуулах зорилготой.

### 14.10 Socket architecture

- **Юу хийдэг:** Handshake дээр JWT verify, channel room join/leave, sendMessage/typing event-үүд; multi-instance үед Redis adapter-аар өрөөнүүд синк хийнэ.  
- **Яагаад:** REST + Socket-ыг хослуулснаар consistency хадгалагдаж, realtime UX сайжирна; Redis adapterгүй бол horizontal scale үед room event алдагдана.

### 14.11 OpenAPI + readiness + graceful shutdown

- **Юу хийдэг:** `/docs` (Swagger UI) нь зөвхөн `enableApiDocs` үед — API discoverability; `/ready`-аар DB/Redis dependency бэлэн эсэх; SIGTERM/SIGINT дээр connection-уудыг цэвэр хаана.  
- **Яагаад:** Production orchestration (k8s/compose healthcheck), ops visibility, zero-downtime deployment-т шаардлагатай суурь; prod-д `/docs`-ийг анхдагчид унтрааснаар гадаргуу хамгаална.

### 14.12 Unified error contract

- **Юу хийдэг:** Алдаа бүр нэг хэлбэрээр (`code`, `message`, `details`, `requestId`) буцна.  
- **Яагаад:** Frontend алдаа боловсруулах код тогтвортой болно; request tracing, support/debugging хурдан болно.
- **Chat REST нэмэлт (12.15):** Бизнес/эрхийн шалтгаанаар шидэгдсэн `Error.message` тодорхой утгууд (`FORBIDDEN`, `INSUFFICIENT_PERMISSIONS`, `INVALID_TOKEN`) нь **зөв HTTP статус** (403 эсвэл 401)-тай ижил `errorBody`-оор буцна — ингэснээр “жинхэнэ 500”-аас ялгагдана. Дэлгэрэнгүй: [§12.15](#1215-chat-seterrorhandler--forbidden--эрх-invalid_token--403401).
- **Route-ийн алдаа:** Auth болон Chat-ийн **бүх** REST route handler-ууд шууд `{ error: 'CODE' }` биш, **`errorBody({ request, code, message, details })`** (`code`, `message`, `details`, `requestId`) ашиглана — глобал `setErrorHandler`-тай ижил гэрээ. Socket.IO ack хэсэгт `{ error }` хэлбэр хадгалагдана.

### 14.13 AuditLog

- **Юу хийдэг:** Auth болон chat critical action-уудын хэн/юу/хэзээ-г `AuditLog` хүснэгтэд хадгална; admin endpoint-аар уншина.  
- **Яагаад:** Security investigation, compliance, incident root-cause analysis-д хамгийн бага суурь мөр бүртгэл шаардлагатай.

---

## 15. Эхнээс нь бүрэн шалгах заавар

Энэ хэсэг нь шинэ орчин дээр `git clone` хийсэн юм шиг **0-оос** бүрэн шалгах дараалал.

### 15.1 Урьдчилсан шаардлага

- Node.js (LTS)
- Docker Desktop (эсвэл локал PostgreSQL + Redis)
- Workspace root дээр `.env` бэлэн байх

### 15.2 Infrastructure асаах (Postgres + Redis)

1. Root дээр:
   - `docker compose up -d`
2. Postgres extension:
   - `docker exec -it tears-postgres psql -U tears -d tears -c "CREATE EXTENSION IF NOT EXISTS pgcrypto;"`
3. Health quick check:
   - `docker ps`

### 15.3 Env шалгах (`.env`)

Хамгийн багадаа:

- `DATABASE_URL=postgresql://tears:tears@localhost:5432/tears?schema=public`
- `REDIS_URL=redis://localhost:6380`
- `JWT_ACCESS_SECRET` (>=16)
- `JWT_REFRESH_SECRET` (>=16)
- `AUTH_PORT=3001`
- `CHAT_PORT=3002`
- (optional admin) `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_USERNAME`

### 15.4 Dependency + Prisma

1. `npm install`
2. `npm run prisma:generate`
3. `npx prisma migrate dev`
4. `npm run prisma:seed`

Хүлээгдэж буй үр дүн:
- migration success
- seed алдаагүй дуусна
- demo user-ууд бэлэн болно (`tester1@test.local`, `tester2@test.local`)

### 15.5 Service-үүд асаах

1. Root дээр:
   - `npm run dev`
2. Тусдаа terminal дээр health:
   - `curl http://localhost:3001/health`
   - `curl http://localhost:3002/health`
3. readiness:
   - `curl http://localhost:3001/ready`
   - `curl http://localhost:3002/ready`

Хүлээгдэж буй үр дүн: бүгд дээр `{ "ok": true, ... }` эсвэл auth/chat health JSON.

### 15.6 Auth урсгал шалгах (REST)

1. Register:
   - `POST /auth/register`
2. Login:
   - `POST /auth/login`
   - `accessToken`, `refreshToken` хадгал
3. Me:
   - `GET /auth/me` (`Authorization: Bearer <accessToken>`)
4. Refresh:
   - `POST /auth/refresh` (`refreshToken`)
5. Logout:
   - `POST /auth/logout`

Хүлээгдэж буй үр дүн:
- login амжилттай token өгнө
- refresh шинэ token pair өгнө
- logout 204

### 15.7 Refresh reuse detection шалгах

1. Login хийгээд `refreshToken_A` ав.
2. `refreshToken_A`-аар нэг удаа `/auth/refresh` дуудаж `refreshToken_B` ав.
3. Дахин **хуучин** `refreshToken_A`-аар `/auth/refresh` дууд.

Хүлээгдэж буй үр дүн:
- `401`
- `REFRESH_TOKEN_REUSE_DETECTED` (эсвэл unified error contract-ийн `code`)

### 15.8 Chat REST шалгах

Auth service-ээс авсан `accessToken` ашиглана.

1. User search:
   - `GET /users/search?q=tester`
2. DM create:
   - `POST /channels/dm` (`withUsername` эсвэл `withUserId`)
3. Group create:
   - `POST /channels/group` (`name`, `memberUsernames`)
4. Channel list:
   - `GET /channels?limit=20`
5. Messages:
   - `POST /channels/:channelId/messages`
   - `GET /channels/:channelId/messages?limit=20`

Хүлээгдэж буй үр дүн:
- Channel/message create амжилттай
- List endpoint-ууд `nextCursor` буцаана (илүү өгөгдөл байвал)

### 15.9 Idempotency шалгах

1. Нэг write endpoint сонго (`POST /channels/:id/messages` гэх мэт).
2. Ижил payload + ижил `X-Idempotency-Key`-тэй 2 удаа дуудах.

Хүлээгдэж буй үр дүн:
- Duplicate шинэ entity үүсэхгүй
- replay/in-progress хамгаалалт ажиллана

### 15.10 Socket realtime шалгах

2 browser tab (эсвэл 2 client)-аар шалгана:

1. Хоёр user login хий.
2. Нэг channel-д join хийнэ.
3. Tab A дээр message явуулахад Tab B дээр `messageCreated` realtime ирнэ.
4. Typing indicator ажиллаж буйг шалга.
5. `/presence/:userId` дээр online төлөв солигдож буйг шалга.

### 15.10.1 Backend security бүрэн шалгах checklist

Энэ хэсэг нь auth/chat backend дээр production-д гаргахаас өмнө заавал шалгах security багц.

1. **Password policy (register)**
   - `POST /auth/register` дээр сул password-оор оролдоно (жишээ: `short1!` — 10-аас бага эсвэл том үсэг/тоо/тэмдэгт дутуу).
   - Хүлээгдэж буй үр дүн:
     - `400 WEAK_PASSWORD`
     - `details` дотор шаардлага зөрчсөн шалтгаанууд ирнэ.
2. **Password policy (reset-password)**
   - `POST /auth/reset-password` дээр сул `newPassword` өгч шалгана.
   - Хүлээгдэж буй үр дүн: `400 WEAK_PASSWORD`.
3. **Forgot password (non-enumeration)**
   - Байгаа email болон байхгүй email дээр `POST /auth/forgot-password` тус бүр дуудах.
   - Хүлээгдэж буй үр дүн:
     - Аль алинд нь үндсэндээ `ok: true` хэв маягтай хариу.
     - User байгаа/байхгүйг гаднаас ялгах боломжгүй.
4. **Forgot password (dev SMTP fallback)**
   - SMTP config хоосон dev орчинд `POST /auth/forgot-password` дуудах.
   - Хүлээгдэж буй үр дүн:
     - `emailSent: false`
     - `resetToken` болон `resetUrl` буцна.
5. **Forgot password (SMTP enabled)**
   - `.env` дээр SMTP тохиргоо бөглөөд дахин `POST /auth/forgot-password`.
   - Хүлээгдэж буй үр дүн:
     - `emailSent: true`
     - мэйл рүү reset холбоос очно.
6. **Reset token lifecycle**
   - Нэг token-оор reset амжилттай хийсний дараа ижил token-оор дахин reset хийх.
   - Хүлээгдэж буй үр дүн: `400 RESET_TOKEN_ALREADY_USED`.
   - Хугацаа дууссан token-оор шалгахад: `400 RESET_TOKEN_EXPIRED`.
7. **Refresh token revoke after password reset**
   - Password reset хийсний дараа хуучин refresh token-оор `/auth/refresh` дуудах.
   - Хүлээгдэж буй үр дүн: `401 INVALID_REFRESH_TOKEN` эсвэл reuse related алдаа.
8. **Login lockout (IP + email)**
   - Ижил `email` + ижил IP-ээр олон удаа буруу login оролдох.
   - `LOGIN_LOCKOUT_MAX_ATTEMPTS`-оос их бол:
     - `429 LOGIN_TEMPORARILY_LOCKED`
     - `Retry-After` header
     - `retryAfterSec` талбар ирнэ.
9. **Login lock clear on success**
   - Lockout хугацаа дууссаны дараа зөв password-оор login хийж шалгана.
   - Хүлээгдэж буй үр дүн:
     - login амжилттай
     - дараагийн буруу оролдлогууд шинэ window-оос тоологдоно.
10. **Forgot/Reset route-level rate limit**
    - `/auth/forgot-password`-г богино хугацаанд 5+ удаа дуудаж шалгана.
    - `/auth/reset-password`-г богино хугацаанд 10+ удаа дуудаж шалгана.
    - Хүлээгдэж буй үр дүн: limit давсан үед `429`.
11. **Admin cleanup endpoint**
    - Admin token-оор `POST /admin/password-reset-tokens/cleanup` дуудах.
    - Хүлээгдэж буй үр дүн:
      - `{ ok: true, deletedCount: <number> }`
      - admin биш хэрэглэгч дээр `403/401`.
12. **Auto cleanup scheduler**
    - `PASSWORD_RESET_CLEANUP_INTERVAL_SECONDS`-г бага утгаар тохируулж auth service restart хий.
    - Хүлээгдэж буй үр дүн:
      - хугацаа дууссан/used token-ууд interval тутам цэвэрлэгдэнэ
      - лог дээр cleanup event харагдана (`deletedCount > 0` үед).
13. **CORS хамгаалалт**
    - Зөв origin-оос хүсэлт хийж OK эсэх.
    - Зөвшөөрөгдөөгүй origin-оос хийж `403 CORS_NOT_ALLOWED` эсэх.
14. **JWT error contract**
    - invalid/expired access token-оор `/auth/me` дуудах.
    - Хүлээгдэж буй үр дүн: `401` ба нэгэн жигд error body (`code`, `message`, `requestId`).
15. **Audit log completeness**
    - login, refresh, logout, forgot/reset зэрэг үйлдлийн дараа `/admin/audit-logs` дээр мөрүүд үүссэн эсэх.
    - Хүлээгдэж буй үр дүн: action-ууд дараах маягаар бүртгэгдсэн байна
      - `auth.login`
      - `auth.refresh`
      - `auth.logout`
      - `auth.forgot_password`
      - `auth.reset_password`

### 15.11 Frontend шалгах (`nulmis/front`)

1. `nulmis/front/.env`-ээ `.env.example`-ээс үүсгэ.
2. `npm run dev:front` (эсвэл `npm run dev:all`)
3. UI дээр:
   - demo login
   - DM username search
   - group create
   - load more channels/messages
   - socket auto reconnect/rejoin

### 15.12 Audit log шалгах

1. Login / message send / channel create зэрэг хэдэн үйлдэл хий.
2. Admin user-аар login хий.
3. `GET /admin/audit-logs?limit=20`

Хүлээгдэж буй үр дүн:
- `logs` массив буцна
- `nextCursor` талбар pagination-д бэлэн байна

### 15.13 OpenAPI docs шалгах

- Auth docs: `http://localhost:3001/docs`
- Chat docs: `http://localhost:3002/docs`

Хүлээгдэж буй үр дүн:
- `NODE_ENV` нь **development** (эсвэл `ENABLE_API_DOCS=true`) бол Swagger UI нээгдэнэ, endpoint-ууд харагдана.
- **Production** (`NODE_ENV=production`) бөгөөд `ENABLE_API_DOCS` тохируулаагүй бол `/docs` **404** (эсвэл Fastify-ийн “not found”) — зориулалттай.

### 15.14 Production smoke checklist (бага багц)

- `NODE_ENV=production`
- `/docs` нээгдэхгүй (эсвэл зөвхөн дотоод сүлжээнд `ENABLE_API_DOCS=true` гэж тусад нь идэвхжүүлсэн)
- `CORS_ORIGINS` зөв whitelist-тай
- `/ready` хоёр сервис дээр OK
- invalid JWT дээр 401 (500 биш)
- graceful shutdown (SIGTERM)-д service clean close
- rate limit Redis тасарсан үед сервис унтрахгүй (`skipOnError: true`)
