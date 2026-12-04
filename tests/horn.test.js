const test = require('node:test');
const assert = require('node:assert');
const Rules = require('../rules.js');

test('the Horn is free: without any Upgrade it has a 15 s cooldown and reaches cars at 25 m, pedestrians at 20 m', () => {
  const h = Rules.horn(Rules.readSave(null, null).upgrades.horn);
  assert.deepStrictEqual([h.cooldown, h.aura, h.cars, h.peds, h.fou], [15, 0, 25, 20, false]);
});

test('Klaxon fou (250 $): 5 s cooldown, a 2.5 s clear aura, cars at 40 m, pedestrians at 35 m', () => {
  assert.deepStrictEqual(Rules.UPGRADES.horn.levels, [{ name: 'Klaxon fou', cost: 250 }]);
  const s = { bank: 1000, stars: 0, upgrades: {}, best: 0 };
  const h = Rules.horn(Rules.buyUpgrade(s, 'horn', 1000).save.upgrades.horn);
  assert.deepStrictEqual([h.cooldown, h.aura, h.cars, h.peds, h.fou], [5, 2.5, 40, 35, true]);
});

test('the ambulance siren always gives the Klaxon fou aura', () => {
  assert.strictEqual(Rules.horn(0, true).aura, 2.5);
});

test('a save that owned the old Klaxon Upgrade gets Klaxon fou', () => {
  const save = Rules.readSave('{"upgrades":{"horn":1}}', null);
  assert.strictEqual(Rules.horn(save.upgrades.horn).fou, true);
});

test('a corrupted horn level falls back to a sane Horn', () => {
  assert.strictEqual(Rules.horn('x').cooldown, 15);
  assert.strictEqual(Rules.horn(-3).cooldown, 15);
  assert.strictEqual(Rules.horn(9).cooldown, 5);
});

// cap 0 = le taxi regarde vers +z
test('the Horn reaches what is ahead within range', () => {
  assert.strictEqual(Rules.hornAhead(0, 20, 0, 25), true);
  assert.strictEqual(Rules.hornAhead(5, 20, 0, 25), true);
});

test('the Horn ignores what is behind, beside or out of range', () => {
  assert.strictEqual(Rules.hornAhead(0, -10, 0, 25), false);
  assert.strictEqual(Rules.hornAhead(10, 1, 0, 25), false);
  assert.strictEqual(Rules.hornAhead(0, 26, 0, 25), false);
});

test('"ahead" follows the taxi heading', () => {
  assert.strictEqual(Rules.hornAhead(20, 0, Math.PI / 2, 25), true);
  assert.strictEqual(Rules.hornAhead(0, 20, Math.PI / 2, 25), false);
});

const pullOver = (rate, secs) => {
  let side = 0;
  for (let t = 0; t < secs - 1e-9; t += 1 / 60) side = Rules.yieldSide(side, 1, 1 / 60, rate);
  return side;
};
test('with the free Horn a car pulls over slowly, in about 1.5 s', () => {
  const rate = Rules.horn(0).rate;
  assert.ok(pullOver(rate, 1) < 0.85, 'still moving after 1 s');
  assert.ok(pullOver(rate, 1.5) > 0.88, 'pulled over after 1.5 s');
});

test('with Klaxon fou a car pulls over fast, in about 0.4 s', () => {
  const rate = Rules.horn(1).rate;
  assert.ok(pullOver(rate, 0.4) > 0.88);
  const side = Rules.yieldSide(0, 1, 0.5, rate);   // one long frame: never past the target
  assert.ok(side > 0.9 && side <= 1, side);
});

test('a car back in traffic returns to the middle of its lane', () => {
  let side = 1;
  for (let t = 0; t < 3; t += 1 / 60) side = Rules.yieldSide(side, 0, 1 / 60, Rules.horn(0).rate);
  assert.ok(side < 0.05, side);
});

// Géométrie : décalage du centre de la voiture depuis l'axe de la route, positif = à droite de son sens de marche.
// Rues ouvertes aux voitures : 6 m (living_street, la plus étroite) à 10 m ; trottoir de 2 m max à partir de w/2 + 0,2 m.
// Voitures : demi-largeur 0,84 (citadine) à 0,93 m (fourgon) ; taxi : 0,85 m (boîtes), 1 m au plus (modèle GLB).
const CAR = [0.84, 0.93], TAXI = [0.85, 1], WIDTHS = [6, 7, 9, 10];

test('a car in traffic drives in the middle of its lane', () => {
  assert.strictEqual(Rules.laneOffset(6, 0, 0.9, 0.85), 1.5);
});

test('a pulled-over car is at least half on the sidewalk, but not past it', () => {
  for (const w of WIDTHS) for (const c of CAR) for (const t of TAXI) {
    const o = Rules.laneOffset(w, 1, c, t);
    assert.ok(o >= w / 2, `w ${w}: centre ${o} on the curb or beyond`);
    assert.ok(o + c <= w / 2 + 0.2 + 2, `w ${w}: outer edge ${o + c} still on the sidewalk`);
  }
});

test('a car pulled over ahead in the taxi lane leaves room for the taxi to drive straight past', () => {
  for (const w of WIDTHS) for (const c of CAR) for (const t of TAXI) {
    const inner = Rules.laneOffset(w, 1, c, t) - c, taxiRight = w / 4 + t;   // taxi au milieu de la même voie
    assert.ok(inner - taxiRight >= 0.2, `w ${w}, car ${c}, taxi ${t}: gap ${inner - taxiRight}`);
  }
});

