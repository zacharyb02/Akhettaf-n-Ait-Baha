const test = require('node:test');
const assert = require('node:assert');
const Rules = require('../rules.js');

test('a waiting Client has 90 s of patience: full at first, half after 45 s, gone at 90 s', () => {
  assert.strictEqual(Rules.patienceLeft(0, 'green'), 1);
  assert.strictEqual(Rules.patienceLeft(45, 'red'), 0.5);
  assert.ok(Rules.patienceLeft(89, 'yellow') > 0);
  assert.strictEqual(Rules.patienceLeft(90, 'green'), 0);
  assert.strictEqual(Rules.patienceLeft(200, 'green'), 0);
});

test('a shiny Client gives up after 45 s', () => {
  assert.strictEqual(Rules.patienceLeft(22.5, 'shiny'), 0.5);
  assert.strictEqual(Rules.patienceLeft(45, 'shiny'), 0);
});
