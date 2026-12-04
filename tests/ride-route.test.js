const test = require('node:test');
const assert = require('node:assert');
const Rules = require('../rules.js');

test('routeNodes: remonte les prédécesseurs de Dijkstra de la source jusqu\'au nœud d\'arrivée', () => {
  // 3 <- 1 <- 0 (source), 2 hors chemin
  const prev = Int32Array.from([-1, 0, 0, 1]);
  assert.deepEqual(Rules.routeNodes(prev, 3), [0, 1, 3]);
  assert.deepEqual(Rules.routeNodes(prev, 0), [0]);
});

test('countTurns: une ligne droite n\'a aucun virage', () => {
  assert.equal(Rules.countTurns([[0, 0], [10, 0], [20, 0], [30, 0]]), 0);
});

test('countTurns: un angle droit compte, une courbe douce (30°) non', () => {
  assert.equal(Rules.countTurns([[0, 0], [10, 0], [10, 10]]), 1);
  assert.equal(Rules.countTurns([[0, 0], [10, 0], [10 + 10 * Math.cos(Math.PI / 6), 10 * Math.sin(Math.PI / 6)]]), 0);
});
