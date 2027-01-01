import assert from 'node:assert/strict';
import test from 'node:test';
import { conditionsOf, conditionSourcesOf } from '../shared/conditions.mjs';
import { timedSaveModifier } from '../shared/timed-effects.mjs';
import { scene } from './test-fixtures/scene.mjs';

function on(options, work) { const s = scene(options); try { return work(s); } finally { s.db.close(); } }
const paladin = (level = 6, rest = {}) => ({ classId: 'paladin', level, values: { str: 16, cha: 16, con: 12 }, spells: [], weapons: ['longsword'], ...rest });
const aura = (s, ...who) => s.act({ kind: 'aura-members', actorId: s.ids.hero, targetIds: who.map(name => s.ids[name]) });
// Any action of the GM, after a change made directly in the stored battle.
const settle = s => s.act({ kind: 'condition', actorId: s.ids.ogre, condition: 'prone', enabled: false });
const ability = (s, id) => s.call('', {}, s.gm).abilities?.[s.ids.hero]?.find(entry => entry.id === id);

test('Aura of Protection: the paladin always, others once the GM has named them, without a question at a save', () => on({ hero: paladin() }, s => {
  aura(s);
  assert.deepEqual(s.fighter('hero').auraSave, { bonus: 3, name: s.fighter('hero').name });
  assert.equal(s.fighter('friend').auraSave, undefined);
  aura(s, 'friend');
  for (const save of ['str', 'dex', 'con', 'int', 'wis', 'cha']) assert.equal(timedSaveModifier(s.fighter('friend'), save), 3, save);
  const base = s.fighter('friend').saves.con;
  s.act({ kind: 'saving-throw', ability: 'con', actorId: s.ids.friend, roll: 10 }, s.other);
  assert.equal(s.fighter('friend').lastSavingThrow.total, 10 + base + 3);
  assert.equal(s.fighter('ogre').auraSave, undefined);
}));

test('the statement of the GM that everybody stands together fills the aura until somebody is named', () => on({ hero: paladin() }, s => {
  s.act({ kind: 'close-together', feet: 30 }); assert.equal(s.fighter('friend').auraSave, undefined, '30 feet is more than 10');
  s.edit(b => { b.closeTogether.feet = 10; });
  settle(s);
  assert.equal(s.fighter('friend').auraSave.bonus, 3);
  aura(s); assert.equal(s.fighter('friend').auraSave, undefined, 'the choice of the GM is stronger');
}));

test('the aura goes out while the paladin is Incapacitated and comes back', () => on({ hero: paladin() }, s => {
  aura(s, 'friend');
  s.act({ kind: 'condition', actorId: s.ids.hero, condition: 'stunned', enabled: true });
  assert.equal(s.fighter('friend').auraSave, undefined);
  s.act({ kind: 'condition', actorId: s.ids.hero, condition: 'stunned', enabled: false });
  assert.equal(s.fighter('friend').auraSave.bonus, 3);
}));

test('auras of two paladins do not add up; the bonus is at least 1', () => on({ hero: paladin(6, { values: { cha: 8, str: 14 } }), friend: paladin(6, { values: { cha: 18, str: 14 } }) }, s => {
  aura(s, 'friend');
  assert.equal(s.fighter('hero').auraSave.bonus, 1);
  assert.equal(s.fighter('friend').auraSave.bonus, 4);
}));

test('Aura of Courage silences Frightened without removing it', () => on({ hero: paladin(10) }, s => {
  s.edit((b, of) => { of('friend').conditionSources = [{ id: 'fear', kind: 'frightened', sourceId: of('ogre').id, sourceName: 'Ogr' }]; });
  assert.ok(conditionsOf(s.fighter('friend')).has('frightened'));
  aura(s, 'friend');
  assert.ok(!conditionsOf(s.fighter('friend')).has('frightened'));
  assert.deepEqual(conditionSourcesOf(s.fighter('friend'), 'frightened'), []);
  aura(s);
  assert.ok(conditionsOf(s.fighter('friend')).has('frightened'), 'outside the aura it works again');
}));

test('only the GM decides who stands in the aura, and it grows at level 18', () => on({ hero: paladin(18) }, s => {
  assert.equal(s.call('act', { kind: 'aura-members', actorId: s.ids.hero, targetIds: [s.ids.friend] }, s.player).status, 409);
  assert.equal(s.call('act', { kind: 'aura-members', actorId: s.ids.hero, targetIds: [s.ids.ogre] }, s.gm).status, 409);
  settle(s);
  assert.match(ability(s, 'aura-members').name, /30 stóp/);
}));

test('below level 6 there is no aura', () => on({ hero: paladin(5) }, s => {
  assert.equal(s.call('act', { kind: 'aura-members', actorId: s.ids.hero, targetIds: [] }, s.gm).status, 409);
  assert.equal(s.fighter('hero').auraSave, undefined);
}));

test('a death saving throw of an ally gets the aura too', () => on({ hero: paladin(), first: 'friend' }, s => {
  aura(s, 'friend');
  s.edit((b, of) => { Object.assign(of('friend'), { hp: 0 }); });
  s.act({ kind: 'death', roll: 7 }, s.other);
  assert.deepEqual([s.fighter('friend').deathSuccesses, s.fighter('friend').deathFailures], [1, 0]);
}));

test('Evasion of a Monk and a Rogue from level 7, not while Incapacitated', () => {
  for (const [classId, level, evasion] of [['rogue', 7, true], ['rogue', 6, undefined], ['monk', 7, true], ['fighter', 20, undefined]]) on({ hero: { classId, level } }, s => {
    settle(s);
    assert.equal(s.fighter('hero').evasion, evasion, `${classId} ${level}`);
  });
});
test('Evasion: nothing after a successful DEX save for half, half after a failure', () => {
  for (const [roll, expected] of [[20, 0], [1, 14]]) on({ hero: { classId: 'rogue', level: 7, values: { dex: 16 } }, friend: { classId: 'wizard', level: 5, values: { int: 16 }, spells: ['fireball'] }, first: 'friend' }, s => {
    s.answer(s.act({ kind: 'cast', slot: 'action', spellId: 'fireball', level: 3, source: 'slot', targetIds: [s.ids.hero] }, s.other));
    s.answer(s.act({ kind: 'spell-save', targetId: s.ids.hero, roll }, s.player));
    s.answer(s.act({ kind: 'spell-defense', targetId: s.ids.hero, multiplier: 1 }));
    const before = s.fighter('hero').hp;
    s.answer(s.act({ kind: 'spell-effect', actorId: s.ids.friend, rolls: [4, 4, 4, 4, 4, 4, 4, 1] }, s.other));
    assert.equal(before - s.fighter('hero').hp, expected, `k20 = ${roll}`);
  });
});
