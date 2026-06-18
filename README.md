# Tears Backend (D2)

## Бэлэн ажиллуулах (нэг удаа + өдөр тутам)

Репо корень: `nulmis/` (энэ README-тэй хавтас).

1. **Docker** (Postgres + Redis):

   ```bash
   cd backend
   docker compose up -d
   cd ..
   ```

   Шинэ volume үүсэхэд `docker-init/01-extensions.sql` автоматаар `pgcrypto` асаана. Хуучин volume дээр алдаа гарвал:

   ```bash
   docker exec -it tears-postgres psql -U tears -d tears -c "CREATE EXTENSION IF NOT EXISTS pgcrypto;"
   ```

2. **Суулгалт** (root `nulmis/`):

   ```bash
   npm install
   npm run setup
   ```

   Энэ нь `backend/.env` болон `front/.env`-ийг `.env.example`-аас үүсгэнэ (аль хэдийн байвал алгасна), дараа нь `prisma generate`, `migrate deploy`, `db seed` ажиллуулна.

3. **Ажиллуулах**:

   ```bash
   npm run dev:all
   ```

   - Auth: `http://localhost:3001`
   - Chat: `http://localhost:3002`
   - Front (Vite): `http://localhost:5173`

4. **Бүгд асаалттай эсэхийг шалгах** (өөр терминалаас, `dev:all` ажиллаж байх үед):

   ```bash
   npm run check
   ```

   Эсвэл гараар: `GET http://localhost:3001/health`, `GET http://localhost:3002/health`, `GET http://localhost:3001/ready`, `GET http://localhost:3002/ready` (хөтөч эсвэл curl).

**Demo нэвтрэлт** (seed дараа): `tester1@test.local` / `Password123!` (README доорх хэсэгт нарийвчилсан).

---

**Auth + Chat** зориулсан backend scaffold:
- **Fastify**
- **PostgreSQL + Prisma**
- **Socket.IO + Redis** (presence + typing indicator)
- **CASL** (RBAC/ABAC суурь)
- Нэмэлт **S3** (voicemail upload)

Мөн бүх зүйл end-to-end шалгах frontend: `nulmis/front`.

## Шаардлага
- Node.js
- PostgreSQL + Redis (эсвэл доорх Docker Compose ашигла)
- (Нэмэлт) Voicemail upload хийх S3 bucket/credentials

## Түргэн эхлүүлэх (Docker Compose) — дэлгэрэнгүй
1. Postgres + Redis: `cd backend` дотор `docker compose up -d` (эсвэл дээрх **Бэлэн ажиллуулах** хэсгийг дагана).
2. `backend/.env` — `npm run setup` эсвэл `backend/.env.example`-аас гарын аргаар хуул.
3. **Шинэ** Docker volume дээр `pgcrypto` нь `backend/docker-init/01-extensions.sql`-аар автоматаар нэмэгдэнэ. Хуучин volume дээр дутвал:
   - `docker exec -it tears-postgres psql -U tears -d tears -c "CREATE EXTENSION IF NOT EXISTS pgcrypto;"`

### PostgreSQL шаардлага
`gen_random_uuid()` нь `pgcrypto` өргөтгөл шаарддаг (`CREATE EXTENSION IF NOT EXISTS pgcrypto;`).

## Setup (гарын арга — setup скриптгүйгээр)
1. `.env.example`-г `.env` болго.
   - Production дээр `NODE_ENV=production`
   - `CORS_ORIGINS`-д зөвхөн зөвшөөрөх frontend origin-уудаа comma-р заа
   - `LOG_LEVEL` (`info`, `warn`, `error` ...) тохируул
2. Prisma client үүсгэх:
   - `npm run prisma:generate`
3. DB хүснэгтүүдийг үүсгэх (зөвлөмж):
   - `npx prisma migrate dev --name init`
4. Role/permission seed хийх (мөн optional admin env-ээс):
   - `npm run prisma:seed`
5. Үйлчилгээнүүдийг эхлүүлэх:
   - `npm run dev`
6. Frontend ажиллуулах:
   - `npm run dev:front` (эсвэл бүгдийг хамт `npm run dev:all`)

