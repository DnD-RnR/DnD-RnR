import { test } from 'node:test';
import assert from 'node:assert/strict';
import { battleFixture } from './test-fixtures/battle.mjs';
import { finishRest, handleSpellResources, resourceState } from './spell-resources.mjs';

function using(check, { level = 10, wis = 14, className = 'Łowca (Ranger)' } = {}) {
  const f = battleFixture({});
  f.db.prepare('UPDATE characters SET class = ?, level = ? WHERE id = 1').run(className, level);
  f.db.prepare("UPDATE character_statistics SET data = json_set(data, '$.values.wis', ?, '$.values.tempHp', 0) WHERE character_id = 1").run(wis);
  const outside = (roll, user = f.player) => { let result; handleSpellResources(f.db, user, '/api/characters/1/spell-resources', 'POST', { kind: 'species-outside', ability: 'ranger-tireless', roll, version: resourceState(f.db, 1).version }, (status, data) => { result = { status, ...data }; }); return result; };
  const temp = () => JSON.parse(f.db.prepare('SELECT data FROM character_statistics WHERE character_id = 1').get().data).values.tempHp;
  try { check({ ...f, outside, temp }); } finally { f.db.close(); }
}

test('Tireless gives 1d8 + Wisdom temporary Hit Points, Wisdom times per Long Rest, and never adds pools up', () => using(({ db, outside, temp, other }) => {
  for (const roll of [0, 9, 1.5, '4']) assert.equal(outside(roll).status, 409);
  assert.equal(outside(4, other).status, 404);
  assert.equal(outside(5).status, 200);
  assert.equal(temp(), 7);
  const second = outside(1);
  assert.deepEqual([second.status, temp(), second.spellcasting.tireless], [200, 7, { bonus: 2, max: 2, remaining: 0 }]);
  assert.match(outside(8).error, /niedostępne/);
  finishRest(db, 1, 'short');
  assert.match(outside(8).error, /niedostępne/);
  finishRest(db, 1, 'long');
  assert.equal(outside(8).status, 200);
  assert.equal(temp(), 10);
}));

test('Tireless works at least once, gives at least 1 and belongs to Rangers from level 10', () => {
  using(({ outside, temp }) => { assert.equal(outside(1).status, 200); assert.equal(temp(), 1); assert.equal(outside(8).status, 409); }, { wis: 6 });
  using(({ outside }) => assert.match(outside(8).error, /Mądrość/), { wis: null });
  using(({ outside }) => assert.equal(outside(8).status, 409), { level: 9 });
  using(({ outside }) => assert.equal(outside(8).status, 409), { className: 'Druid' });
});

test('in combat Tireless takes the action of the Ranger’s own turn', () => using(({ call, start, player, other, temp }) => {
  const [hero] = start().battle.fighters;
  const use = user => call('act', { kind: 'ranger-tireless', actorId: hero.id, roll: 6 }, user);
  assert.equal(use(other).status, 409);
  const used = use(player);
  assert.equal(used.status, 200, used.error);
  assert.deepEqual([used.battle.fighters[0].tempHp, used.battle.fighters[0].action, temp()], [8, 'Tireless', 8]);
  assert.equal(use(player).status, 409);
}));
