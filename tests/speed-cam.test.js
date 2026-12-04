const test = require('node:test');
const assert = require('node:assert');
const Rules = require('../rules.js');

const GS = Rules.GAME_SPEED;

test('below 20 km/h the camera does not change: FOV 65°, no drop, no streaks', () => {
  assert.deepStrictEqual(Rules.speedCam(0), { fov: 65, drop: 0, streaks: 0 });
  assert.deepStrictEqual(Rules.speedCam(20 / 3.6 * GS), { fov: 65, drop: 0, streaks: 0 });
});

test('at top speed the FOV widens to 77°, the camera drops 0.8 m and streaks are full', () => {
  assert.deepStrictEqual(Rules.speedCam(17 * GS), { fov: 77, drop: 0.8, streaks: 1 });
  assert.deepStrictEqual(Rules.speedCam(25 * GS), { fov: 77, drop: 0.8, streaks: 1 });   // plafonné (pente, Upgrade Moteur)
});

test('in between it grows linearly, and reversing counts like going forward', () => {
  const v = (20 / 3.6 + (17 - 20 / 3.6) / 2) * GS, c = Rules.speedCam(-v);
  assert.ok(Math.abs(c.fov - 71) < 1e-9);
  assert.ok(Math.abs(c.drop - 0.4) < 1e-9);
  assert.ok(Math.abs(c.streaks - 0.5) < 1e-9);
});
