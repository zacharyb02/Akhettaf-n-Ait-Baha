const test = require('node:test');
const assert = require('node:assert');
const Rules = require('../rules.js');

const P = (...xs) => xs.map(x => ({ x, z: 0 }));

test('spreadOut tops up to n places with the spots farthest from the places already chosen', () => {
  const spots = P(0, 1, 2, 10, 20);
  assert.deepStrictEqual(Rules.spreadOut(spots, [spots[0]], 3), [spots[0], spots[4], spots[3]]);
});

test('spreadOut keeps the places already chosen when they are enough', () => {
  const spots = P(0, 5, 9);
  assert.deepStrictEqual(Rules.spreadOut(spots, [spots[1], spots[2]], 2), [spots[1], spots[2]]);
});

test('spreadOut with nothing chosen starts from the first spot', () => {
  const spots = P(3, 4, 30);
  assert.deepStrictEqual(Rules.spreadOut(spots, [], 2), [spots[0], spots[2]]);
});
