import assert from 'node:assert/strict';
import test from 'node:test';
import { gainTempHp, poolEnded, sourceAfterEdit } from '../shared/temp-hp.mjs';
import { handleSpellResources, passTime, resourceState } from './spell-resources.mjs';
import { handleStatistics } from './statistics.mjs';
import { scene } from './test-fixtures/scene.mjs';

// Every pool of Temporary Hit Points knows where it comes from (FORM-04). Nothing is
// guessed from the number of points, so equal numbers are never mixed up.
function on(options, work) { const s = scene(options); try { return work(s); } finally { s.db.close(); } }
const wizard = { classId: 'wizard', level: 9, values: { int: 18 }, spells: ['polymorph'] };
const orc = { classId: 'fighter', level: 5, species: 'Ork (Orc)' };
const turnOf = (s, who) => s.edit((b, of) => { b.turn = b.fighters.indexOf(of(who)); });
const change = (s, form = 'black-bear') => { turnOf(s, 'hero'); s.play({ kind: 'cast', slot: 'action', spellId: 'polymorph', source: 'slot', level: 4, targetIds: [s.ids.friend], effectChoice: form, confirmed: true, willing: true }, {}, s.player); };
const back = s => s.act({ kind: 'end-concentration', actorId: s.ids.hero }, s.player);
const card = (s, id = 2) => JSON.parse(s.db.prepare('SELECT data FROM character_statistics WHERE character_id = ?').get(id).data);
const pool = s => [s.fighter('friend').tempHp, s.fighter('friend').tempHpSource?.name];
const own = (s, amount, name = 'Adrenaline Rush') => { s.edit((b, of) => { Object.assign(of('friend'), { tempHp: amount, ...(name && { tempHpSource: { name } }) }); }); };
const hurt = (s, amount) => s.play({ kind: 'resolve', targetId: s.ids.friend, effect: 'damage', amount, damageType: 'ogień', note: 'Ogień' });

test('Pula Polymorph niesie nazwę i id czaru, także na karcie postaci', () => on({ hero: wizard, friend: orc }, s => {
  change(s);
  const [effect] = s.resources('friend').activeEffects;
  const unsealed = ({ seal, ...source }) => source;
  assert.deepEqual([s.fighter('friend').tempHp, unsealed(s.fighter('friend').tempHpSource)], [19, { name: 'Polymorph', effectId: effect.id }]);
  assert.deepEqual([card(s).values.tempHp, unsealed(card(s).tempHpSource)], [19, { name: 'Polymorph', effectId: effect.id }]);
  hurt(s, 4);
  assert.deepEqual([...pool(s), card(s).values.tempHp], [15, 'Polymorph', 15]);
  back(s);
  assert.deepEqual([...pool(s), card(s).values.tempHp, card(s).tempHpSource], [0, undefined, 0, undefined]);
}));

test('Własna pula równa liczbą puli bestii nie znika z końcem czaru', () => on({ hero: wizard, friend: orc }, s => {
  own(s, 19);
  change(s);
  assert.deepEqual(pool(s), [19, 'Adrenaline Rush'], 'równa pula bez warunku końca jest lepsza');
  back(s);
  assert.deepEqual(pool(s), [19, 'Adrenaline Rush']);
}));

test('Większa własna pula zostaje także wtedy, gdy obrażenia zrównają ją z pulą bestii', () => on({ hero: wizard, friend: orc }, s => {
  own(s, 25);
  change(s);
  hurt(s, 6);
  assert.deepEqual(pool(s), [19, 'Adrenaline Rush']);
  back(s);
  assert.deepEqual(pool(s), [19, 'Adrenaline Rush']);
}));

test('Mniejsza własna pula ustępuje i nie wraca po czarze', () => on({ hero: wizard, friend: orc }, s => {
  own(s, 5);
  change(s);
  assert.deepEqual([...pool(s), s.fighter('friend').tempHpChoice], [19, 'Polymorph', undefined]);
  back(s);
  assert.deepEqual(pool(s), [0, undefined]);
}));

test('Większa pula zdobyta w trakcie przemiany zastępuje pulę bestii i zostaje po czarze', () => on({ hero: wizard, friend: orc }, s => {
  change(s);
  hurt(s, 17);
  s.edit((b, of) => { gainTempHp(of('friend'), 8, null, { name: 'Inspiring Leader' }); });
  s.act({ kind: 'condition', actorId: s.ids.ogre, condition: 'prone', enabled: true });
  assert.deepEqual([...pool(s), s.fighter('friend').form.name], [8, 'Inspiring Leader', 'Black Bear']);
  back(s);
  assert.deepEqual(pool(s), [8, 'Inspiring Leader']);
}));

