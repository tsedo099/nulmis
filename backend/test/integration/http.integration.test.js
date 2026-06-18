/**
 * Fastify app.inject() ашигласан integration smoke тестүүд.
 * Auth: Redis шаардлагагүй. Chat: Redis + Postgres config ачаалагдана (холболт алдаатай ч /health ихэвчлэн ажиллана).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { buildAuthApp } = require('../../apps/auth-service/src/app');
const { buildChatApp } = require('../../apps/chat-service/src/app');

test('auth: GET /health', async () => {
  const app = await buildAuthApp({ startSchedulers: false, logger: false, csrfProtection: false });
  await app.ready();
  const res = await app.inject({ method: 'GET', url: '/health' });
  assert.equal(res.statusCode, 200);
  const body = JSON.parse(res.body);
  assert.equal(body.ok, true);
  assert.equal(body.service, 'auth');
  await app.close();
});

test('auth: POST /auth/register хоосон body → 400', async () => {
  const app = await buildAuthApp({ startSchedulers: false, logger: false, csrfProtection: false });
  await app.ready();
  const res = await app.inject({
    method: 'POST',
    url: '/auth/register',
    headers: { 'content-type': 'application/json' },
    payload: {}
  });
  assert.equal(res.statusCode, 400);
  await app.close();
});

test('chat: GET /health', async () => {
  const app = await buildChatApp({ attachSocket: false, logger: false, csrfProtection: false });
  await app.ready();
  const res = await app.inject({ method: 'GET', url: '/health' });
  assert.equal(res.statusCode, 200);
  const body = JSON.parse(res.body);
  assert.equal(body.service, 'chat');
  await app.close();
});
