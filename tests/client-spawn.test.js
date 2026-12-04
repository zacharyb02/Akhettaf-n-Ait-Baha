const test = require('node:test');
const assert = require('node:assert');
const Rules = require('../rules.js');

test('clientSpawnDelay: moins de 2 Clients en attente, le suivant apparaît tout de suite', () => {
  assert.equal(Rules.clientSpawnDelay(0, 0.5), 0);
  assert.equal(Rules.clientSpawnDelay(1, 0.5), 0);
});

test('clientSpawnDelay: de 2 à 3 Clients en attente, un nouveau toutes les 10 à 15 s', () => {
  assert.equal(Rules.clientSpawnDelay(2, 0), 10);
  assert.equal(Rules.clientSpawnDelay(3, 1), 15);
});

test('clientSpawnDelay: de 4 à 7 Clients en attente, un nouveau toutes les 10 à 40 s', () => {
  assert.equal(Rules.clientSpawnDelay(4, 0), 10);
  assert.equal(Rules.clientSpawnDelay(7, 1), 40);
});

test('clientSpawnDelay: 8 Clients en attente, plus aucun n\'apparaît', () => {
  assert.equal(Rules.clientSpawnDelay(8, 0.5), Infinity);
});

test('clientSpawnDelay: avec la Radio (more = 1,5), jusqu\'à 3 Clients apparaissent tout de suite et 12 attendent au plus', () => {
  assert.equal(Rules.clientSpawnDelay(2, 0.5, 1.5), 0);
  assert.ok(Rules.clientSpawnDelay(11, 0.5, 1.5) < Infinity);
  assert.equal(Rules.clientSpawnDelay(12, 0.5, 1.5), Infinity);
});