const test = require('node:test');
const assert = require('node:assert');
const Rules = require('../rules.js');

// #35: a waiting Client picked on the big map becomes the navigation target
const ali = { id: 'ali' }, sara = { id: 'sara' };

test('with no pick, guidance goes to the destinations of the Clients aboard', () => {
  assert.strictEqual(Rules.navTarget(null, [ali], 1), 'drop');
});

test('with no pick and nobody aboard, there is nothing to guide to', () => {
  assert.strictEqual(Rules.navTarget(null, [ali, sara], 0), null);
});

test('a picked waiting Client is the target', () => {
  assert.strictEqual(Rules.navTarget(sara, [ali, sara], 0), 'pickup');
});

test('while carrying someone (Carpool), the picked waiting Client wins', () => {
  assert.strictEqual(Rules.navTarget(sara, [ali, sara], 2), 'pickup');
});

test('the pick is cleared once that Client no longer waits (picked up, gave up)', () => {
  assert.strictEqual(Rules.navTarget(sara, [ali], 1), 'drop');
  assert.strictEqual(Rules.navTarget(sara, [], 0), null);
});
