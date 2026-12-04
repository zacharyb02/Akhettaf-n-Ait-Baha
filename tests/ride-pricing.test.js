const test = require('node:test');
const assert = require('node:assert');
const Rules = require('../rules.js');

const G = Rules.GAME_SPEED;   // #31 : vitesses du jeu × GAME_SPEED

test('rideTime: distance par les rues à 10,5 m/s × GAME_SPEED + 2 s par virage ÷ GAME_SPEED, sans plafond (#26, #31)', () => {
  assert.ok(Math.abs(Rules.rideTime(420, 3) - 46 / G) < 1e-9);   // tout le temps alloué ÷ GAME_SPEED, virages compris
  assert.ok(Math.abs(Rules.rideTime(2100 * G, 0) - 200) < 1e-9);
});

test('rideTime: une course est GAME_SPEED fois plus courte en secondes (#31)', () => {
  assert.equal(Rules.GAME_SPEED, 1.25);
  assert.equal(Rules.rideTime(2100, 0), 160);
});

test('rideTime: multiplié par le facteur de Tier et le resserrement du Run', () => {
  assert.ok(Math.abs(Rules.rideTime(420, 3, 0.75, 0.9) - 46 / G * 0.675) < 1e-9);
});

test('fare: 10 $ + 0,08 $ par mètre de rue + 1 $ par virage, arrondi', () => {
  assert.equal(Rules.fare(0, 0), 10);
  assert.equal(Rules.fare(500, 0), 50);
  assert.equal(Rules.fare(500, 3), 53);
  assert.equal(Rules.fare(106, 0), 18); // 18,48 -> 18
});

test('fare: multipliée par le facteur d\'argent du Tier', () => {
  assert.equal(Rules.fare(500, 2, 1.5), 78);
});

test('tip: jusqu\'à 50 % du Fare, proportionnel au remplissage de la barre de temps à la dépose', () => {
  assert.equal(Rules.tip(40, 30, 30), 20);
  assert.equal(Rules.tip(40, 15, 30), 10);
  assert.equal(Rules.tip(40, 0, 30), 0);
});

test('tip: le confort divise la part vidée de la barre (elle se vide moins vite)', () => {
  assert.equal(Rules.tip(40, 15, 30, 2), 15);
});

test('runTightening: rien pendant les 5 premières courses, puis −1 % par course, plancher 70 %', () => {
  assert.equal(Rules.runTightening(0), 1);
  assert.equal(Rules.runTightening(5), 1);
  assert.equal(Rules.runTightening(6), 0.99);
  assert.equal(Rules.runTightening(15), 0.9);
  assert.equal(Rules.runTightening(35), 0.7);
  assert.equal(Rules.runTightening(200), 0.7);
});

// cap : 0 = +z, π/2 = +x (comme taxi.heading)
test('headingBonus: taxi already facing the first leg of the route, no bonus', () => {
  assert.equal(Rules.headingBonus(0, 0), 0);
  assert.equal(Rules.headingBonus(0.1, 2 * Math.PI - 0.1), 0);   // 11° across the 0/2π seam
  assert.equal(Rules.headingBonus(0, Math.PI / 4 - 0.01), 0);
});

test('headingBonus: taxi sideways to the first leg (45° to 135°), +3 s ÷ GAME_SPEED', () => {
  assert.equal(Rules.headingBonus(0, Math.PI / 2) * Rules.GAME_SPEED, 3);
  assert.equal(Rules.headingBonus(Math.PI / 2, -Math.PI / 4 + 0.01) * Rules.GAME_SPEED, 3);   // 135° minus a hair
  assert.equal(Rules.headingBonus(0, -Math.PI / 4 - 0.01) * Rules.GAME_SPEED, 3);        // turning left or right counts the same
});

test('headingBonus: taxi facing the opposite way (more than 135°), +6 s ÷ GAME_SPEED', () => {
  assert.equal(Rules.headingBonus(0, Math.PI) * Rules.GAME_SPEED, 6);
  assert.equal(Rules.headingBonus(Math.PI / 2, -Math.PI / 4 - 0.01) * Rules.GAME_SPEED, 6);   // 135° plus a hair
  assert.equal(Rules.headingBonus(3, -3), 0);   // 3 and −3 rad are only 16° apart across ±π
});
