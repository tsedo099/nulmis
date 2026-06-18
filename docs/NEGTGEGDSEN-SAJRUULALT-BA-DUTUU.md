# Нэгтгэсэн сайжруулалт ба дутуу ажлын жагсаалт

Энэ файл нь **аюулгүй байдал**, **backend**, **frontend** (API холбоо, **UX**, **UI**), **DB**, **ops** чиглэлээр хийгдсэн сайжруулалт, **дутуу / нэмэх / сайжруулах** зүйлсийг нэг дор жагсаана. Мөн **production түвшинд юу шаардлагатай**, **юу нь заавал биш** (MVP-д хойшлуулж болох) гэдгийг [§6](#6-production-түвшин-шаардлага-ба-заавал-биш)-д тусгав. Архитектур, endpoint-уудын дэлгэрэнгүй тайлбар нь [D2-DELGERENGVI-TAILBAR.md](./D2-DELGERENGVI-TAILBAR.md)-д байна.

## Унших арга (түлхүүр)

- **Хийгдсэн**: кодоор бүрэн ажиллаж байгаа (dev дээр туршсан гэж үзнэ).
- **Хэсэгчлэн**: UI/endpoint-ийн нэг хэсэг нь холбогдсон, гэхдээ UX бүрэн биш (жишээ нь pagination, real-time sync).
- **Дутуу**: backend байгаа ч front/UI холбоогүй эсвэл огт байхгүй.
- **Сайжруулах боломжтой**: ажиллаж байгаа ч prod/UX чанарын сайжруулалт шаардлагатай.

---

## Агуулга

| # | Хэсэг |
|---|--------|
| 1 | [Аюулгүй байдал (security)](#1-аюулгүй-байдал-security) |
| 2 | [Backend](#2-backend) |
| 3 | [Frontend (API, UX, UI)](#3-frontend) |
| 4 | [Өгөгдлийн сан (DB)](#4-өгөгдлийн-сан-db) |
| 5 | [Төслийн гадуурх (ops / prod)](#5-төслийн-гадуурх-ops--prod) |
| 6 | [Production түвшин: шаардлага ба «заавал биш»](#6-production-түвшин-шаардлага-ба-заавал-биш) |
| 7 | [Холбоотой баримт](#7-холбоотой-баримт) |

---

## 1. Аюулгүй байдал (security)

### 1.1 Хийгдсэн / одоогийн суурь

| Зүйл | Тайлбар |
|------|---------|
| Helmet | Auth болон Chat Fastify апп дээр `global: true`. |
| CORS | Production-д `CORS_ORIGINS` жагсаалт; dev-д хоосон бол зөвшөөрөгдөх origin-ууд. |
| Rate limit | Global лимит. Auth дээр `POST /auth/forgot-password` (5/15m) + `POST /auth/reset-password` (10/15m) нь `config.rateLimit`-тай илүү чанга; `POST /auth/login` дээр brute-force хамгаалалт `loginLockout`-оор (email+IP) хийгдэнэ. |
| Auth rate limit (Redis resilient) | `auth-service/src/app.js` дээр Redis rate-limit store-г эхлэхээс өмнө `ping`-ээр шалгана; амжилтгүй бол in-memory fallback ашиглана. Мөн `@fastify/rate-limit`-ийн resilient store wrapper-оор Redis runtime error үед ч in-memory рүү шилжинэ. |
| JWT + refresh | Rotation, reuse detection; access богино настай. |
| Лог redact | `authorization`, `cookie` зэрэг талбарууд Fastify logger-д redact. |
| Prisma | SQL injection-ийн эрсдэл бага (parameterized). |
| CASL + AuditLog | Эрхийн загвар, чухал үйлдлийн мөр. |
| Admin | JWT + `ADMIN_EMAIL` тааруулалт (env); audit log дэлгэрэнгүй, subscription удирдлага зэрэг admin замууд `admin.routes.js`-д нэмэгдсэн. |
| Subscription / Stripe | Prisma `Subscription` + auth-service `billing` (checkout session, webhook); идэвхтэй бол `subadmin` role автоматаар оноогдоно (`lib/subscriptions.js`). |
| Socket.IO CORS | Production-д `buildSocketIoCors` — жагсаалттай origin. |
| Chat алдаа | `setErrorHandler`: `FORBIDDEN` / `INSUFFICIENT_PERMISSIONS` → **403**, `INVALID_TOKEN` → **401** ([D2 §12.15](./D2-DELGERENGVI-TAILBAR.md#1215-chat-seterrorhandler--forbidden--эрх-invalid_token--403401)). |
| AI endpoint | `AI_REQUIRE_AUTH` — `POST /ai/*` дээр chat-тай ижил: access cookie эсвэл Bearer (ихэвчлэн production идэвхтэй). |
| Multipart | Профайл зураг / voicemail хэмжээний хязгаар (`app.js`). |
| Swagger `/docs` (prod) | `NODE_ENV=production` үед `@fastify/swagger` + UI **анхдагчид бүртгэгдэхгүй**; дотоод орчинд `ENABLE_API_DOCS=true` ([D2 §3](./D2-DELGERENGVI-TAILBAR.md#3-root-npm-scripts-ба-env)). |
| HttpOnly cookie | `access_token` / `refresh_token` (auth login, refresh rotation); front `credentials: 'include'` + Zustand зөвхөн `user` (`connect-user`). Chat/socket cookie эсвэл `Authorization` fallback. |
| CSRF (double-submit) | Auth: `GET /auth/csrf` — `csrf_token` cookie; Chat: `GET /csrf` — **`csrf_token_chat`** (auth-тай нэр давхцахгүй). Mutating-д `X-CSRF-Token`. Login/refresh шинэ token өгнө; `/auth/refresh` болон `/auth/logout` нь SameSite+refresh cookie-ээр хамгаалагдсан тул auth CSRF hook-оос зарим тохиолдолд алгасагдана. `CSRF_ENABLED=false`-аар унтраана. SPA: `front/src/lib/csrfClient.js`. |
| SameSite | `COOKIE_SAME_SITE` (`lax` / `strict` / `none`) — өөр subdomain-д SPA+API бол ихэвчлэн `none` + HTTPS; CSRF cookie ижил тохиргоо ашиглана. |

### 1.2 Сайжруулах ёстой / эрсдэл үлдсэн

| Зэрэг | Зүйл | Тайлбар |
|-------|------|---------|
| Дунд | Admin эрх | Зөвхөн email тааруулалт; **MFA**, **тусдаа admin role** (DB), IP allowlist нэмэх. |
| Дунд | `trustProxy: true` | Reverse proxy буруу тохируулгатай бол **X-Forwarded-For** буруу — rate limit / лог. Proxy hop-ыг тодорхой зааж тохируулах. |
| Дунд | Socket vs REST | **REST**: `errorBody` + `code` ([§2.1](#21-хийгдсэн-сайжруулалт-товч)). **Socket.IO** ack одоо ихэвчлэн `{ error: 'CODE' }`; зарим замд `{ error, details }` (`sendMessage` алдаа үед `details` дотор серверийн мессеж орж болно). Бүх ack + `callInvite` зэргийг REST-тэй **нэг contract** болгож, дотоод/stack мэдээлэл клиент рүү урсгахгүй болгох. |
| Бага | Upload | Voicemail: MIME шалгалт, virus scan, S3 bucket policy / encryption — deployment checklist. |
| Тогтмол | Гадуурх | `npm audit`, SAST, нууц scan, TLS, WAF, backup. |

### 1.3 Security — “Хийгдсэн/Дутуу/Дараагийн алхам” (1 мөрөөр)

| Сэдэв | Статус | Дараагийн алхам |
|------|--------|-----------------|
| Admin хамгаалалт | Сайжруулах боломжтой | MFA + DB-д admin role/permission + IP allowlist (production). |
| Proxy/IP (`trustProxy`) | Дутуу | Reverse proxy hop-ыг тодорхой зааж, X-Forwarded-For зөв ажиллаж байгааг тестлэх. |
| Socket vs REST алдаа contract | Дутуу | Socket ack-ийг `errorBody`-той адил `{ code, requestId, message? }` contract болгож нэгтгэх; internal details-ийг клиент рүү бүү гаргах. |
| Upload hardening | Сайжруулах боломжтой | Voicemail/file дээр MIME/scan/storage policy-г deployment checklist-д тусгах. |
| Ops security | Сайжруулах боломжтой | `npm audit`, secret scan, TLS/WAF/backup-г CI/CD runbook-оор тогтмол болгох. |

---

## 2. Backend

### 2.1 Хийгдсэн сайжруулалт (товч)

| Чиглэл | Агуулга |
|--------|---------|
| Бүтэц | `buildAuthApp` / `buildChatApp` (`app.js`), integration тест `inject()`. |
| Алдаа | Schema validation → **400**; Prisma DB тасарвал chat **503 DATABASE_UNAVAILABLE**; эрхийн `Error.message` → зөв HTTP ([§12.14–12.15](./D2-DELGERENGVI-TAILBAR.md#1214-buildapp-integration-тест-swagger-өргөтгөл-chat-db-503-schema-validation)). |
| Нэгдмэл алдаа (REST) | Auth + Chat **бүх** route handler-ийн алдааны хариу `errorBody` (`code`, `message`, `details`, `requestId`). `UNKNOWN_USERNAMES`-ийн `missingUsernames` нь `details` дотор. `LOGIN_TEMPORARILY_LOCKED`-ийн `retryAfterSec` нь `details.retryAfterSec`. |
| Swagger prod | `config.enableApiDocs` — `ENABLE_API_DOCS` env + `NODE_ENV`; production-д UI унтраалттай. |
| Cookie auth | Auth: `@fastify/cookie`, `lib/authCookies.js` (`setAuthCookies` / `clearAuthCookies`); Chat: ижил `access_token` уншина; Socket handshake cookie parse. |
| CSRF | `lib/csrf.js` (auth + chat), `config.csrfEnabled`, `build*App({ csrfProtection })`, `GET /auth/csrf` / `GET /csrf`. |
| Баримт бичиг | OpenAPI schema гол REST замууд дээр; Bearer Swagger-д. |
| Redis | Chat: `duplicate()` pub/sub, subscriber шум багасгах. |
| AI | `/ai` prefix: **canonical SPA** `POST /ai/search` (ижил handler: `/ai/llm-query`). `AI_REQUIRE_AUTH` — chat-тай ижил token (cookie эсвэл Bearer). Front: `front/src/lib/aiSearchApi.js`. |
| Billing | Auth-service: Stripe checkout + webhook; `Subscription` мөр шинэчлэгдэнэ; `subadmin` role sync. |
| Admin API (өргөтгөл) | Жишээ: `GET /admin/audit-logs/:id`, `GET /admin/subscriptions/users`, `POST /admin/subscriptions/set` (`admin.routes.js`). |
| Socket (дуудлага) | `callInvite` зэрэг event-ууд — WebRTC/дуудлагын дохио (агуулгыг `socket/index.js`-ээс шалгах). |
| Нууц үг | Zod + UI `minLength` зэрэгцүүлэлт (жишээ нь ≥10 тэмдэгт). |
| `dist/` | Хуучин `auth-service/dist` устгасан; репо корень `.gitignore`-д `backend/apps/*/dist/` — зөвхөн `src`-аас ажиллуулах (`npm run dev` / `start`). |

### 2.2 Сайжруулах ёстой / дутуу

| Зүйл | Тайлбар |
|------|---------|
| Voicemail / multipart | `schema` Swagger-д нэмэх (D2-д тэмдэглэгдсэн дутуу). |
| Tenant / workspace | Олон байгууллагын тусгаарлалт одоогоор төслийн “дараагийн том ажил”. |
| Stripe prod | Webhook signing secret, publishable key (front env), price ID (`auth-service` `config`), ил цацагдахгүй нууцуудыг орчинд зөв удирдах. |

### 2.5 Backend — “Хийгдсэн/Дутуу/Дараагийн алхам” (1 мөрөөр)

| Сэдэв | Статус | Дараагийн алхам |
|------|--------|-----------------|
| REST error contract (`errorBody`) | Хийгдсэн | Socket талтай contract-ийг нэгтгэх (доорх мөр). |
| Socket ack/алдаа | Дутуу | `{ code, requestId, message? }` хэлбэрт нэгтгэж, front дээр нэг парсер/handler болгох. |
| Swagger docs (prod toggle) | Хийгдсэн | Endpoint нэмэгдэх бүрт schema-гаа дагуулж шинэчлэх. |
| CSRF/cookie auth | Хийгдсэн | Prod дээр cookie `Secure`/`SameSite`-г домэйн/HTTPS-тэй тааруулж баталгаажуулах. |
| Voicemail/multipart schema | Дутуу | Swagger schema + хэмжээ/төрөл шалгалтыг нэг мөр болгох. |
| Stripe production тохиргоо | Дутуу | Webhook signing secret + price ID + publishable key-гээ орчин бүрт ялгаж тохируулах. |
| Multi-tenant/workspace | Дутуу (том ажил) | MVP scope тогтоож, data model + auth strategy-гаа тусад нь төлөвлөх. |

### 2.3 Data model — өргөтгөл ба ирээдүйд нэмэх нийтлэг загвар

Одоогийн Prisma схемд `Subscription` (`SubscriptionStatus`) нэмэгдсэн; `User.subscription` 1:1 холбоотой. Бусад үндсэн model-ууд өмнөхтэй ижил (`User`, `Role`, `Permission`, `Channel`, `Message`, гэх мэт).

Прод руу өргөтгөхөд ихэвчлэн нэмдэг (сонголттой): `MessageRead` / `ChannelMemberReadState`, и-мэйл баталгаа (`EmailVerificationToken` эсвэл `emailVerifiedAt`), `Notification` / тохиргоо, `MessageAttachment`, `DeviceSession` / session UI, `PinnedMessage`, `ChannelInvite`, `Workspace` (multi-tenant), `ChannelRole`, moderation, `ApiKey`.

### 2.4 Backend — production checklist (P0–P3)

| Эрэмбэ | Зүйл |
|--------|------|
| P0 | Auth session: `/auth/sessions` төрлийн list + revoke (refresh token-оос хамаарсан UX). |
| P0 | Proxy/IP: `trustProxy` + `X-Forwarded-For` зөв эсэх (rate limit, audit). |
| P0 | Socket ack + алдаа: REST `errorBody`-той нэгдмэл contract; internal `details` клиент рүү бүү урсга. |
| P1 | Audit бүрэн: admin/subscription/нууц сэргээх зэрэг чухал үйлдлүүд. |
| P1 | Idempotency: `X-Idempotency-Key` mutating REST-д. |
| P1 | Upload hardening (voicemail/file): MIME, scan, S3 policy. |
| P2 | Observability: `requestId`, metrics, alert. |
| P2 | Resilience: Redis/DB тасралтын fallback. |
| P3 | Multi-tenant / workspace стратеги. |

---

## 3. Frontend

### 3.1 Хийгдсэн / холбогдсон хэсэг

| Backend бүлэг | Front байдал |
|-----------------|---------------|
| Register, login, logout, `/me`, profile-image | Байна (`authApi`, `authStore`). Нууц сэргээх: `AuthPage` (`forgotPassword` / `resetPassword`). |
| Суваг жагсаалт, DM, мессеж, Socket | Байна (`chatApi`, `chatStore`, `App`). Дуудлага UI: `CallView` гэх мэт (backend socket-той уялдсан). |
| AISearchPanel | `POST /ai/search` (`aiSearchApi`), `VITE_CHAT_API_BASE_URL`/`VITE_AI_SEARCH_URL`, cookie + CSRF. |
| Subscription (Stripe) | `SubscribePage.jsx` + `VITE_STRIPE_PUBLISHABLE_KEY`; checkout `AUTH_API`/billing endpoint. |
| Admin dashboard | `AdminDashboardPage.jsx` + `adminApi.js` — audit log, subscription хэрэглэгчдийн жагсаалт/шилжүүлэг. |

### 3.1.1 Dev UX (Windows) — шинээр хийгдсэн

| Зүйл | Байдал | Тайлбар |
|------|--------|---------|
| Dev server порт давхцах (`EADDRINUSE`) | **Хийгдсэн** | Windows дээр өмнөх `node` процессууд 3001/3002/5173… портуудыг эзэлчихсэн үед `npm run dev:all` унадаг асуудлыг шийдэхээр root `package.json` дээр `dev:all:clean` script нэмсэн. Энэ нь 3001/3002 + 5173–5177 портууд дээр LISTENING байгаа процессуудыг цэвэрлээд дараа нь `dev:all`-ийг асаана. |
| Auth API reach / CORS (Vite порт өөрчлөгдөх) | **Хийгдсэн** | Vite 5173 эзлэгдсэн үед 5174+ рүү шилжихэд Auth/Chat CORS block болох эрсдэлийг бууруулахаар `backend/.env` дээр `CORS_ORIGINS`-д `5173–5177` (localhost + 127.0.0.1) нэмсэн. |
| Server асаахад эхлэх дэлгэц | **Хийгдсэн** | Dev орчинд сервер асаахад/refresh хийхэд шууд chat руу орох биш, эхлээд `/auth` (login) дээр буух UX болгосон (front талын auth persist-ийг dev-д унтраасан). |

### 3.2 Дутуу — backend байгаа ч UI/API холбоо дутуу

**Auth (3001)**

| Endpoint / функц | Дутуу тал |
|-------------------|-----------|
| `POST /auth/refresh` | **Хийгдсэн:** `authRefresh.tryRefreshSession` (нэгэн зэрэг дуудлагыг нэгтгэнэ) + `authHttp.authServerJsonRequest` — auth болон `/admin/*` дээр 401→refresh→давтах. Chat (`chatApi`), `locationApi`, `postAiSearch`, `CallView` `/calls/token`, Stripe `createBillingCheckoutSession` мөн ижил refresh дараа нэг удаа давтана. `FormData` (жишээ нь profile зураг) дээр 401 давталт хийхгүй (body дахин илгээх шаардлагатай). `hydrateProfile` зөвхөн `getMe()` (дотроо refresh агуулсан). |
| Forgot / reset password | UI ба `authApi` дуудлага **байна** (`AuthPage` — `forgotPassword` / `resetPassword`). |
| `GET /auth/permissions` | Backend-д байна (хэрэглэгчийн эрхийн `{ action, subject, scope }[]`). Front **одоогоор дуудагдахгүй**. `GET /auth/me` хариунд `roles: string[]` ирдэг; `authStore` зөвхөн `user` объектыг хадгалдаг тул **дүрүүдийг store-д нэгтгэх** эсвэл нарийвчилсан эрхийн UI хэрэгтэй бол энэ endpoint-ийг `authApi` + store-д холбох шийдэл үлдсэн. |
| `GET/POST /admin/*` | **`adminApi.js` + `AdminDashboardPage`:** `GET /admin/audit-logs`, `GET /admin/audit-logs/:id`, `POST /admin/password-reset-tokens/cleanup`, `GET /admin/subscriptions/users`, `POST /admin/subscriptions/set` — бүгд холбогдсон. **Анхаар:** `/admin` зам front дээр дүрээр автоматаар нуугдаагүй; эрхгүй хэрэглэгчид backend **403** буцаана. Шинэ admin endpoint нэмэгдвэл энд тэмдэглэж, `adminApi` + хуудсыг шинэчилнэ. |

**Chat (3002)**

| Endpoint / функц | Дутуу тал |
|-------------------|-----------|
| Group суваг, нэр өөрчлөх, гишүүн нэмэх/хасах, гарах, бүх суваг устгах | **Хийгдсэн:** `ChannelSidebar` — групп үүсгэх (`POST /channels/group`), жагсаалт; `MessageThread` — групп сонгоход `loadChannelDetails` (`GET /channels/:id`), нэр (`PATCH`), хайлтаар гишүүн нэмэх (`POST …/members`), гишүүн хасах (`DELETE …/members/:userId`), гарах (`DELETE …/members/me`), **бүх суваг устгах** (`DELETE /channels/:id`, баталгаажуулалттай «Delete channel»). |
| `GET /channels/:id` (дэлгэрэнгүй) | **Ашиглагдсан:** группийн толгой хэсэгт гишүүдийг харуулахад `chatStore.loadChannelDetails`. |
| Мессеж cursor / хуудаслалт | **Хэсэгчлэн:** “Load older messages” товч ажиллана (`chatStore.loadOlderMessages`). **Сайжруулах боломжтой:** infinite scroll, “шинэ мессеж” салгах, unread marker. |
| `POST …/reactions` | **Хэсэгчлэн:** UI дээр реакц нэмэх/товших ажиллана. **Дутуу:** `reactionUpdated` socket real-time sync (өөр хэрэглэгчийн реакц шууд харагдуулах). |
| `POST /voicemail` | Холбоогүй. |
| Presence API | Онлайн төлөвийг REST-ээр харуулахгүй. |
| `POST/GET locations` | `locationStore` mock — жинхэнэ API биш. |
| `POST /ai/chat` | Зөвхөн хайлтын панел `/ai/search` талтай холбоотой. |
| `POST /ai/search` | Canonical SPA endpoint: `POST /ai/search`. Хуучин client-д `POST /ai/llm-query` хэвээр алиас байдлаар ажиллана. Auth/CSRF/`AI_REQUIRE_AUTH` нь backend дээр бодлогоор хэрэгжинэ; зөвхөн legacy endpoint ашигладаг клиентүүд шинэчлэх шаардлагатай байж болно. |

**Найзын систем (`/friends/*`)**

| Давхарга | Байдал |
|----------|--------|
| **Backend** | `POST /friends/request`, `GET /friends`, `POST …/accept`, `DELETE …/:id`, `POST …/block`. `GET /friends` хариунд `friends` / `incoming` / `outgoing` / `blocked` бүрт **`otherUser`** (`id`, `username`, `email`, `profileImageUrl`). |
| **`chatApi.js`** | `requestFriendInvite`, `listFriends`, `acceptFriendInvite`, `removeFriendship`, `blockFriendship`. |
| **`ChannelSidebar`** | Хайлт → Invite, ирсэн урилга (Accept/Block), найзын жагсаалт (Remove/Block), DM. |
| **`FriendsPage` (`/friends`)** | Тусдаа хуудас + `AppShell` **Найзууд**: ирсэн / илгээсэн / найзууд / блоклосон; Чат товч нь DM нээж `/chat` руу шилжинэ. |
| **Дараа нь (сонголттой)** | Socket real-time, `ALREADY_FRIENDS` / `BLOCKED` алдааны UI. |

**Анхаарах**

- AI хайлт: зарим тохиолдолд tokenгүй fetch; Groq тохируулаагүй бол 503, front mock үр дүн харуулж болно.

### 3.3 Front талын нэмэлт сайжруулалт (ерөнхий)

| Зүйл | Зорилго |
|------|---------|
| Refresh token урсгал | **Хийгдсэн (үндсэн):** `authHttp` / `chatApi` / `locationApi` / `aiSearchApi` / `CallView` — 401→refresh→retry урсгал орсон. **Сайжруулах боломжтой:** бүх fetch-ийг нэг “interceptor” хэлбэрт төвлөрүүлэх (давхардал багасгах). |
| Нууц сэргээх UX | Forgot/reset аль хэдийн холбогдсон; имэйл ирээгүй үеийн тайлбар, token хуулах (dev), алдааны мессежийг сайжруулах. |
| CSP / XSS багасгах | Script injection-ийн эрсдэл бууруулах (токен localStorage-тай хамт). |
| Алдааны UI | **Хийгдсэн:** Backend `code` → `errorFriendly.*` хэрэглэгчийн ойлгомжтой мессеж. **Сайжруулах боломжтой:** үлдсэн хуудсууд (Calls/Admin/Subscribe) дээр нэг ижил загвараар хэрэглэх. |
| Permissions integration | `GET /auth/permissions`-ийг feature flag / admin-only UI-д ашиглах эсэхийг шийдэх. |

### 3.4 UX — дутуу, сайжруулах, нэмэх

| Ангилал | Зүйл | Тайлбар |
|---------|------|---------|
| Урсгал | Нэвтрэлтийн дараах анхны ачаалал | **Хэсэгчлэн:** `dev:all` — `wait-on -t 120000` нь `http://127.0.0.1:3001/health` болон `3002/health` (2xx) болтол Vite-ийг эхлүүлэхгүй. **CSRF**: `front/src/lib/csrfClient.js` нь `/auth/csrf`, `/csrf`-г fetch хийж token санах ойд хадгална. (Одоогийн repo дээр “exponential backoff retry (12 оролдлого)” хэрэгжилт олдсонгүй.) |
| Урсгал | Дахин нэвтрэх / session | **Хэсэгчлэн:** `front/src/lib/apiClient.js` дээр 401 үед `POST /auth/refresh` → амжилттай бол **нэг удаа retry** хийх урсгал байна (`refreshOn401: true` хэрэглэдэг client-ууд дээр, жишээ нь `chatApi`). `authStore.hydrateProfile()` нь `getMe()` → `refreshSession()` fallback хийнэ. (Документ дээрх `authHttp`, `SessionExpiredError`, `endSessionNeedReauth`, `reauthMessage` нэртэй хэрэгжилтүүд энэ repo дээр олдсонгүй.) |
| Мэдэгдэл | Найз, дуудлага, суваг | **Хэсэгчлэн:** Backend дээр `GET /notifications/push/config`, `POST /notifications/push/subscribe|unsubscribe` болон VAPID/web-push (`backend/apps/chat-service/src/lib/webPush.js`) байна. Front талын “dock/тохиргоо” UI бүрэн холбогдсон эсэх нь энэ repo дээр тодорхой илрээгүй (front дотор `NotificationDock` зэрэг файлууд олдсонгүй). |
| Хүртээмж (a11y) | Гар, дэлгэц уншигч | **Хийгдсэн** — гар/уншигчид зориулсан фокус, шошго (`aria`), үндсэн агуулга руу үсэрэх холбоос. Кодын нэршил болон **хэрхэн шалгах** нь доор **§3.4.1**-д. **Үлдсэн:** AuthPage, Admin, Calls гэх мэт бусад хуудас. |
| Олон хэл | i18n | **Дутуу (одоогийн repo):** `front/src/lib/i18n.js` болон `front/src/locales/{en,mn}.json` одоогоор project дотроос олдсонгүй. Хэрэв i18n шаардлагатай бол эдгээрийг сэргээж/дахин scaffold хийж, UI дээрх ашиглалтыг нэг мөр болгох хэрэгтэй. |
| Дэмжлэг | Алдаа мэдээлэх | **Хийгдсэн (шинэ UX):** Алдааны үед хэрэглэгчид зөвхөн **ойлгомжтой** (`errorFriendly.*`) текст харуулна (код/requestId/техникийн дэлгэрэнгүй, “Дэмжлэг” товчийг inline-оос хассан). **Feedback**: sidebar-ийн тусламж icon → `SupportReportDialog(mode="feedback")` дэлгэрэнгүй маягт. **Сайжруулах боломжтой:** error mode support-ийг дахин нээх эсэхийг production support процессоор шийдэх. |

### 3.4.1 Хүртээмж (a11y) — юу хийгдсэн бэ, хэрхэн шалгах вэ?

**Юу хийгдсэн бэ (ойлгомжтой үгээр)**

| Зорилго | Юу өөрчлөгдсөн |
|--------|----------------|
| Гарын дүрс (keyboard) | Холбоос, товч, оролт дээр **Tab** дархад харагдах **цэнхэр/ accent зураас** (`:focus-visible`) гарна — хаана байгаагаа мэдэхэд. |
| Үндсэн агуулга руу шууд очих | Нэвтэрсэн дэлгэцэд **Tab** эхний удаа дарвал «Үндсэн агуулга руу очих» гэсэн нуугдсан холбоос гарч ирнэ; дарвал чатын гол хэсэг рүү скролл/фокус очно. |
| Дэлгэц уншигч (screen reader) | Dock, sidebar, мэдэгдэл, модал зэрэг нь **нэртэй бүс** (`aria-label`, `role`) болсон — уншигч «энэ юу вэ» гэж танихад. |
| Одоогийн сонголт | Идэвхтэй чат/суваг дээр **одоо энэ нээлттэй** гэдгийг `aria-current`-аар илэрхийлнэ. |
| Зураг/дуугүй товч | Зөвхөн дүрс бүхий товчнуудад **юу хийдэг нь** `aria-label`-аар бичигдсэн (илгээх, эможи, гэх мэт). |
| Модал (цонх) | Нууц үг солих, санал хүсэлтийн цонх — **гарчигтай холбогдсон** (`aria-labelledby`), заавар **тайлбартай холбогдсон** (`aria-describedby`). |
| Нууц үг | Хөтөчийн менежер **зөв төрлийн нууц** санахын тулд `autoComplete` заасан. |

**Файлууд (хэн нэг кодыг нээж үзэх бол):** `front/src/index.css` (focus), `front/src/components/layout/AppShell.jsx`, `ChannelSidebar.jsx`, `NotificationDock.jsx`, `front/src/components/support/SupportReportDialog.jsx`, `MessageThread.jsx`, `ChatInputBar.jsx`, `SidebarDmItem.jsx`, `MessageBubble.jsx`, `front/src/locales/mn.json` / `en.json` (`a11y.*` түлхүүрүүд).

---

**Хэрхэн шалгах вэ (өөрөө, хөтөч дээр)**

1. **Гар (keyboard)**
   - Нэвтэрч `/chat` руу орно.
   - **Tab** тасралтгүй дарна — dock → sidebar → оролт гэж **дараалал** явагдаж, идэвхтэй элемент дээр **цэгцтэй хүрээ** (outline) гарч байгаа эсэхийг харна.
   - **Shift+Tab** — буцаад дээшээ явахад ижил.
   - Эхний **Tab** дээр «Үндсэн агуулга руу очих» гарч ирж, **Enter** дарвал гол агуулга руу очихыг шалгана.

2. **Модал**
   - Sidebar-аас **Нууц үг солих** нээнэ — Tab-аар талбарууд, Хаах, Илгээх дээр фокус очиж байгаа эсэх.
   - Доод талын **Санал хүсэлт** icon дарж модал нээнэ — textarea-д `label` зөв холбогдсон эсэхийг нэг удаа шалгана (фокус textarea дээр үед уншигч зааврыг уншина).

3. **Мэдэгдэл**
   - Dock дээр **Мэдэгдэл** товч — нээгдсэн/хаагдсаныг `aria-expanded` гэж техникийн хэрэгслээр харж болно; жагсаалтын мөр дээр Tab хийх.

4. **Хөтөчийн хэрэгсэл (сонголттой)**
   - **Chrome:** F12 → **Lighthouse** → категориас **Accessibility** сонгоно, тайланг үзнэ (100% байх албагүй, гэхдээ том алдаа гарвал харагдана).
   - **Firefox:** Хөгжүүлэгчийн хэрэгслүүд → **Accessibility** (эсвэл Inspector-ийн Accessibility таб) — элемент сонгоод `name`, `role`, `states` харагдана.
   - **Дэлгэц уншигч (сонголттой):** Windows **NVDA**, macOS **VoiceOver** (Cmd+F5) — нэвтэрч чат дээр товшуудаар шилжиж, dock/sidebar-ийн нэр зөв уншигдаж байгаа эсэхийг сонсоно.

5. **Орчуулга**
   - Sidebar **Хэл** → **Монгол / English** солино — `a11y.*` түлхүүрүүд хоёр хэл дээр ижил утгатай гарч байгаа эсэхийг шалгана.

Хэрэв «би кодыг огт нээхгүйгээр» шалгах гэвэл дээрх **1–2** (Tab + outline + skip link + модал) хангалттай.

### 3.5 UI (харагдах байдал) — дутуу ба сайжруулалт
 
| Зүйл | Тайлбар |
|------|---------|
| Тогтмол загвар | Spacing, өнгө, типографи (`tailwind` хэмжээс) — хуудас хооронд ижил «design tokens» ашиглах. |
| Төлөвүүд | Loading skeleton / spinner, хоосон жагсаалт («Мессеж алга»), алдааны кард — бүх гол view-д давтагдахгүй байх. |
| Responsive | Гар утаснаас чат, sidebar, дуудлагын товч харагдах байдал; том дэлгэцэд хэмжээний хязгаар (`max-width`). |
| Dark / light | Системийн тем эсвэл toggle — одоогийн зорилгоос хамааран сонголттой. |
| Зураг / медиа | Профайл зураг ratio, placeholder avatar, voicemail player (хэрэв backend идэвхтэй болсон үед). |
| Микро харилцаа | Амжилттай хадгалах toast, товч дарахад disabled + spinner — хоёр удаа илгээхээс сэргийлэх. |

### 3.6 UX — production checklist (товч)

| Эрэмбэ | Зүйл |
|--------|------|
| P0 | Бүх гол API дээр 401→refresh retry-г нэг дор (interceptor)-оор хийх. |
| P0 | Socket ack шинэ формат руу шилжихэд front дээр парсер нэг мөр болгох. |
| P1 | Алдааны мессеж + `requestId` хуулах (support). **Front:** `ErrorSupportBlock` + `VITE_SUPPORT_*` (§3.4 дэмжлэг). |
| P1 | Unread/read receipt бодит UX (backend model-той уялдуулах). |
| P2 | A11y, responsive chat + дуудлага UI. |

---

## 4. Өгөгдлийн сан (DB)

### 4.1 Одоогийн суурь ба дутуу тал

| Зүйл | Тайлбар |
|------|---------|
| Prisma migrate | Dev-д `migrate dev`; prod-д `migrate deploy` + өмнөх backup — CI/CD-д алхам болгож баталгаажуулах. |
| Индекс | Идэвхтэй query-ууд (`Message` по `channelId`+`createdAt`, `Friend` по хэрэглэгч гэх мэт) — `EXPLAIN` / ачааллын дагуу нэмэлт индекс төлөвлөх. |
| Архив / хэмжээ | Урт хугацааны мессежийн өсөлт — хуучин мессеж архив, TTL бодлого (одоогоор тодорхой биш). |
| Seed | `prisma seed` зөвхөн dev/staging; **production** дээр санамсаргүй seed ажиллуулахгүй. |
| Холболт | Pool size, timeout — cloud DB (PgBouncer эсвэл serverless driver) тохиргоо. |
| Өгөгдөл зөвлөх | D2 §2.3-д заасан ирээдүйн model (`MessageRead`, `DeviceSession`, гэх мэт) — prod MVP-д бүгдийг нь шаарддаггүй. |

### 4.2 DB талын «нэмэх» санаанууд (сонголттой)
``  
| Зүйл | Зорилго |
|------|---------|
| `Message.deletedAt` эсвэл hard-delete бодлого | Устгасан мессеж, хуулийн нөхцөл. |
| `User.lastLoginAt` / `User.emailVerifiedAt` | Аюулгүй байдал, имэйл баталгаа. |
| Read cursor хүснэгт | Unread тоо, «уншсан» тэмдэг — front UX-той уялдах. |
| Backup автоматжуулалт | Өдөр тутмын snapshot, сэргээх дадлага (runbook). |

### 4.3 DB — “Хийгдсэн/Дутуу/Дараагийн алхам” (1 мөрөөр)

| Сэдэв | Статус | Дараагийн алхам |
|------|--------|-----------------|
| Migrate (dev/prod) | Сайжруулах боломжтой | CI/CD дээр `migrate deploy` алхмыг баталгаажуулж, prod backup/runbook-оо бичих. |
| Индекс/гүйцэтгэл | Сайжруулах боломжтой | Гол query-ууд дээр `EXPLAIN` хийж, шаардлагатай composite индекс нэмэх. |
| Архив/TTL бодлого | Дутуу | Мессежийн өсөлтийн бодлого (архив/TTL) тодорхойлох. |
| Seed safety | Сайжруулах боломжтой | Prod дээр seed ажиллуулахыг тас хориглох guard/алхам нэмэх. |
| Connection pool/timeout | Сайжруулах боломжтой | Cloud DB-д (PgBouncer/serverless) тохиргоогоо прод орчинд турших. |
| Unread/read model | Дутуу | `MessageRead`/cursor хүснэгт → UX-тэй хамт төлөвлөж нэмэх. |

---

## 5. Төслийн гадуурх (ops / prod)

| Зүйл |
|------|
| HTTPS termination (reverse proxy / load balancer). |
| Нууцын эргэлт (JWT secrets, DB password, API keys). |
| Docker / k8s healthcheck: `/health`, `/ready`. |
| Лог агрегаци, алерт (жишээ нь 5xx харьцаа). |
| `DATABASE_URL`, `REDIS_URL` зэргийг орчинд зөвхөн нууц хадгалах (Vault, cloud secret manager). |
| Build & deploy: front `vite build` + статик CDN эсвэл reverse proxy; backend `NODE_ENV=production`, process manager (systemd, PM2, container). |

---

## 5.1 Dev runbook (Windows) — богино

Энэ хэсэг нь dev орчинд (Windows) “асахгүй/порт давхцсан/CORS” төрлийн хамгийн түгээмэл асуудлыг хурдан давтахын тулд нэмсэн.

1. Docker (Postgres + Redis): `cd backend && docker compose up -d`
2. Root: `npm install` (нэг удаа)
3. Setup (env + prisma): `npm run setup`
4. Бүгдийг асаах (порт цэвэрлээд): `npm run dev:all:clean`
5. Шалгах: `npm run check`

---

## 6. Production түвшин: шаардлага ба «заавал биш»

Доорх нь **MVP / бодит production** (хэрэглэгчид нээлттэй эсвэл дотоод пилот) руу гаргахад юу нь **гол**, юу нь **дараа нь** болж болохыг товч ангилсан болно. «Заавал биш» гэдэг нь бүтээгдэхүүнийг аюулгүй, тогтвортой ажиллуулахад шууд саад биш гэсэн үг; урт хугацааны өрсөлдөөн, том хэмжээнд шаардлагатай болж болно.

### 6.1 Production-д ихэвчлэн **шаардлагатай** (P0–P1)

| Давхарга | Зүйл |
|----------|------|
| Infra | HTTPS, нууцын эргэлт, health/readiness, лог + 5xx хяналт. |
| Auth | JWT/refresh зөв орчин, cookie `Secure`/`SameSite` тохиргоо, rate limit + login lockout (одоо байгаа эсэхийг prod-д баталгаажуулах). |
| DB | Migrate deploy, backup, prod дээр seed хориглох. |
| Stripe (хэрэв төлбөртэй) | Webhook signing, publishable key, price ID — тест/прод тусдаа. |
| Front | Алдааны тодорхой мессеж, гол урсгал (нэвтрэх, чат, дуудлага) гар утаснаас ашиглахад хамгийн багадаа боломжтой байх. |
| Back | `trustProxy` + X-Forwarded-For зөв эсэх (rate limit, audit). |

### 6.2 Production түвшинд **заавал биш** (хожим / deluxe / том хэмжээ)

Дараах зүйлсийг **гүйцэтгэхгүйгээр** ч MVP production-д гаргаж болно (эрсдэл/хязгаарыг хүлээн зөвшөөрсөн тохиолдолд):

| Давхарга | Зүйл | Яагаад заавал биш |
|----------|------|-------------------|
| Backend | Multi-tenant / `Workspace` | Нэг байгууллага / нэг pool хангалттай эхлэлд. |
| Backend | `X-Idempotency-Key` бүх mutating REST-д | Давхар илгээлтийг UI/товч disabled-ээр ихэнх тохиолдолд хязгаарлана. |
| Backend | Voicemail + virus scan + S3 hardening | Онцлог ашиглахгүй бол feature унтраах эсвэл дараа нь нэмнэ. |
| Backend | Admin MFA, IP allowlist | Эхний admin хэрэглээнд зөвхөн имэйл тааруулалт + хүчтэй нууц хангалттай байж болно. |
| Front | Reaction real-time sync + pagination UX (урт түүх) | Реакц/older messages **хэсэгчлэн** байна; infinite scroll, unread marker, socket sync-ийг хожим сайжруулна. |
| Front | Жинхэнэ `locations` API (`locationStore`-аас mock-с гаргах) | Онцлог ашиглахгүй бол. |
| Front | Бүрэн push-мэдэгдэл (найзын урилга) | `/friends` хуудас + sidebar хангалттай; browser push хожим. |
| Front | Бүрэн i18n, dark mode | Нэг хэл + нэг тем хангалттай. |
| Front | Unread/read receipt «дискорд түвшний» UX | Backend model + P1 checklist дагуу дараа нь. |
| DB | `MessageRead`, `PinnedMessage`, `DeviceSession` бүхэлд нь | D2-д заасан ирээдүйн өргөтгөл; MVP-д шаардлагагүй. |
| Ops | WAF, SAST pipeline, metrics+alert бүрэн автомат | Эхний шатанд гар арга + сард нэг `npm audit`. |
| AI | Groq/LLM prod түвшний SLA, mock fallback-г prod-д бүрэн хасах | Хайлтын панелийг beta эсвэл `AI_REQUIRE_AUTH` + хязгаартай ашиглаж болно. |

### 6.3 Шугамын доор (шийдвэр гаргахад)

- **«Production level»** гэдгийг өөрөө тодорхойлно: зөвхөн дотоод ашиглалт уу, PCI/tөлбөр уу, олон улсын GDPR уу — шаардлага түүнийг дагана.
- Дээрх «заавал биш» жагсаалтыг **хэзээ ч аюулгүй байдлын суурь (HTTPS, нууц, session)**-тэй солихгүй.

---

## 7. Холбоотой баримт

| Файл | Зориулалт |
|------|-----------|
| [D2-DELGERENGVI-TAILBAR.md](./D2-DELGERENGVI-TAILBAR.md) | Архитектур, endpoint, D2 §12 нэмэлтүүд. |
| [`README.md`](../README.md) (`nulmis/`) | Ажиллуулах алхмууд, workspace (`front`, `backend/apps/*`). |
| `nulmis/dutu baiga zuil` (эсвэл төстэй тэмдэглэл) | Backend–front зөрүүг анх тэмдэглэсэн жагсаалт — энэхүү файлд нэгтгэгдсэн. |

---

*Энэ хэсгийг ажлын эрэмбээр шинэчилж явна. Том өөрчлөлт хийсний дараа холбогдох хэсгийг шинэчлэх нь зөв.*
