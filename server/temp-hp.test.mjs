import { test } from 'node:test';
import assert from 'node:assert/strict';
import { battleFixture } from './test-fixtures/battle.mjs';
import { handleSpellResources, resourceState } from './spell-resources.mjs';
import { gainTempHp } from '../shared/temp-hp.mjs';

const orc = tempHp => {
  const f = battleFixture({});
  f.db.prepare('UPDATE characters SET species = ? WHERE id = 1').run('Ork (Orc)');
  f.db.prepare("UPDATE character_statistics SET data = json_set(data, '$.values.tempHp', ?) WHERE character_id = 1").run(tempHp);
  const saved = () => JSON.parse(f.db.prepare('SELECT data FROM character_statistics WHERE character_id = 1').get().data).values.tempHp;
  return { ...f, saved };
};

test('Adrenaline Rush keeps a larger pool of temporary Hit Points and never adds pools up', () => {
  // Proficiency Bonus at level 5 is 3.
  for (const [before, after] of [[20, 20], [3, 3], [2, 3], [0, 3], [null, 3]]) {
    for (const kind of ['adrenaline-rush', 'species-adrenaline']) {
      const f = orc(before);
      try {
        const hero = f.start().battle.fighters[0];
        const used = f.call('act', { kind, slot: 'bonus', actorId: hero.id }, f.player);
        assert.equal(used.status, 200, used.error);
        const [now] = used.battle.fighters;
        assert.equal(now.tempHp, after, `${kind}: ${before}`);
        assert.equal(now.hp, hero.hp);
        assert.equal(now.extraMove, hero.speed);
        assert.equal(f.saved(), after);
        assert.equal(resourceState(f.db, 1).adrenalineRushUses, 2);
        assert.equal(f.call('act', { kind, slot: 'bonus', actorId: hero.id }, f.player).status, 409);
      } finally { f.db.close(); }
    }
  }
});

test('Adrenaline Rush outside combat follows the same rule', () => {
  for (const [before, after] of [[20, 20], [null, 3]]) {
    const f = orc(before);
    try {
      const use = () => {
        let result;
        handleSpellResources(f.db, f.player, '/api/characters/1/spell-resources', 'POST', { kind: 'species-outside', ability: 'species-adrenaline', version: resourceState(f.db, 1).version }, (status, data) => { result = { status, ...data }; });
        return result;
      };
      const result = use();
      assert.equal(result.status, 200, result.error);
      assert.equal(f.saved(), after);
      use(); use();
      assert.equal(resourceState(f.db, 1).adrenalineRushUses, 0);
      assert.notEqual(use().status, 200);
    } finally { f.db.close(); }
  }
});

test('a new pool replaces the World Tree gift together with its end condition', () => {
  const target = { tempHp: 1, treeGift: { maximum: 5 } };
  assert.equal(gainTempHp(target, 1), false);
  assert.ok(target.treeGift);
  assert.equal(gainTempHp(target, 3), true);
  assert.deepEqual(target, { tempHp: 3, treeGift: null });
});
