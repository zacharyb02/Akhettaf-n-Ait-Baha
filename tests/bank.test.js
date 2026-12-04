const test = require('node:test');
const assert = require('node:assert');
const Rules = require('../rules.js');

const save = bank => ({ bank, stars: 2, upgrades: { engine: 1 }, best: 50 });

test('depositing moves cash in hand to the Bank', () => {
  assert.deepStrictEqual(Rules.deposit(save(100), 80, 30), { save: save(130), cash: 50 });
});

test('a deposit is capped by the cash in hand, never negative, in whole dollars', () => {
  assert.deepStrictEqual(Rules.deposit(save(100), 80, 500), { save: save(180), cash: 0 });
  assert.deepStrictEqual(Rules.deposit(save(100), 80, -20), { save: save(100), cash: 80 });
  assert.deepStrictEqual(Rules.deposit(save(100), 80, 12.6), { save: save(113), cash: 67 });
});