### Test role ба demo account
`npm run prisma:seed` дараах бэлэн хэрэглэгч/role-уудыг үүсгэнэ:
- role: `tester`
- `tester1@test.local` / `Password123!` (эсвэл `TEST_USER1_PASSWORD`)
- `tester2@test.local` / `Password123!` (эсвэл `TEST_USER2_PASSWORD`)

## Frontend (зөвлөмж)
Хавтас: `nulmis/front`

1. **`npm run dev` / `dev:all`**: Vite **proxy** (`/api/auth` → 3001, `/api/chat` → 3002, WebSocket оролцсон). Хөтөч зөвхөн `:5173` ашиглана — CORS болон cookie зөрөө ихэвчлэн арилна. `front/.env` дээр `VITE_*` заавал биш.
2. Шууд `:3001`/`:3002` руу дуудах бол `front/.env`-д `VITE_AUTH_API_BASE_URL` / `VITE_CHAT_API_BASE_URL` тохируул.
3. `vite build` / `vite preview`: proxy **байхгүй** — production `VITE_*` бүтэн URL шаардлагатай (`.env.example` үз).
4. Ажиллуулах:
   - `npm run dev:front`
5. UI дээрээс дараахыг шалга:
   - **Demo account fill** товчоор tester account-аа хурдан оруулах
   - **Register/Login** (tokens `sessionStorage`-д хадгалагдана, tab тус бүр тусдаа)
   - **Username-ээр хайж DM үүсгэх / Group үүсгэх**
   - **Messages ачаалах** (REST)
   - **Socket холбогдох + join хийх**
   - **Message (socket) илгээх** мөн `messageCreated` жагсаалтыг шинэчилж байгаа эсэх
   - **Typing indicator** (message box дээр дарж бичихэд бусад client дээр typing гарна)
   - **Presence шалгалт** (`/presence/:userId`)

### Frontend production build
1. `nulmis/front/.env` дотор production утгууд:
   - `VITE_AUTH_URL=https://<auth-domain>`
   - `VITE_CHAT_URL=https://<chat-domain>`
2. Build хийх:
   - `npm run build --prefix nulmis/front`
3. Local preview:
   - `npm run preview --prefix nulmis/front`
4. `nulmis/front` нь auth-г `sessionStorage` дээр хадгалдаг тул tab бүр өөр хэрэглэгчээр зэрэг нэвтэрч тест хийх боломжтой.

## Auth Service (`apps/auth-service`)
Порт: `AUTH_PORT`

Endpoints:
- `POST /auth/register`
- `POST /auth/login` (JSON: `user` л; `access_token` / `refresh_token` нь **HttpOnly** cookie). Браузер биш client (curl): `curl -c jar.txt -b jar.txt ...` эсвэл `Authorization` + refresh-ийг body-оор (`/auth/refresh`, `/auth/logout`) ашиглана.
- `POST /auth/refresh` (refresh token rotation + reuse detection)
- `POST /auth/logout`
- `POST /auth/forgot-password`
- `POST /auth/reset-password`
- `GET /auth/me`
- `GET /auth/permissions`
- `GET /docs` (OpenAPI UI; **production**-д анхдагчид унтраалттай — `ENABLE_API_DOCS=true` бол идэвхжинэ)

`/auth/forgot-password` нь SMTP тохируулсан бол reset холбоосыг мэйлээр илгээнэ. SMTP тохируулаагүй development орчинд `resetToken`/`resetUrl`-г response-д буцааж локал тест хийх боломжтой.
Мөн brute-force багасгахын тулд route-level rate limit ажиллана: forgot (`5/15min`), reset (`10/15min`).
Password policy хүчжүүлсэн: дор хаяж 10 тэмдэгт, том/жижиг үсэг, тоо, тусгай тэмдэгт заавал.
`PASSWORD_RESET_CLEANUP_INTERVAL_SECONDS` тохиргоогоор auth service дотор reset token цэвэрлэгээ автоматаар ажиллана.
Login дээр `IP + email` lockout policy ажиллана (`LOGIN_LOCKOUT_MAX_ATTEMPTS`, `LOGIN_LOCKOUT_WINDOW_SECONDS`, `LOGIN_LOCKOUT_SECONDS`). Хэт олон буруу оролдлого дээр `429 LOGIN_TEMPORARILY_LOCKED` буцна.
- `GET /admin/audit-logs?limit=50&cursor=<ISO_DATE>&action=<optional>&actorUserId=<optional>`
- `POST /admin/password-reset-tokens/cleanup` (expired эсвэл used token мөрүүдийг цэвэрлэнэ; admin-only)

