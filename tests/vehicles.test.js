const test = require('node:test');
const assert = require('node:assert');
const Rules = require('../rules.js');
const NEW = { engine: 0, steering: 0, brakes: 0, body: 0 };

// #23 : Vehicles vendus au Garage, gardés pour toujours
test('catalogue: 11 Vehicles, the tuk-tuk is free, prices from the issue', () => {
  const price = Object.fromEntries(Object.entries(Rules.VEHICLES).map(([id, v]) => [id, v.price]));
  assert.deepStrictEqual(price, { tuktuk: 0, taxi: 1500, grandTaxi: 4000, donkey: 300, moped: 800, camel: 2000,
    minibus: 5000, iceCream: 3000, ambulance: 6000, rally: 8000, trolley: 50 });
  assert.ok(Rules.VEHICLES.rally.stars > 0);
});

test('readSave: a new player owns and drives the tuk-tuk, brand new', () => {
  const s = Rules.readSave(null, null);
  assert.deepStrictEqual([s.vehicles, s.vehicle, s.damage], [['tuktuk'], 'tuktuk', { tuktuk: NEW }]);
});

test('readSave: an old save with progress also owns the petit taxi, driven, with the old Damage', () => {
  const s = Rules.readSave('{"bank":300,"upgrades":{},"best":0,"damage":{"engine":100,"steering":20}}', null);
  assert.deepStrictEqual([s.vehicles, s.vehicle, s.damage],
    [['tuktuk', 'taxi'], 'taxi', { tuktuk: NEW, taxi: { engine: 90, steering: 20, brakes: 0, body: 0 } }]);
  assert.deepStrictEqual(Rules.readSave(null, '120').vehicles, ['tuktuk', 'taxi']);   // ancien record seul
});

test("readSave: keeps owned Vehicles and each one's Damage, drops unknown ones", () => {
  const raw = JSON.stringify({ vehicles: ['tuktuk', 'camel', 'spaceship'], vehicle: 'camel',
    damage: { tuktuk: { engine: 30 }, camel: { body: 100 }, spaceship: { body: 5 } } });
  const s = Rules.readSave(raw, null);
  assert.deepStrictEqual([s.vehicles, s.vehicle, s.damage],
    [['tuktuk', 'camel'], 'camel', { tuktuk: { ...NEW, engine: 30 }, camel: { ...NEW, body: 90 } }]);
  assert.strictEqual(Rules.readSave('{"vehicles":["tuktuk"],"vehicle":"rally"}', null).vehicle, 'tuktuk');   // pas à soi
});

test('buyVehicle: paid with cash first, then the Bank; it is driven next, brand new', () => {
  const save = Rules.readSave(null, null);
  const r = Rules.buyVehicle({ ...save, bank: 2000 }, 'taxi', 600);
  assert.deepStrictEqual([r.cash, r.save.bank, r.save.vehicles, r.save.vehicle, r.save.damage.taxi],
    [0, 1100, ['tuktuk', 'taxi'], 'taxi', NEW]);
});

test('buyVehicle: refused when already owned, too expensive, unknown, or without the Stars', () => {
  const save = { ...Rules.readSave(null, null), bank: 9000, stars: 3 };
  assert.strictEqual(Rules.buyVehicle(save, 'tuktuk', 0), null);
  assert.strictEqual(Rules.buyVehicle({ ...save, bank: 100 }, 'camel', 50), null);
  assert.strictEqual(Rules.buyVehicle(save, 'spaceship', 0), null);
  assert.strictEqual(Rules.buyVehicle(save, 'rally', 0), null);
  assert.strictEqual(Rules.buyVehicle({ ...save, stars: 10 }, 'rally', 0).save.stars, 10);   // Stars requises, pas dépensées
});

test('vehicleEffects: Upgrades stack on the Vehicle stats; the Seats Upgrade stops at the Vehicle max', () => {
  const tuk = Rules.vehicleEffects({ engine: 3, body: 3, seats: 2 }, 'tuktuk');
  assert.strictEqual(tuk.speed, 0.8 * 1.25);
  assert.strictEqual(tuk.damage, 1.2 * 0.5);
  assert.strictEqual(tuk.seats, 2);
  assert.strictEqual(Rules.vehicleEffects({}, 'minibus').seats, 1);
  assert.strictEqual(Rules.vehicleEffects({ seats: 2 }, 'moped').seats, 1);   // 1 place : ni Group ni Carpool
  assert.strictEqual(Rules.vehicleEffects({ tires: 3 }, 'rally').grip, 1.25 * 1.3);
  assert.deepStrictEqual(Rules.vehicleEffects({}, 'taxi'), { ...Rules.upgradeEffects({}), tip: 1, fare: 1,
    tilt: false, noEngine: false, offroad: 0, balk: false, spit: false, jingle: false, siren: false });
});

