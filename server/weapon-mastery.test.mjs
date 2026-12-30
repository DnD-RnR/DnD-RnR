import { test } from 'node:test';
import assert from 'node:assert/strict';
import { battleFixture } from './test-fixtures/battle.mjs';
import { handleStatistics } from './statistics.mjs';
import { resourceState, saveResources } from './spell-resources.mjs';
import { weaponMasteryChoicesValid, weaponMasteryCount, weaponMasteryEligible, weapons } from '../shared/weapon-mastery.mjs';
import options from '../shared/character-options.json' with { type: 'json' };

const paladin = 'Paladyn (Paladin)', ranger = 'Łowca (Ranger)', rogue = 'Łotrzyk (Rogue)';
const barbarian = 'Barbarzyńca (Barbarian)', fighter = 'Wojownik (Fighter)';

function character(name, choices) {
  const fixture = battleFixture({});
  const { db, player } = fixture;
  db.prepare('UPDATE characters SET class = ? WHERE id = 1').run(name);
  const data = () => JSON.parse(db.prepare('SELECT data FROM character_statistics WHERE character_id = 1').get().data);
  const store = weaponMastery => { const stats = data(); stats.choices = { ...stats.choices, weaponMastery }; db.prepare('UPDATE character_statistics SET data = ? WHERE character_id = 1').run(JSON.stringify(stats)); };
  if (choices) store(choices);
  const choose = weaponMastery => {
    let result;
    handleStatistics(db, player, '/api/characters/1/choices', 'POST', { weaponMastery, fightingStyle: '' }, (status, body) => { result = { status, ...body }; });
    return result;
  };
  let rests = 0;
  const longRest = () => saveResources(db, 1, { ...resourceState(db, 1), lastLongRest: ++rests });
  return { ...fixture, choose, longRest, saved: () => data().choices.weaponMastery };
}

test('the number of known masteries follows the class table for all twelve classes', () => {
  const expected = { [barbarian]: [2, 3, 4, 4], [fighter]: [3, 4, 5, 6], [paladin]: [2, 2, 2, 2], [ranger]: [2, 2, 2, 2], [rogue]: [2, 2, 2, 2] };
  assert.equal(options.classes.length, 12);
  for (const { name } of options.classes) {
    assert.deepEqual([1, 4, 10, 16].map(level => weaponMasteryCount({ class: name, level })), expected[name] ?? [0, 0, 0, 0], name);
  }
});

test('only weapons the class is proficient with can be chosen', () => {
  const eligible = name => weapons.filter(weapon => weaponMasteryEligible({ class: name }, weapon)).map(weapon => weapon.id);
  for (const name of [fighter, paladin, ranger]) assert.equal(eligible(name).length, weapons.length);
  assert.ok(eligible(barbarian).every(id => weapons.find(weapon => weapon.id === id).type !== 'dystansowa'));
  assert.ok(eligible(barbarian).includes('longsword'));
  for (const id of ['dagger', 'shortbow', 'rapier', 'shortsword', 'scimitar', 'whip', 'hand-crossbow']) assert.ok(eligible(rogue).includes(id), id);
  for (const id of ['longsword', 'greatsword', 'longbow', 'heavy-crossbow']) assert.ok(!eligible(rogue).includes(id), id);
  const valid = values => weaponMasteryChoicesValid({ class: rogue, level: 5 }, values);
  assert.ok(valid([]));
  assert.ok(valid(['dagger', 'rapier']));
  for (const values of [['longsword'], ['dagger', 'dagger'], ['dagger', 'rapier', 'whip'], ['unknown'], [null], null, 'dagger']) assert.ok(!valid(values), JSON.stringify(values));
  assert.ok(!weaponMasteryChoicesValid({ class: 'Bard', level: 20 }, ['dagger']));
});

test('an existing Paladin, Ranger or Rogue may fill empty choices and later change both, once per Long Rest', () => {
  for (const name of [paladin, ranger, rogue]) {
    const f = character(name);
    try {
      assert.equal(f.choose(['dagger']).status, 200, name);
      assert.equal(f.choose(['dagger', 'shortsword']).status, 200);
      assert.match(f.choose(['rapier', 'shortbow']).error, /raz po każdym długim odpoczynku/);
      f.longRest();
      assert.equal(f.choose(['rapier', 'shortbow']).status, 200);
      assert.equal(f.choose(['dagger', 'shortbow']).status, 400);
      assert.deepEqual(f.saved(), ['rapier', 'shortbow']);
      f.longRest();
      assert.equal(f.choose(['dagger', 'shortbow']).status, 200);
    } finally { f.db.close(); }
  }
});

test('Barbarian and Fighter change one mastery per Long Rest', () => {
  for (const name of [barbarian, fighter]) {
    const f = character(name, ['dagger', 'longsword']);
    try {
      assert.equal(f.choose(['dagger', 'mace']).status, 400, name);
      f.longRest();
      assert.equal(f.choose(['spear', 'mace']).status, 400);
      assert.equal(f.choose(['dagger', 'mace']).status, 200);
      assert.match(f.choose(['dagger', 'spear']).error, /jedną broń/);
    } finally { f.db.close(); }
  }
});

test('a chosen mastery works in combat for the added classes and an unchosen one does not', () => {
  for (const name of [paladin, ranger, rogue]) for (const chosen of [false, true]) {
    const f = character(name, chosen ? ['dagger'] : []);
    try {
      f.db.exec(`UPDATE characters SET level = 1 WHERE id = 1; UPDATE character_items SET weapon_id = 'shortsword' WHERE id = 1;
        INSERT INTO character_items (id,character_id,name,quantity,slot,equipped,weapon_id) VALUES (3,1,'Dagger',1,'off-hand',1,'dagger')`);
      const targetId = f.start().battle.fighters[1].id;
      const attack = { kind: 'attack', slot: 'action', targetId, roll: 1 };
      assert.equal(f.call('act', { ...attack, attackId: '1' }, f.player).status, 200);
      assert.equal(f.call('act', { ...attack, attackId: '3' }, f.player).status, chosen ? 200 : 409, name);
    } finally { f.db.close(); }
  }
});
