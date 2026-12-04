const test = require('node:test');
const assert = require('node:assert');
const Rules = require('../rules.js');

const dmg = { engine: 30, steering: 0, brakes: 12.4, body: 55 };

const save = (stars = 0, upgrades = {}, bank = 7) => ({ bank, stars, upgrades, best: 0 });
const broke = save(0, {}, 0);

test('repairing a Part costs 1 $ per % and resets it to 0', () => {
  const r = Rules.repair(dmg, 'engine', save(), 100);
  assert.deepStrictEqual(r, { damage: { ...dmg, engine: 0 }, save: save(), cash: 70 });
});

test('a fractional % is rounded up to the dollar', () => {
  assert.strictEqual(Rules.repair(dmg, 'brakes', save(), 100).cash, 87);
});

test('the Bank pays the part of a repair the cash in hand cannot', () => {
  const r = Rules.repair(dmg, 'engine', save(0, {}, 50), 10);
  assert.deepStrictEqual(r, { damage: { ...dmg, engine: 0 }, save: save(0, {}, 30), cash: 0 });
});

test('short of cash and Bank, the Part is repaired as far as the money goes', () => {
  const r = Rules.repair(dmg, 'body', save(0, {}, 5), 15);
  assert.deepStrictEqual(r, { damage: { ...dmg, body: 35 }, save: save(0, {}, 0), cash: 0 });
});

test('a cheaper price per % (Mechanic discount) repairs more for the same money', () => {
  const r = Rules.repair(dmg, 'engine', broke, 12, 0.5);
  assert.deepStrictEqual(r, { damage: { ...dmg, engine: 6 }, save: broke, cash: 0 });
});

test('buying an Upgrade takes its next level\'s cost from the cash in hand first, the Bank untouched', () => {
  const cost = Rules.UPGRADES.engine.levels[0].cost;
  assert.deepStrictEqual(Rules.buyUpgrade(save(), 'engine', cost + 5), { save: save(0, { engine: 1 }), cash: 5 });
});

test('the Bank pays what the cash in hand cannot', () => {
  assert.strictEqual(Rules.UPGRADES.engine.levels[0].cost, 200);
  assert.deepStrictEqual(Rules.buyUpgrade(save(0, {}, 500), 'engine', 50), { save: save(0, { engine: 1 }, 350), cash: 0 });
});

test('an Upgrade that cash and Bank together cannot pay for is not bought', () => {
  assert.strictEqual(Rules.buyUpgrade(save(0, {}, 7), 'engine', 192), null);
});

test('a top level also needs (and spends) Stars from the save', () => {
  const top = Rules.UPGRADES.engine.levels[2];
  assert.ok(top.stars > 0);
  assert.strictEqual(Rules.buyUpgrade(save(top.stars - 1, { engine: 2 }), 'engine', top.cost), null);
  assert.deepStrictEqual(Rules.buyUpgrade(save(top.stars, { engine: 2 }), 'engine', top.cost), { save: save(0, { engine: 3 }), cash: 0 });
});

test('a maxed or unknown Upgrade cannot be bought', () => {
  assert.strictEqual(Rules.buyUpgrade(save(1e9, { engine: 3 }), 'engine', 1e9), null);
  assert.strictEqual(Rules.buyUpgrade(save(1e9), 'nope', 1e9), null);
});

test('buying keeps the other Upgrades', () => {
  const r = Rules.buyUpgrade(save(0, { engine: 1 }), 'nav', 1e6);
  assert.deepStrictEqual(r.save.upgrades, { engine: 1, nav: 1 });
});
