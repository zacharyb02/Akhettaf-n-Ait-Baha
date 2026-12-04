const test = require('node:test');
const assert = require('node:assert');
const Rules = require('../rules.js');

// first[i] = temps de la prise en charge à l'arrêt i ; between[i][j] = temps de l'arrêt i à l'arrêt j
test('a Group of 2 is dropped in the order that makes the whole trip shortest', () => {
  // 0 puis 1 : 30 + 50 = 80 ; 1 puis 0 : 20 + 50 = 70
  const { order, arrive } = Rules.dropOrder([30, 20], [[0, 50], [50, 0]]);
  assert.deepStrictEqual(order, [1, 0]);
  assert.deepStrictEqual(arrive, [70, 20]);   // temps de chaque Client jusqu'à son arrêt, dans cet ordre
});

test('a Group of 3 tries every order: the nearest stop first is not always the shortest', () => {
  // A est le plus proche, mais B et C sont à l'opposé l'un de l'autre, A au milieu : B, A, C est le plus court
  const first = [10, 12, 30];
  const between = [[0, 15, 15], [15, 0, 30], [15, 30, 0]];
  // A,B,C = 10+15+30 = 55 ; A,C,B = 55 ; B,A,C = 12+15+15 = 42 ; C,A,B = 30+15+15 = 60 ; B,C,A = 57 ; C,B,A = 75
  const { order, arrive } = Rules.dropOrder(first, between);
  assert.deepStrictEqual(order, [1, 0, 2]);
  assert.deepStrictEqual(arrive, [27, 12, 42]);
});

test('between stops may be one-way: the time from i to j is not assumed equal to j to i', () => {
  const { order } = Rules.dropOrder([10, 10], [[0, 40], [5, 0]]);
  assert.deepStrictEqual(order, [1, 0]);
});

test('a Group is never split: it boards only if a seat is free for every member', () => {
  assert.strictEqual(Rules.seatFree(0, 2, 2), true);
  assert.strictEqual(Rules.seatFree(1, 3, 2), true);
  assert.strictEqual(Rules.seatFree(1, 2, 2), false);
  assert.strictEqual(Rules.seatFree(1, 3, 3), false);
  assert.strictEqual(Rules.seatFree(0, 3, 3), true);
});

test('no Group while the taxi has a single seat', () => {
  for (const r of [0, 0.05, 0.2, 0.9]) assert.strictEqual(Rules.groupSize(1, r), 1);
});

test('with 2 seats, 1 new Client in 4 comes as a Group of 2, never 3', () => {
  assert.deepStrictEqual([0, 0.05, 0.24, 0.25, 0.9].map(r => Rules.groupSize(2, r)), [2, 2, 2, 1, 1]);
});

test('with 3 seats, a Group is of 3 one time in 10 and of 2 three times in 20', () => {
  assert.deepStrictEqual([0, 0.09, 0.1, 0.24, 0.25].map(r => Rules.groupSize(3, r)), [3, 3, 2, 2, 1]);
});
