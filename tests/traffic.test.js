const test = require('node:test');
const assert = require('node:assert');
const Rules = require('../rules.js');

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≈ ${b}`);

test('extents: obstacle aligned with the car keeps its width across and length along', () => {
  const [across, along] = Rules.extents(1, 2.2, 0);
  near(across, 1); near(along, 2.2);
});

test('extents: taxi stopped across the lane is as wide as it is long', () => {
  const [across, along] = Rules.extents(1, 2.2, Math.PI / 2);
  near(across, 2.2); near(along, 1);
});

test('extents: diagonal obstacle is wider than either side', () => {
  const [across] = Rules.extents(1, 2.2, Math.PI / 4);
  assert.ok(across > 2.2);
});