test('Obrażenia zerujące pulę kończą czar i kasują źródło', () => on({ hero: wizard, friend: orc }, s => {
  own(s, 25);
  change(s);
  hurt(s, 30);
  const f = s.fighter('friend');
  assert.deepEqual([f.form, f.tempHp, f.tempHpSource, f.hp, card(s).tempHpSource], [null, 0, undefined, 55, undefined]);
}));

test('Upływ czasu w walce i poza nią zabiera tylko pulę czaru', () => {
  on({ hero: wizard, friend: orc }, s => {
    change(s);
    s.edit(b => { b.round = 700; });
    assert.equal(s.call('next', {}, s.gm).status, 200);
    assert.deepEqual([s.fighter('friend').form, ...pool(s)], [null, 0, undefined]);
  });
  for (const [amount, left] of [[0, 0], [19, 19]]) on({ hero: wizard, friend: orc }, s => {
    if (amount) own(s, amount);
    change(s);
    assert.equal(s.call('end', { discardUnresolved: true }, s.gm).status, 200);
    passTime(s.db, [1, 2], 3600);
    let reply;
    handleSpellResources(s.db, s.other, '/api/characters/2/spell-resources', 'GET', null, (status, data) => { reply = data; });
    assert.equal(reply.spellcasting.shape, undefined);
    assert.deepEqual([card(s).values.tempHp, card(s).tempHpSource?.name], [left, left ? 'Adrenaline Rush' : undefined]);
  });
});

test('Źródło przechodzi z walki na kartę i do następnej walki', () => on({ hero: wizard, friend: orc }, s => {
  turnOf(s, 'friend');
  s.play({ kind: 'adrenaline-rush', slot: 'bonus' }, {}, s.other);
  assert.deepEqual(pool(s), [3, 'Adrenaline Rush']);
  const again = () => {
    assert.equal(s.call('end', { discardUnresolved: true }, s.gm).status, 200);
    const started = s.call('start', { fighters: [{ memberId: 1, initiative: 20 }, { enemyId: 'ogre', initiative: 10 }, { memberId: 2, initiative: 5 }] }, s.gm);
    assert.equal(started.status, 200, started.error);
    for (const f of started.battle.fighters) s.ids[f.characterId === 1 ? 'hero' : f.characterId === 2 ? 'friend' : 'ogre'] = f.id;
  };
  again();
  assert.deepEqual(pool(s), [3, 'Adrenaline Rush']);
  change(s);
  again();
  assert.deepEqual([...pool(s), s.fighter('friend').form.name], [19, 'Polymorph', 'Black Bear']);
  back(s);
  assert.deepEqual(pool(s), [0, undefined]);
}));

test('Ręczna zmiana na karcie: mniejsza liczba to ta sama pula, większa to nowa', () => {
  const before = { values: { tempHp: 19 }, tempHpSource: { name: 'Polymorph', effectId: 'e' } };
  assert.deepEqual([12, 19, 20, 0].map(amount => sourceAfterEdit(before, amount)?.name), ['Polymorph', 'Polymorph', undefined, undefined]);
  on({ hero: wizard, friend: orc }, s => {
    change(s);
    assert.equal(s.call('end', { discardUnresolved: true }, s.gm).status, 200);
    const edit = tempHp => {
      let read, saved;
      handleStatistics(s.db, s.other, '/api/characters/2/statistics', 'GET', {}, (_, data) => { read = data; });
      handleStatistics(s.db, s.other, '/api/characters/2/statistics', 'POST', { ...read.statistics, values: { ...read.statistics.values, tempHp }, expectedRevision: read.revision }, (status, data) => { saved = { status, ...data }; });
      assert.equal(saved.status, 200, saved.error);
    };
    edit(10);
    assert.deepEqual([card(s).values.tempHp, card(s).tempHpSource.name], [10, 'Polymorph']);
    edit(40);
    assert.deepEqual([card(s).values.tempHp, card(s).tempHpSource], [40, undefined]);
  });
});

test('Pula kończy się tylko z efektem, który ją dał', () => {
  assert.equal(poolEnded({ name: 'Polymorph', effectId: 'a' }, [{ id: 'b' }]), true);
  assert.equal(poolEnded({ name: 'Polymorph', effectId: 'a' }, [{ id: 'a' }]), false);
  assert.equal(poolEnded({ name: 'Adrenaline Rush' }, []), false);
  assert.equal(poolEnded(undefined, []), false);
});