test('vehicleEffects: twists of the ice cream van, the trolley and the donkey cart', () => {
  assert.strictEqual(Rules.vehicleEffects({}, 'iceCream').tip, 1.3);
  assert.strictEqual(Rules.vehicleEffects({}, 'trolley').fare, 1.5);
  const d = Rules.vehicleEffects({}, 'donkey');
  assert.ok(d.noEngine && d.offroad && d.balk);
  assert.strictEqual(Rules.vehicleEffects({}, 'spaceship').speed, 0.8);   // sauvegarde abîmée : tuk-tuk
});

test('hit: a Vehicle without Engine never damages it, even in the oued', () => {
  assert.deepStrictEqual(Rules.hit(NEW, 'front', 40 * Rules.GAME_SPEED, 1, true), { ...NEW, body: 12.5 });
  assert.strictEqual(Rules.runEndDamage(NEW, 'water', true).engine, 0);
  assert.strictEqual(Rules.runEndDamage(NEW, 'water').engine, 100);
});

test('horn: the ambulance siren always counts as the Klaxon fou', () => {
  assert.strictEqual(Rules.horn(0, true).fou, true);
  assert.strictEqual(Rules.horn(0, false).fou, false);
});

test('balk: the donkey refuses to move for 2 s, about once every 25 s', () => {
  assert.strictEqual(Rules.balk(0.0001, 1 / 60), 2);
  assert.strictEqual(Rules.balk(0.5, 1 / 60), 0);
});

test('dropPay: Vehicle multipliers apply to the Fare and to the whole Tip, Near miss included', () => {
  const plain = Rules.vehicleEffects({}, 'taxi');
  assert.deepStrictEqual(Rules.dropPay(40, 0, 10, 10, plain, 3), { fare: 40, tip: 23 });   // 20 $ barre pleine + 3 $ Near miss
  assert.deepStrictEqual(Rules.dropPay(40, 1, 10, 10, plain), { fare: 60, tip: 30 });       // Carpool +50 %
  const ice = Rules.vehicleEffects({}, 'iceCream');
  assert.deepStrictEqual(Rules.dropPay(40, 0, 10, 10, ice, 10), { fare: 40, tip: 39 });     // (20 + 10) × 1,3
  const trolley = Rules.vehicleEffects({}, 'trolley');
  assert.deepStrictEqual(Rules.dropPay(40, 0, 0, 10, trolley, 0), { fare: 60, tip: 0 });    // Fare × 1,5, barre vide
});

test('driveVehicle: switches to an owned Vehicle, keeping every Damage; refuses one not owned', () => {
  const save = { ...Rules.readSave(null), vehicles: ['tuktuk', 'camel'], damage: { tuktuk: { engine: 30 }, camel: { engine: 5 } } };
  const s = Rules.driveVehicle(save, 'camel');
  assert.strictEqual(s.vehicle, 'camel');
  assert.deepStrictEqual(s.damage, save.damage);
  assert.strictEqual(save.vehicle, 'tuktuk');   // sauvegarde d'origine intacte
  assert.strictEqual(Rules.driveVehicle(save, 'rally'), null);
});

test('topSpeed: off-road is slow, except the camel (full road speed) and the donkey (0.75 of its road speed)', () => {
  const taxi = Rules.vehicleEffects({}, 'taxi'), camel = Rules.vehicleEffects({}, 'camel'), donkey = Rules.vehicleEffects({}, 'donkey');
  assert.strictEqual(Rules.topSpeed(20, 7, 1, false, taxi), 20);     // route principale
  assert.strictEqual(Rules.topSpeed(20, 7, 0.75, true, taxi), 15);   // piste
  assert.strictEqual(Rules.topSpeed(20, 7, null, true, taxi), 7);    // sable
  assert.strictEqual(Rules.topSpeed(20, 7, 0.75, true, camel), 20);  // le revêtement ne compte pas
  assert.strictEqual(Rules.topSpeed(20, 7, null, true, camel), 20);
  assert.strictEqual(Rules.topSpeed(20, 7, 0.75, true, donkey), 20);
  assert.strictEqual(Rules.topSpeed(20, 7, null, true, donkey), 15);
  const tires = Rules.vehicleEffects({ tires: 3 }, 'taxi');          // Pneus : × 1,25 sur piste et dans le sable
  assert.strictEqual(Rules.topSpeed(20, 8, null, true, tires), 10);
  assert.strictEqual(Rules.topSpeed(20, 8, 0.8, true, tires), 20);
});
