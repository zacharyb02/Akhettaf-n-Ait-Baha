const test = require('node:test');
const assert = require('node:assert');
const Rules = require('../rules.js');
const NEW = { engine: 0, steering: 0, brakes: 0, body: 0 };   // taxi neuf (#25)
const TUK = { vehicles: ['tuktuk'], vehicle: 'tuktuk', damage: { tuktuk: NEW } };   // nouveau joueur (#23)
const OLD = { vehicles: ['tuktuk', 'taxi'], vehicle: 'taxi', damage: { tuktuk: NEW, taxi: NEW } };   // sauvegarde d'avant #23

test('readSave: pas de sauvegarde -> Bank, Stars, best Score à 0, aucun Upgrade', () => {
  assert.deepStrictEqual(Rules.readSave(null, null), { bank: 0, stars: 0, upgrades: {}, best: 0, ...TUK });
});

test('readSave: reprend l\'ancien record (clé best) quand il n\'y a pas encore de sauvegarde', () => {
  assert.deepStrictEqual(Rules.readSave(null, '120'), { bank: 0, stars: 0, upgrades: {}, best: 120, ...OLD });
});

test('readSave: relit une sauvegarde complète', () => {
  const raw = '{"bank":300,"stars":2,"upgrades":{"engine":1},"best":150}';
  assert.deepStrictEqual(Rules.readSave(raw, '90'), { bank: 300, stars: 2, upgrades: { engine: 1 }, best: 150, ...OLD });
});

test('readSave: JSON corrompu ou champs invalides -> valeurs par défaut', () => {
  assert.deepStrictEqual(Rules.readSave('{oops', null), { bank: 0, stars: 0, upgrades: {}, best: 0, ...TUK });
  assert.deepStrictEqual(Rules.readSave('{"bank":"x","stars":-3,"upgrades":[1],"best":null}', null),
    { bank: 0, stars: 0, upgrades: {}, best: 0, ...TUK });
  assert.deepStrictEqual(Rules.readSave('null', '40'), { bank: 0, stars: 0, upgrades: {}, best: 40, ...OLD });
});

test('endRun: la Bank gagne 5 % d\'intérêts, le Score met à jour le best Score', () => {
  const save = { bank: 100, stars: 1, upgrades: { engine: 1 }, best: 80 };
  assert.deepStrictEqual(Rules.endRun(save, 50), { bank: 105, stars: 1, upgrades: { engine: 1 }, best: 80 });
  assert.deepStrictEqual(Rules.endRun(save, 95), { bank: 105, stars: 1, upgrades: { engine: 1 }, best: 95 });
  assert.equal(save.best, 80); // la sauvegarde d'origine n'est pas modifiée
});

test('endRun: les intérêts sont arrondis au $ inférieur', () => {
  assert.equal(Rules.endRun({ bank: 19, stars: 0, upgrades: {}, best: 0 }, 0).bank, 19);
  assert.equal(Rules.endRun({ bank: 259, stars: 0, upgrades: {}, best: 0 }, 0).bank, 271);
});
