const test = require('node:test');
const assert = require('node:assert');
const Rules = require('../rules.js');

const kmh = v => v / 3.6 * Rules.GAME_SPEED;   // km/h de référence -> m/s en jeu (#31)

// gap : jour entre le taxi et l'objet sur le côté (m) ; along : distance au-delà de l'avant/l'arrière du taxi (m, <= 0 : à hauteur)
test('passing 0.5 m from a car at 50 km/h without touching it is a Near miss, paid once the car is behind', () => {
  let s = Rules.nearMiss(null, 0.5, -1, kmh(50), false);
  assert.strictEqual(s, 'close');
  s = Rules.nearMiss(s, 0.6, -0.2, kmh(50), false);
  assert.strictEqual(s, 'close');
  s = Rules.nearMiss(s, 0.6, 0.5, kmh(50), false);
  assert.strictEqual(s, 'pay');
  s = Rules.nearMiss(s, 0.6, 1.5, kmh(50), false);
  assert.strictEqual(s, 'spent');   // payé une seule fois
  s = Rules.nearMiss(s, 0.6, 6, kmh(50), false);
  assert.strictEqual(s, null);      // loin derrière : un prochain passage pourra compter
});

test('touching the car during the pass cancels the Near miss', () => {
  let s = Rules.nearMiss(null, 0.5, -1, kmh(50), false);
  s = Rules.nearMiss(s, 0.5, -0.5, kmh(50), true);
  assert.strictEqual(s, 'spent');
  s = Rules.nearMiss(s, 0.5, 0.5, kmh(50), false);
  assert.strictEqual(s, 'spent');
});

test('too slow or too far is not a Near miss', () => {
  assert.strictEqual(Rules.nearMiss(null, 0.5, -1, kmh(25), false), null);
  assert.strictEqual(Rules.nearMiss(null, 0.5, -1, -kmh(50), false), null);   // en marche arrière non plus
  assert.strictEqual(Rules.nearMiss(null, 2, -1, kmh(50), false), null);
  assert.strictEqual(Rules.nearMiss(null, 0.5, 1, kmh(50), false), null);     // pas encore à hauteur
});

test('the Near miss Tip bonus grows with speed: 1 $ per 10 km/h', () => {
  assert.strictEqual(Rules.nearMissTip(kmh(50)), 5);
  assert.strictEqual(Rules.nearMissTip(17 * Rules.GAME_SPEED), 6);   // vitesse max (~61 km/h)
});
