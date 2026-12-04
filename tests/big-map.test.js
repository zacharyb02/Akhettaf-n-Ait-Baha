const test = require('node:test');
const assert = require('node:assert');
const Rules = require('../rules.js');

// big map list: waiting Clients (their pickups) first, then the Clients on board

test('the big map selects the waiting Client closest to the taxi by default', () => {
  assert.strictEqual(Rules.defaultMapPick([[100, 0], [0, 30], [-50, -50]], 2, 0, 0), 1);
  assert.strictEqual(Rules.defaultMapPick([[100, 0], [0, 30]], 0, 90, 0), 0);
});

test('with no Client waiting, the first Client on board is selected', () => {
  assert.strictEqual(Rules.defaultMapPick([], 2, 0, 0), 0);
});

test('with no Client at all, nothing is selected', () => {
  assert.strictEqual(Rules.defaultMapPick([], 0, 0, 0), -1);
});
