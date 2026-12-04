const test = require('node:test');
const assert = require('node:assert');
const Rules = require('../rules.js');

// #25 : les Damage ne sont pas réparées en fin de Run
test('carryDamage: le Run suivant garde les Damage, une Part à 100 % repart à 90 %', () => {
  assert.deepStrictEqual(Rules.carryDamage({ engine: 100, steering: 35, brakes: 95, body: 100 }),
    { engine: 90, steering: 35, brakes: 95, body: 90 });
});

test("runEndDamage: l'oued met le moteur à 100 %, il repart à 90 % au Run suivant", () => {
  const d = { engine: 20, steering: 10, brakes: 0, body: 5 };
  const end = Rules.runEndDamage(d, 'water');
  assert.deepStrictEqual(end, { engine: 100, steering: 10, brakes: 0, body: 5 });
  assert.equal(Rules.carryDamage(end).engine, 90);
  assert.equal(d.engine, 20);   // l'état d'origine n'est pas modifié
});

test('runEndDamage: les autres fins de Run ne changent pas les Damage', () => {
  const d = { engine: 20, steering: 100, brakes: 0, body: 5 };
  for (const reason of ['time', 'crash', 'ped']) assert.deepStrictEqual(Rules.runEndDamage(d, reason), d);
});

test('readSave: une ancienne sauvegarde sans Damage -> petit taxi neuf', () => {
  assert.deepStrictEqual(Rules.readSave('{"bank":300,"stars":2,"upgrades":{},"best":150}', null).damage.taxi,
    { engine: 0, steering: 0, brakes: 0, body: 0 });
});

test('readSave: les Damage survivent au rechargement de la page (100 % -> 90 %, valeurs invalides -> 0)', () => {
  const raw = '{"vehicles":["taxi"],"damage":{"taxi":{"engine":100,"steering":42.5,"brakes":"x","body":-3}}}';
  assert.deepStrictEqual(Rules.readSave(raw, null).damage.taxi, { engine: 90, steering: 42.5, brakes: 0, body: 0 });
});
