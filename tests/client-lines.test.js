const test = require('node:test');
const assert = require('node:assert');
const Rules = require('../rules.js');

test('a Client cheers on a Near miss and complains on a crash, in French', () => {
  assert.strictEqual(Rules.clientLine('cheer', 0), 'Yallah, plus vite !');
  assert.strictEqual(Rules.clientLine('complain', 0), 'Doucement, enfin !');
});

test('the line is picked by the injected random value, never out of the list', () => {
  const all = new Set();
  for (let i = 0; i < 100; i++) all.add(Rules.clientLine('cheer', i / 100));
  all.add(Rules.clientLine('cheer', 0.9999999));
  assert.ok(all.size > 1);
  for (const l of all) assert.strictEqual(typeof l, 'string');
});

test('a Client who gives up says so', () => {
  assert.strictEqual(typeof Rules.clientLine('giveUp', 0.5), 'string');
});
