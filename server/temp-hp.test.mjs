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
  for (const amount of [1, 3]) {
    // An equal pool without the end condition is simply better.
    const target = { tempHp: 1, treeGift: { rageId: 'a', maximum: 5 } };
    assert.equal(gainTempHp(target, amount), true);
    assert.deepEqual(target, { tempHp: amount, treeGift: null });
  }
});

test('a choice appears only when neither pool is better in every respect', () => {
  const gift = (rageId, maximum = 9) => ({ sourceId: rageId, rageId, maximum });
  const gain = (tempHp, treeGift, amount, given = null) => { const target = { tempHp, treeGift }; gainTempHp(target, amount, given); return [target.tempHp, target.treeGift?.rageId ?? null, target.tempHpChoice && [target.tempHpChoice.amount, target.tempHpChoice.treeGift?.rageId ?? null]]; };
  // Pools without conditions, zero, and the same gift again: no question.
  assert.deepEqual(gain(5, null, 8), [8, null, undefined]);
  assert.deepEqual(gain(8, null, 5), [8, null, undefined]);
  assert.deepEqual(gain(0, null, 5, gift('a')), [5, 'a', undefined]);
  assert.deepEqual(gain(5, gift('a'), 0), [5, 'a', undefined]);
  assert.deepEqual(gain(3, gift('a'), 7, gift('a')), [7, 'a', undefined]);
  assert.deepEqual(gain(7, gift('a'), 3, gift('a')), [7, 'a', undefined]);
  // A lasting pool at least as large as the gift.
  assert.deepEqual(gain(8, null, 8, gift('a')), [8, null, undefined]);
  assert.deepEqual(gain(8, null, 5, gift('a')), [8, null, undefined]);
  // The larger pool ends sooner: the smaller one stays on offer.
  assert.deepEqual(gain(5, null, 8, gift('a')), [8, 'a', [5, null]]);
  assert.deepEqual(gain(8, gift('a'), 5), [8, 'a', [5, null]]);
  assert.deepEqual(gain(8, gift('a'), 5, gift('b')), [8, 'a', [5, 'b']]);
});

const giftedHero = check => {
  const f = battleFixture({});
  try {
    const { fighters } = f.start().battle;
    const mutate = edit => {
      const battle = JSON.parse(f.db.prepare('SELECT data FROM session_battles').get().data);
      edit(battle.fighters[0], battle.fighters[2], battle);
      f.db.prepare('UPDATE session_battles SET data = ?').run(JSON.stringify(battle));
    };
    // The other character rages on the World Tree and gave the hero 8 temporary Hit Points.
    mutate((hero, other) => {
      Object.assign(other, { rage: { id: 'r', expiresRound: 99 }, rageProfile: { max: 3, damage: 2, worldTree: true } });
      hero.tempHp = 5; hero.treeGift = null;
      gainTempHp(hero, 8, { sourceId: other.id, rageId: 'r', maximum: 8 });
    });
    const saved = () => JSON.parse(f.db.prepare('SELECT data FROM character_statistics WHERE character_id = 1').get().data).values.tempHp;
    check({ ...f, ids: fighters.map(x => x.id), mutate, saved, choose: (user = f.player) => f.call('act', { kind: 'temp-hp-choice', actorId: fighters[0].id }, user) });
  } finally { f.db.close(); }
};

test('the owner may take the smaller lasting pool, once', () => giftedHero(f => {
  assert.equal(f.choose(f.other).status, 409);
  const { battle, error } = f.choose();
  assert.equal(battle?.fighters[0].tempHp, 5, error);
  assert.equal(battle.fighters[0].treeGift, null);
  assert.equal(battle.fighters[0].tempHpChoice, undefined);
  assert.equal(f.saved(), 5);
  assert.equal(f.choose().status, 409);
}));

test('the offer ends with absorbed damage, with the turn and with the Rage of the giver', () => {
  const hero = f => f.call().battle.fighters[0];
  giftedHero(f => {
    f.call('act', { kind: 'resolve', note: 'Trap', targetId: f.ids[0], effect: 'damage', amount: 2, damageType: 'ogień' });
    assert.deepEqual([hero(f).tempHp, hero(f).tempHpChoice], [6, undefined]);
  });
  giftedHero(f => {
    assert.ok(hero(f).tempHpChoice);
    f.call('next', {}, f.player);
    assert.deepEqual([hero(f).tempHp, hero(f).tempHpChoice], [8, undefined]);
  });
  giftedHero(f => {
    f.mutate((_, other) => { other.rage = null; });
    f.call('next', {}, f.player);
    assert.deepEqual([hero(f).tempHp, hero(f).tempHpChoice], [0, undefined]);
  });
});
