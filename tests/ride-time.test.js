const test = require('node:test');
const assert = require('node:assert');
const Rules = require('../rules.js');

test('tickRideTime: le temps ne file pas tant que le client attend', () => {
  assert.equal(Rules.tickRideTime(30, 0.5, false), 30);
});

test('tickRideTime: le temps file une fois le client à bord', () => {
  assert.equal(Rules.tickRideTime(30, 0.5, true), 29.5);
});

test('tickRideTime: la barre ne descend pas sous zéro', () => {
  assert.equal(Rules.tickRideTime(0.2, 0.5, true), 0);
});
