const test = require('node:test');
const assert = require('node:assert/strict');
const { isDatabaseUnavailableError } = require('./prismaErrors');

test('isDatabaseUnavailableError true for initialization error', () => {
  assert.equal(isDatabaseUnavailableError({ name: 'PrismaClientInitializationError' }), true);
});

test('isDatabaseUnavailableError true for P1001 code', () => {
  assert.equal(isDatabaseUnavailableError({ code: 'P1001' }), true);
});

test('isDatabaseUnavailableError true for reach server message', () => {
  assert.equal(
    isDatabaseUnavailableError({ message: "Can't reach database server at localhost:5432" }),
    true
  );
});

test('isDatabaseUnavailableError false for random error', () => {
  assert.equal(isDatabaseUnavailableError(new Error('not found')), false);
  assert.equal(isDatabaseUnavailableError(null), false);
});
