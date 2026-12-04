const test = require('node:test');
const assert = require('node:assert');
const Rules = require('../rules.js');

const save = (bank, upgrades = {}) => ({ bank, stars: 0, upgrades, best: 0 });

test('Trafic cannot be bought before the GPS, even with enough money', () => {
  assert.strictEqual(Rules.buyUpgrade(save(0), 'traffic', 1e6), null);
  assert.strictEqual(Rules.buyUpgrade(save(0, { nav: 0 }), 'traffic', 1e6), null);
});

test('with the GPS, Trafic costs about 200 $ and shows the traffic on the minimap', () => {
  const cost = Rules.UPGRADES.traffic.levels[0].cost;
  assert.ok(cost >= 150 && cost <= 250);
  const s = Rules.buyUpgrade(save(0, { nav: 1 }), 'traffic', cost).save;
  assert.deepStrictEqual(s.upgrades, { nav: 1, traffic: 1 });
  assert.strictEqual(Rules.upgradeEffects({}).traffic, false);
  assert.strictEqual(Rules.upgradeEffects(s.upgrades).traffic, true);
});

test('Raccourcis sable costs about 350 $, needs the GPS, and enables sand shortcuts', () => {
  const cost = Rules.UPGRADES.sand.levels[0].cost;
  assert.ok(cost >= 300 && cost <= 400);
  assert.strictEqual(Rules.buyUpgrade(save(0), 'sand', 1e6), null);
  const r = Rules.buyUpgrade(save(0, { nav: 1 }), 'sand', cost), s = r.save;
  assert.strictEqual(r.cash, 0);
  assert.strictEqual(Rules.upgradeEffects({}).sand, false);
  assert.strictEqual(Rules.upgradeEffects(s.upgrades).sand, true);
});

// route points 0..3, the last one is the target. along: road metres from the start; straight: metres to the target
test('a U-shaped road: cutting across the sand from the start beats the road', () => {
  // road: 300 m at 10 m/s = 30 s ; sand from the start: 100 m at 5 m/s = 20 s
  assert.deepStrictEqual(Rules.sandCuts([0, 100, 200, 300], [100, 141, 100, 0], 10, 5), [0]);
});

test('sand too slow: no shortcut, the road is kept', () => {
  assert.deepStrictEqual(Rules.sandCuts([0, 100, 200, 300], [100, 141, 100, 0], 10, 2), []);
});

test('several shortcuts beat the road: fastest first', () => {
  // road 40 s ; from point 0: 30 s ; from point 1: 5 + 20 = 25 s ; from point 2: 10 + 50 = 60 s
  assert.deepStrictEqual(Rules.sandCuts([0, 50, 100, 400], [150, 100, 250, 0], 10, 5), [1, 0]);
});

test('a straight road to the target never gets a sand shortcut', () => {
  assert.deepStrictEqual(Rules.sandCuts([0, 50, 100], [100, 50, 0], 10, 5), []);
});