### Auth шалгах (curl)
Register:
```bash
curl -s -X POST http://localhost:3001/auth/register -H "Content-Type: application/json" \
  -d "{\"username\":\"u1\",\"email\":\"u1@example.com\",\"password\":\"Password123!\"}"
```

Login:
```bash
curl -s -X POST http://localhost:3001/auth/login -H "Content-Type: application/json" \
  -d "{\"email\":\"u1@example.com\",\"password\":\"Password123!\"}"
```

## Chat Service (`apps/chat-service`)
Порт: `CHAT_PORT`

REST (үндсэн):
- `GET /users/search?q=abc&limit=10` (username/email хайлт)
- `POST /channels/dm` (body: `{ withUserId }` эсвэл `{ withUsername }`)
- `POST /channels/group` (body: `{ name, memberIds?, memberUsernames? }`)
- `GET /channels?limit=20&cursor=<ISO_DATE>`
- `GET /channels/:channelId`
- `GET /channels/:channelId/messages?limit=50&cursor=<ISO_DATE>`
- `POST /channels/:channelId/messages` (body: `{ content }`)
- `POST /channels/:channelId/reactions` (body: `{ messageId, emoji }`)
- `POST /voicemail` (multipart form: `toUserId`, `durationSeconds?`, `audio`)
- `GET /presence/:userId`
- `GET /docs` (OpenAPI UI; **production**-д анхдагчид унтраалттай — `ENABLE_API_DOCS=true` бол идэвхжинэ)
- `POST /channels/group` дээр `memberUsernames`-ийн дотор олдоогүй username байвал `UNKNOWN_USERNAMES` алдаа буцаана.
- `POST` write endpoint-ууд дээр `X-Idempotency-Key` header илгээвэл retry-safe болно (timeout/дахиад submit хийхэд duplicate үүсгэхгүй).
- Auth/login/refresh/logout болон channel/message critical action-ууд `AuditLog` хүснэгтэд best-effort байдлаар бичигдэнэ.

Дээрх “Нэмэлт REST (D2 бүрэн хэлбэр)” хэсэгт суваг найз, байршил, reaction socket event тайлбарласан.

### Socket.IO (Realtime)
Client нь JWT access token ашиглаад connect хийнэ:
- `io("http://CHAT_HOST", { withCredentials: true })` — `access_token` cookie эсвэл `auth: { token }` (script)

Events (client → server):
- `joinChannel` `{ channelId }`
- `typing` `{ channelId }`
- `stopTyping` `{ channelId }`
- `sendMessage` `{ channelId, content }`

Server → client:
- `messageCreated` `{ message }`
- `reactionUpdated` `{ channelId, messageId, userId, emoji, reactionId }` (REST-ээр reaction нэмсний дараа ч мөн)

### Нэмэлт REST (D2 бүрэн хэлбэр)
**Суваг**
- `PATCH /channels/:channelId` — бүлгийн нэр (`{ name }`, зөвхөн `group`)
- `POST /channels/:channelId/members` — гишүүн нэмэх (`{ userIds }`, зөвхөн `group`)
- `DELETE /channels/:channelId/members/me` — өөрөө гарах (хоосон сувгийг устгана)
- `DELETE /channels/:channelId/members/:targetUserId` — бүлгээс хасах (зөвхөн `group`)
- `DELETE /channels/:channelId` — суваг бүхэлд нь устгах (гишүүний хувьд)

**Найз**
- `POST /friends/request` `{ targetUserId }`
- `GET /friends` — `{ friends, incoming, outgoing, blocked }`
- `POST /friends/:friendshipId/accept`
- `DELETE /friends/:friendshipId`
- `POST /friends/:friendshipId/block`

