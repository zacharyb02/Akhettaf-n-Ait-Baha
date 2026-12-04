const test = require('node:test');
const assert = require('node:assert');
const Rules = require('../rules.js');

test('with no Upgrade bought, every effect is neutral', () => {
  assert.deepStrictEqual(Rules.upgradeEffects({}),
    { speed: 1, grip: 1, damage: 1, comfort: 1, repair: 1, clients: 1, shiny: 1, music: false, seats: 1, traffic: false, sand: false });
});

test('the Radio Upgrade turns on the taxi radio (music) from level 1', () => {
  assert.strictEqual(Rules.upgradeEffects({ dispatch: 1 }).music, true);
  assert.strictEqual(Rules.upgradeEffects({ dispatch: 2 }).music, true);
  assert.strictEqual(Rules.vehicleEffects({ dispatch: 1 }, 'camel').music, true);   // gardée quel que soit le Vehicle
});

test('each Engine level raises the top speed, level 3 the most', () => {
  const s = [0, 1, 2, 3].map(n => Rules.upgradeEffects({ engine: n }).speed);
  assert.ok(s[0] < s[1] && s[1] < s[2] && s[2] < s[3]);
});

test('Tires add grip, Body cuts Damage, Comfort slows the tip drain, Mechanic cuts repair price', () => {
  const fx = Rules.upgradeEffects({ tires: 3, body: 3, comfort: 2, mechanic: 2 });
  assert.ok(fx.grip > 1 && fx.damage < 1 && fx.comfort > 1 && fx.repair < 1);
});

test('a corrupted save (unknown, negative or too high levels) gives sane effects', () => {
  const fx = Rules.upgradeEffects({ engine: 'x', tires: -2, body: 99 });
  assert.strictEqual(fx.speed, 1);
  assert.strictEqual(fx.grip, 1);
  assert.strictEqual(fx.damage, Rules.upgradeEffects({ body: 3 }).damage);
});

test('a reinforced Body takes less Damage from the same hit', () => {
  const d = { engine: 0, steering: 0, brakes: 0, body: 0 };
  const fx = Rules.upgradeEffects({ body: 2 });
  assert.ok(Rules.hit(d, 'front', 40, fx.damage).engine < Rules.hit(d, 'front', 40).engine);
  assert.strictEqual(Rules.hit(d, 'front', 40 * Rules.GAME_SPEED, 0.5).body, 6.25);   // 25 % at 40 km/h × GAME_SPEED, softened (½) then halved
});

test('Comfort keeps a bigger tip for the same time spent', () => {
  // half the bar gone: 25 % of the Fare normally, more with Comfort
  assert.strictEqual(Rules.tip(100, 30, 60), 25);
  assert.ok(Rules.tip(100, 30, 60, Rules.upgradeEffects({ comfort: 1 }).comfort) > 25);
});

test('the catalogue has the issue\'s Upgrades and level counts; level 3 of the driving Upgrades needs Stars', () => {
  const U = Rules.UPGRADES;
  for (const id of ['engine', 'tires', 'body']) {
    assert.strictEqual(U[id].levels.length, 3, id);
    assert.ok(U[id].levels[2].stars > 0, id);
    assert.ok(!U[id].levels[0].stars && !U[id].levels[1].stars, id);
  }
  for (const id of ['seats', 'comfort', 'dispatch', 'mechanic']) assert.strictEqual(U[id].levels.length, 2, id);
  for (const u of Object.values(U)) for (const lv of u.levels) assert.ok(lv.cost > 0 && lv.name);
});

test('there is no Brakes Upgrade (the brakes Part and its Damage stay)', () => {
  assert.strictEqual(Rules.UPGRADES.brakes, undefined);
});

test('the Dispatch radio puts more Clients on the map and raises the shiny chance, level after level', () => {
  const fx = [0, 1, 2].map(n => Rules.upgradeEffects({ dispatch: n }));
  assert.ok(fx[0].clients < fx[1].clients && fx[1].clients < fx[2].clients);
  assert.ok(fx[0].shiny < fx[1].shiny && fx[1].shiny < fx[2].shiny);
  assert.strictEqual(Rules.clientSpawnDelay(8, 0.5, fx[0].clients), Infinity);
  assert.ok(Rules.clientSpawnDelay(8, 0.5, fx[2].clients) < Infinity);
  assert.ok(Rules.tierOdds(fx[2].shiny).shiny > Rules.tierOdds().shiny);
});