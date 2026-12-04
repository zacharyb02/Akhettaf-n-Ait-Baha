const test = require('node:test');
const assert = require('node:assert');
const Rules = require('../rules.js');

test('without the nav Upgrade, only the target dot: no GPS route, no arrow', () => {
  assert.deepStrictEqual(Rules.navAids(undefined), { route: false, arrow: false });
  assert.deepStrictEqual(Rules.navAids(0), { route: false, arrow: false });
});

test('GPS (nav level 1) draws the route on the minimap, still no arrow', () => {
  assert.deepStrictEqual(Rules.navAids(1), { route: true, arrow: false });
});

test('Flèche (nav level 2) adds the 3D arrow above the taxi', () => {
  assert.deepStrictEqual(Rules.navAids(2), { route: true, arrow: true });
});