**Байршил**
- `POST /locations` `{ lat, lng }`
- `GET /locations/me?limit=50`

**Rate limit (Redis)**  
`.env` дотор `REDIS_URL` заавал (chat). Auth service хэсэгт сонголттойгоор `REDIS_URL` нэмвэл хоёр серверийн rate limit Redis store руу шилжинэ (`skipOnError: true`).

**Message list cache**  
Шинэ мессеж (REST эсвэл Socket) үүсэх бүрт сувагтын message cache Redis-ээс цэвэрлэгдэнэ.

### Chat шалгах (гарын шалгалтын checklist)
- **Channels**
  - DM үүсгэх: `POST /channels/dm` (давтахад ижил channel буцаах ёстой, `dmKey` ашигладаг)
  - Group үүсгэх: `POST /channels/group`
  - List: `GET /channels`
- **Messages**
  - Load: `GET /channels/:channelId/messages`
  - Send: `POST /channels/:channelId/messages`
  - Socket send: `sendMessage` → `messageCreated` гарна
- **Presence**
  - Socket connect хийхэд user Redis дээр online болно
  - Сүүлийн socket disconnect хийхэд key устна
  - Холбогдсон хугацаанд TTL refresh хийнэ (heartbeat)

## RBAC/ABAC тайлбар
`prisma/seed.js` нь `user` role үүсгээд baseline permissions өгдөг:
- `Message` дээр `send/create` (CASL нөхцөлөөр “own”-д хязгаарлана)
- `Voicemail` дээр `send/create` (CASL нөхцөлөөр “own”-д хязгаарлана)

## Troubleshooting
- **`Unable to reach Chat API` / fetch алдаа**: `npm run dev`-д chat (3002) асаалттай эсэх; `VITE_CHAT_API_BASE_URL` зөв эсэх; хөтөчийг **`http://localhost:5173`** эсвэл **`http://127.0.0.1:5173`**-д нээхэд `CORS_ORIGINS` хоёуланд нь байгаа эсэх (`backend/.env`). API-г `localhost`, хуудсыг `127.0.0.1` (эсвэл эсрэгээр) ашиглавал cookie/CORS-оор алдаа гарч болно.
- **`Missing script: "prisma:generate"`**: `npm run prisma:generate` зөвхөн **`nulmis/`** (репо root) эсвэл одоо **`nulmis/backend/`** хавтаснаас ажиллана. `front/` эсвэл зөвхөн `chat/` (nulmis-гүй) дээрээс биш.
- **`prisma generate` OK мөртлөө runtime DB алдаа гарвал**: migration хийг (`npx prisma migrate dev`) мөн `DATABASE_URL` зөв эсэхээ шалга.
- **`gen_random_uuid()` алдаа**: `pgcrypto` өргөтгөлийг асаа.
- **Socket connect алдаа**: `withCredentials: true` (cookie) эсвэл `auth.token`, мөн `JWT_ACCESS_SECRET` auth-service-тэй таарч байгаа эсэх.
- **Presence үргэлж offline**: Redis ажиллаж байгаа, `REDIS_URL` зөв эсэхээ шалга.
- **Production readiness шалгах**: `GET /ready` endpoint (`3001`, `3002`) нь DB/Redis dependency бэлэн эсэхийг буцаана.
- **Production дээр CORS алдаа**: frontend origin-оо `.env` доторх `CORS_ORIGINS`-д нэмсэн эсэхээ шалга.
- **`/admin/audit-logs` 503**: `.env` дотор `ADMIN_EMAIL` тохируулаад seed/run хийсэн эсэхээ шалга.

## Дараагийн том төсөллүүд (жинхэнэ SaaS)
- **Workspace / tenant**, төлбөр, урилга
- **И-мэйл баталгаа**, нууц сэргээх, 2FA
- **API versioning**, cursor pagination-ийг бусад list endpoint-уудад бүрэн нэвтрүүлэх
- **Профайл зураг / presigned** файл ачаалал
