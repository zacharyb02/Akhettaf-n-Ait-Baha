const test = require('node:test');
const assert = require('node:assert');
const Rules = require('../rules.js');

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≉ ${b}`);

test('TIERS: temps alloué et Fare de chaque Tier (#10, #26)', () => {
  assert.deepEqual(Rules.TIERS, {
    green: { time: 1.25, fare: 1 },
    yellow: { time: 1.0, fare: 1.5 },
    red: { time: 0.9, fare: 2.5 },
    shiny: { time: 0.75, fare: 10 },
  });
});

test('tierOdds: fixes pour tout le Run, 33 % green / yellow / red et 1 % shiny (#26)', () => {
  const o = Rules.tierOdds();
  near(o.green, 0.33); near(o.yellow, 0.33); near(o.red, 0.33); near(o.shiny, 0.01);
});

test('tierOdds: la Radio (Dispatch) multiplie la chance de shiny, au détriment du green', () => {
  const radio = Rules.tierOdds(2);
  near(radio.shiny, 0.02);
  near(radio.green, 0.32);
  near(radio.red, 0.33);
});

test('rollTier: le tirage r ∈ [0, 1) tombe dans shiny, red, yellow puis green', () => {
  assert.equal(Rules.rollTier(0), 'shiny');
  assert.equal(Rules.rollTier(0.011), 'red');
  assert.equal(Rules.rollTier(0.35), 'yellow');
  assert.equal(Rules.rollTier(0.999), 'green');
});

test('rollTier: plus de shiny avec la Radio', () => {
  assert.equal(Rules.rollTier(0.015), 'red');
  assert.equal(Rules.rollTier(0.015, 2), 'shiny');
});
