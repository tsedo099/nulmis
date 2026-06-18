const test = require('node:test');
const assert = require('node:assert/strict');
const { validatePasswordStrength } = require('./password');

test('validatePasswordStrength accepts strong password', () => {
  const r = validatePasswordStrength('Aa1!Bb2@');
  assert.equal(r.ok, true);
  assert.equal(r.failed.length, 0);
});

test('validatePasswordStrength rejects short password', () => {
  const r = validatePasswordStrength('Ab1!abc');
  assert.equal(r.ok, false);
  assert.ok(r.failed.some((m) => m.includes('8')));
});

test('validatePasswordStrength rejects missing classes', () => {
  assert.equal(validatePasswordStrength('lowercase1!').ok, false);
  assert.equal(validatePasswordStrength('UPPERCASE1!').ok, false);
  assert.equal(validatePasswordStrength('GoodPass!!').ok, false);
  assert.equal(validatePasswordStrength('GoodPass11').ok, false);
});
