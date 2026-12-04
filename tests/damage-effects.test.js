const test = require('node:test');
const assert = require('node:assert');
const Rules = require('../rules.js');
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≠ ${b}`);
const dmg = (o = {}) => ({ engine: 0, steering: 0, brakes: 0, body: 0, ...o });

test('damageDrive: un taxi neuf roule normalement', () => {
  assert.deepEqual(Rules.damageDrive(dmg()), { speed: 1, accel: 1, brake: 1, reverse: 1, pull: 0 });
});

test('damageDrive: Engine à 50 % → vitesse max −20 %, accélération −25 % ; à 100 % → −40 % et −50 %', () => {
  const half = Rules.damageDrive(dmg({ engine: 50 }));
  near(half.speed, 0.8); near(half.accel, 0.75);
  const full = Rules.damageDrive(dmg({ engine: 100 }));
  near(full.speed, 0.6); near(full.accel, 0.5);
});

test('damageDrive: Steering abîmée → le taxi tire à droite (braquage négatif), plus fort avec les Damage', () => {
  assert.equal(Rules.damageDrive(dmg({ steering: 39 })).pull, 0, 'green steering does not pull');
  near(Rules.damageDrive(dmg({ steering: 50 })).pull, -0.125);
  near(Rules.damageDrive(dmg({ steering: 100 })).pull, -0.25);
});

test('damageDrive: Brakes à 100 % → freinage −60 % et marche arrière −50 %', () => {
  const d = Rules.damageDrive(dmg({ brakes: 100 }));
  near(d.brake, 0.4); near(d.reverse, 0.5);
});

test('damageDrive: Body ne change rien à la conduite', () => {
  assert.deepEqual(Rules.damageDrive(dmg({ body: 99 })), Rules.damageDrive(dmg()));
});

test('powerCut: seulement en rouge (≥ 75 %), probabilité 0,35 par seconde, coupure de 0,6 s', () => {
  assert.equal(Rules.powerCut(74, 0, 1 / 60), 0);        // jaune : jamais, même avec le tirage le plus bas
  assert.equal(Rules.powerCut(75, 0.005, 1 / 60), 0.6);  // 0,005 < 0,35 / 60
  assert.equal(Rules.powerCut(75, 0.006, 1 / 60), 0);    // 0,006 > 0,35 / 60
});

test('wobble: en rouge, braquage parasite entre −0,5 et +0,5 selon le tirage ; rien avant', () => {
  assert.equal(Rules.wobble(74, 0), 0);
  near(Rules.wobble(80, 0), -0.5);
  near(Rules.wobble(80, 0.5), 0);
  near(Rules.wobble(80, 1), 0.5);
});

test("brakePull: en rouge, freiner tire d'un côté tiré au sort (±0,6) ; rien avant", () => {
  assert.equal(Rules.brakePull(74, 0.2), 0);
  near(Rules.brakePull(90, 0.2), -0.6);
  near(Rules.brakePull(90, 0.7), 0.6);
});

test("damageWarnings: une ligne par Part à ≥ 40 % (sauf Body), le rouge annonce l'effet aléatoire", () => {
  assert.deepEqual(Rules.damageWarnings(dmg({ engine: 39, steering: 39, brakes: 39, body: 90 })), []);
  assert.deepEqual(Rules.damageWarnings(dmg({ engine: 50, steering: 40, brakes: 60 })), [
    { part: 'engine', color: 'yellow', text: 'Vitesse max −20 %' },
    { part: 'steering', color: 'yellow', text: 'La direction tire' },
    { part: 'brakes', color: 'yellow', text: 'Freinage et marche arrière plus faibles' },
  ]);
  assert.deepEqual(Rules.damageWarnings(dmg({ engine: 75, steering: 80, brakes: 99 })), [
    { part: 'engine', color: 'red', text: 'Vitesse max −30 %, coupures' },
    { part: 'steering', color: 'red', text: 'La direction tire et vibre' },
    { part: 'brakes', color: 'red', text: 'Freinage et marche arrière plus faibles, tire au freinage' },
  ]);
});
