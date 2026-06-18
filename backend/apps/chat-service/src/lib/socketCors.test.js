const test = require('node:test');
const assert = require('node:assert/strict');
const { buildSocketIoCors } = require('./socketCors');

test('socket cors allows any origin', async () => {
  const cors = buildSocketIoCors();
  const ok = await new Promise((resolve) => {
    cors.origin('https://evil.example', (err, allowed) => {
      resolve(!err && allowed === true);
    });
  });
  assert.equal(ok, true);
});

test('socket cors allows requests without origin header', async () => {
  const cors = buildSocketIoCors();
  const ok = await new Promise((resolve) => {
    cors.origin(undefined, (err, allowed) => {
      resolve(!err && allowed === true);
    });
  });
  assert.equal(ok, true);
});
