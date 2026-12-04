const test = require('node:test');
const assert = require('node:assert');
const Rules = require('../rules.js');

const G = Rules.GAME_SPEED;   // #31 : seuils de vitesse × GAME_SPEED

test("pedHit: en marche avant au-dessus de 15 km/h × GAME_SPEED, c'est la fin de la partie", () => {
  assert.equal(Rules.pedHit(4.2 * G), 'gameOver');  // 15,1 km/h × G
  assert.equal(Rules.pedHit(17 * G), 'gameOver');
});

test('pedHit: sous 15 km/h × GAME_SPEED ou en marche arrière, petit choc (−5 $)', () => {
  assert.equal(Rules.pedHit(4.1 * G), 'bump');   // 14,8 km/h × G
  assert.equal(Rules.pedHit(-6 * G), 'bump');    // marche arrière à fond
  assert.equal(Rules.pedHit(1.4 * G), null);     // sous 1,5 m/s × G : rien
  assert.equal(Rules.pedHit(1.6 * G), 'bump');
});

test('mayStartCrossing: le taxi doit être au-delà de sa distance de freinage + 1,5 s', () => {
  // 17 m/s, freinage 26 m/s² : 17²/52 = 5,56 m + 17 × 1,5 = 25,5 m -> 31,06 m
  assert.equal(Rules.mayStartCrossing(31, 17, 26), false);
  assert.equal(Rules.mayStartCrossing(31.2, 17, 26), true);
  // marche arrière : même règle avec la vitesse absolue (6 m/s -> 0,69 + 9 = 9,69 m)
  assert.equal(Rules.mayStartCrossing(9.5, -6, 26), false);
  assert.equal(Rules.mayStartCrossing(9.8, -6, 26), true);
});

test('spawnAllowed: jamais à moins de 60 m du taxi ni dans le champ de la caméra', () => {
  assert.equal(Rules.spawnAllowed(59, false), false);
  assert.equal(Rules.spawnAllowed(60, false), true);
  assert.equal(Rules.spawnAllowed(150, true), false);
});

test('pedHit: au pas (<= 1,5 m/s), aucun effet', () => {
  assert.strictEqual(Rules.pedHit(1), null);
  assert.strictEqual(Rules.pedHit(-1.5), null);
});
