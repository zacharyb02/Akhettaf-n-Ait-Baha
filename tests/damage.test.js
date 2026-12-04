const test = require('node:test');
const assert = require('node:assert');
const Rules = require('../rules.js');
const G = Rules.GAME_SPEED;   // #31 : repères de Damage en km/h × GAME_SPEED
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≠ ${b}`);

test('impactDamage: ~5 % à 10 km/h, 25 % à 40, 50 % à 60 (× GAME_SPEED), rien en frôlant lentement', () => {
  near(Rules.impactDamage(10 * G), 5);
  near(Rules.impactDamage(40 * G), 25);
  near(Rules.impactDamage(60 * G), 50);
  assert.equal(Rules.impactDamage(3 * G), 0);
  near(Rules.impactDamage(25 * G), 15);   // entre deux repères : interpolation linéaire
  near(Rules.impactDamage(80 * G), 75);   // au-delà de 60 : même pente
});

test("impactDamage: un choc à la vitesse max (17 m/s × GAME_SPEED) coûte autant qu'avant #31", () => {
  near(Rules.impactDamage(17 * G * 3.6), 51.5);   // 61,2 km/h d'avant : 50 + 1,2 × 1,25
  assert.ok(Rules.impactDamage(60) < 50);          // 60 km/h réels ne suffisent plus pour 50 %
});

test("impactSide: côté du taxi touché, d'après la direction centre → point d'impact", () => {
  // taxi 2 m × 4 m (hw 1, hl 2), cap 0 = avant vers +z
  assert.equal(Rules.impactSide(0, 2, 0, 1, 2), 'front');
  assert.equal(Rules.impactSide(0, -2, 0, 1, 2), 'rear');
  assert.equal(Rules.impactSide(1, 0, 0, 1, 2), 'side');
  assert.equal(Rules.impactSide(-1, 0.5, 0, 1, 2), 'side');
  assert.equal(Rules.impactSide(1, 2, 0, 1, 2), 'front');   // coin avant : compte comme l'avant
  // cap π/2 = avant vers +x
  assert.equal(Rules.impactSide(2, 0, Math.PI / 2, 1, 2), 'front');
  assert.equal(Rules.impactSide(0, 1, Math.PI / 2, 1, 2), 'side');
});

const fresh = () => ({ engine: 0, steering: 0, brakes: 0, body: 0 });

test('hit: avant → Engine + Body, côté → Steering + Body, arrière → Brakes + Body (moitié de impactDamage)', () => {
  assert.deepEqual(Rules.hit(fresh(), 'front', 40 * G), { engine: 12.5, steering: 0, brakes: 0, body: 12.5 });
  assert.deepEqual(Rules.hit(fresh(), 'side', 10 * G), { engine: 0, steering: 2.5, brakes: 0, body: 2.5 });
  assert.deepEqual(Rules.hit(fresh(), 'rear', 60 * G), { engine: 0, steering: 0, brakes: 25, body: 25 });
});

test('hit adouci : deux chocs à pleine vitesse ne suffisent plus à finir le Run', () => {
  const vmax = 17 * G * 3.6;
  const d = Rules.hit(Rules.hit(fresh(), 'front', vmax), 'front', vmax);
  assert.equal(Rules.wrecked(d), false);
  assert.ok(d.engine > 50 && d.engine < 55);
});

test('needsGarage: alerte dès 65 % sur une Part', () => {
  assert.equal(Rules.needsGarage({ engine: 64.9, steering: 0, brakes: 0, body: 60 }), false);
  assert.equal(Rules.needsGarage({ engine: 0, steering: 65, brakes: 0, body: 10 }), true);
});

test("hit: les Damage s'additionnent, plafonnés à 100 %, sans modifier l'état reçu", () => {
  const d = { engine: 90, steering: 0, brakes: 0, body: 40 };
  assert.deepEqual(Rules.hit(d, 'front', 80 * G), { engine: 100, steering: 0, brakes: 0, body: 77.5 });
  assert.equal(d.engine, 90);
});

test('wrecked: fin du Run dès qu\'une Part atteint 100 %', () => {
  assert.equal(Rules.wrecked({ engine: 99, steering: 99, brakes: 99, body: 99 }), false);
  assert.equal(Rules.wrecked({ engine: 0, steering: 0, brakes: 100, body: 30 }), true);
});

test('damageColor: vert sous 40 %, jaune sous 75 %, rouge au-dessus', () => {
  assert.equal(Rules.damageColor(0), 'green');
  assert.equal(Rules.damageColor(39.9), 'green');
  assert.equal(Rules.damageColor(40), 'yellow');
  assert.equal(Rules.damageColor(74.9), 'yellow');
  assert.equal(Rules.damageColor(75), 'red');
});

test('crashTimeLoss: un choc retire Damage % ÷ 5 s à la barre de chaque Client à bord (#26)', () => {
  assert.equal(Rules.crashTimeLoss(Rules.impactDamage(10 * G)), 1);
  assert.equal(Rules.crashTimeLoss(Rules.impactDamage(40 * G)), 5);
  assert.equal(Rules.crashTimeLoss(Rules.impactDamage(60 * G)), 10);
  assert.equal(Rules.crashTimeLoss(0), 0);
});
