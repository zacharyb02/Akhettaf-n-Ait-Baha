const test = require('node:test');
const assert = require('node:assert');
const Rules = require('../rules.js');

test('the taxi starts with 1 seat; the Seats Upgrade gives 2, then 3', () => {
  assert.deepStrictEqual([0, 1, 2].map(n => Rules.upgradeEffects({ seats: n }).seats), [1, 2, 3]);
});

test('a Client can board only while a seat is free', () => {
  assert.strictEqual(Rules.seatFree(0, 1), true);
  assert.strictEqual(Rules.seatFree(1, 1), false);
  assert.strictEqual(Rules.seatFree(2, 3), true);
  assert.strictEqual(Rules.seatFree(3, 3), false);
});

test('the Fare gets +50 % per other Client still aboard at drop-off (3 aboard: x2, x1.5, x1)', () => {
  assert.deepStrictEqual([2, 1, 0].map(others => Rules.carpoolFare(40, others)), [80, 60, 40]);
  assert.strictEqual(Rules.carpoolFare(15, 1), 23);   // arrondi au $
});

test('a Carpool drop-off refills the bar of each Client still aboard by 20 %, never past full', () => {
  assert.strictEqual(Rules.carpoolRefill(10, 50), 20);
  assert.strictEqual(Rules.carpoolRefill(45, 50), 50);
});

test('a Carpool drop-off earns 1 Star, 3 for a shiny Client; a drop-off alone earns none', () => {
  assert.strictEqual(Rules.carpoolStars('red', 1), 1);
  assert.strictEqual(Rules.carpoolStars('green', 2), 1);
  assert.strictEqual(Rules.carpoolStars('shiny', 1), 3);
  assert.strictEqual(Rules.carpoolStars('shiny', 0), 0);
  assert.strictEqual(Rules.carpoolStars('green', 0), 0);
});

test('a shiny drop-off earns 3 extra Stars, Carpool or not (#26)', () => {
  assert.strictEqual(Rules.dropStars('shiny', 0), 3);
  assert.strictEqual(Rules.dropStars('shiny', 1), 6);
  assert.strictEqual(Rules.dropStars('red', 1), 1);
  assert.strictEqual(Rules.dropStars('green', 0), 0);
});