test('an oncoming car pulled over leaves the taxi room, whether it drives in its lane or in the middle of the street', () => {
  for (const w of WIDTHS) for (const c of CAR) for (const t of TAXI) {
    const inner = -(Rules.laneOffset(w, 1, c, t) - c);   // vu du taxi : la voiture d'en face se range à gauche
    assert.ok(w / 4 - t - inner >= 0.2 && -t - inner >= 0.2, `w ${w}`);
  }
});

test('Klaxon fou can send a car to the other edge, away from a taxi passing on its curb side', () => {
  for (const w of WIDTHS) for (const c of CAR) for (const t of TAXI)
    assert.ok(Math.abs(Rules.laneOffset(w, -1, c, t) + Rules.laneOffset(w, 1, c, t)) < 1e-9);
  const half = Rules.laneOffset(6, -0.5, 0.9, 0.85);   // en route vers l'autre bord
  assert.ok(half < 1.5 && half > -Rules.laneOffset(6, 1, 0.9, 0.85));
});

// Klaxon fou (#33) : pendant l'aura, tout ce qui est à portée autour du taxi (devant, à côté, derrière) s'écarte
test('the Klaxon fou aura reaches all around the taxi, not just ahead', () => {
  assert.strictEqual(Rules.hornAround(0, -30, 40), true);   // derrière
  assert.strictEqual(Rules.hornAround(30, 0, 40), true);    // à côté
  assert.strictEqual(Rules.hornAround(0, 39, 40), true);
  assert.strictEqual(Rules.hornAround(30, 30, 40), false);  // 42 m
});

// trajectoire prévue : segment du taxi à sa position dans 1,5 s ; cap +z (fx 0, fz 1), 10 m/s -> segment de z 0 à 15
const near = (a, b) => Math.abs(a - b) < 1e-9;
test('predicted path: a point on the path is at distance 0, reached at the time the taxi gets there', () => {
  const p = Rules.pathDist(0, 10, 0, 1, 10);
  assert.ok(near(p.d, 0) && near(p.t, 1), JSON.stringify(p));
});

test('predicted path: beside the path the distance is lateral and signed by side', () => {
  const r = Rules.pathDist(3, 5, 0, 1, 10), l = Rules.pathDist(-3, 5, 0, 1, 10);
  assert.ok(near(r.d, 3) && near(l.d, 3) && r.lat > 0 && l.lat < 0 && near(r.t, 0.5));
});

test('predicted path ends 1.5 s ahead and starts at the taxi: beyond or behind is measured from the ends', () => {
  assert.ok(near(Rules.pathDist(0, 30, 0, 1, 10).d, 15));
  assert.ok(near(Rules.pathDist(0, -5, 0, 1, 10).d, 5));
  assert.ok(near(Rules.pathDist(4, 0, 0, 1, 0).d, 4), 'stopped taxi: just its position');
});

test('predicted path follows heading and reverse', () => {
  assert.ok(near(Rules.pathDist(10, 0, 1, 0, 10).d, 0));        // cap +x
  assert.ok(near(Rules.pathDist(0, -6, 0, 1, -4).d, 0));        // marche arrière à 4 m/s : z de 0 à -6
});

// côté d'esquive : -1 ou +1, d'après la distance à la trajectoire du point d'arrivée de chaque côté (-Infinity : impossible)
test('a dodger goes to whichever side ends farther from the taxi path', () => {
  assert.strictEqual(Rules.dodgeSide(1, 5, 0), 1);
  assert.strictEqual(Rules.dodgeSide(5, 1, 0), -1);
  assert.strictEqual(Rules.dodgeSide(3, 3, 0), 1, 'tie: the curb side (+1)');
});

test('a dodger keeps its side unless the other is clearly better, and never picks an impossible side', () => {
  assert.strictEqual(Rules.dodgeSide(3, 3.3, -1), -1);
  assert.strictEqual(Rules.dodgeSide(3, 4, -1), 1);
  assert.strictEqual(Rules.dodgeSide(-Infinity, 0.2, -1), 1);
});

// voiture dans l'aura : gapNow / gapTarget = distance à la trajectoire maintenant / une fois rangée, need = distance
// pour que les deux ne se touchent pas, eta = secondes avant que le taxi passe au plus près
test('a car already out of the taxi path does not have to stop', () => {
  assert.strictEqual(Rules.carMustStop(4, 4, 2.5, 0.2), false);
});

test('a car in the path steers out if it has the time and the room', () => {
  assert.strictEqual(Rules.carMustStop(0.5, 3.5, 2.5, 1.2), false);
});

test('a car in the path brakes to a stop if the taxi arrives before it can clear, or if neither side clears', () => {
  assert.strictEqual(Rules.carMustStop(0.5, 3.5, 2.5, 0.3), true);
  assert.strictEqual(Rules.carMustStop(0.5, 1, 2.5, 1.2), true);
});

// piéton sur une traversée (u de 0 à len, lat : décalage signé par rapport à la trajectoire du taxi) : -1 vers le bout 0, +1 vers le bout len
test('a pedestrian on a crossing runs to the nearest side when the taxi path does not cut the crossing', () => {
  assert.strictEqual(Rules.crossingEscape(2, 8, 5, 3, 11), -1);
  assert.strictEqual(Rules.crossingEscape(6, 8, 9, 3, 11), 1);
});

test('a pedestrian on a crossing never runs across the taxi path, even to a nearer side', () => {
  assert.strictEqual(Rules.crossingEscape(3, 8, 1, -2, 6), 1);     // trajectoire à u = 2 : le bout 0, plus proche, est de l'autre côté
  assert.strictEqual(Rules.crossingEscape(6, 8, -1, -7, 1), -1);   // trajectoire à u = 7
});
