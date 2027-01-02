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

// Who is asked about again, as the GM sees it.
const due = s => ability(s, 'aura-members').due ?? '';
const saved = (s, who) => s.fighter(who).auraSave?.bonus;
const three = { hero: paladin(), friend: { classId: 'fighter', level: 5 } };
// A second ally, who stays where it stands.
const withAlly = s => { s.edit((b, of) => { const { characterId, ...copy } = structuredClone(of('friend')); b.fighters.push({ ...copy, id: 'ally', name: 'Sojusznik', ownerId: of('friend').ownerId }); }); s.ids.ally = 'ally'; };
const forget = s => s.act({ kind: 'aura-members', actorId: s.ids.hero, targetIds: [s.ids.friend, 'ally'] });
const step = (s, who, user) => s.play({ kind: 'move', feet: 5, mode: 'walk' }, {}, user);

test('a move of an ally ends only what was known about that ally', () => on({ ...three, first: 'friend' }, s => {
  withAlly(s); forget(s);
  assert.deepEqual([saved(s, 'friend'), saved(s, 'ally')], [3, 3]); assert.equal(due(s), '');
  step(s, 'friend', s.other);
  assert.equal(saved(s, 'friend'), undefined, 'nobody knows where it stands now');
  assert.equal(saved(s, 'ally'), 3, 'this one has not moved');
  assert.ok(due(s).includes(s.fighter('friend').name) && !due(s).includes('Sojusznik'), due(s));
  forget(s); assert.equal(saved(s, 'friend'), 3); assert.equal(due(s), '');
}));
test('a move of the paladin ends what was known about everybody', () => on(three, s => {
  withAlly(s); forget(s);
  step(s, 'hero', s.player);
  assert.deepEqual([saved(s, 'hero'), saved(s, 'friend'), saved(s, 'ally')], [3, undefined, undefined]);
  assert.match(due(s), /Sojusznik/);
}));
test('whoever the GM has left outside is not asked about until a move; then the GM hears about it too', () => on({ ...three, first: 'friend' }, s => {
  aura(s); assert.equal(due(s), '');
  step(s, 'friend', s.other);
  assert.ok(due(s).includes(s.fighter('friend').name));
}));
test('a push, a pull, a teleport and a move reported by the GM end it too', () => {
  const ways = {
    'a push reported by the GM': s => s.act({ kind: 'event-report', event: 'moved', moverIds: [s.ids.friend], source: 'forced' }),
    'entering a reach': s => s.play({ kind: 'event-report', event: 'enter-reach', moverId: s.ids.friend, reactorIds: [s.ids.ogre], source: 'forced' }),
    'a ruling of the GM': s => s.act({ kind: 'resolve', note: 'Podmuch', targetId: s.ids.friend, effect: 'none', moved: true }),
    'a fall': s => s.play({ kind: 'fall-start', targetIds: [s.ids.friend] }),
  };
  for (const [name, way] of Object.entries(ways)) on(three, s => {
    withAlly(s); forget(s); way(s);
    assert.deepEqual([saved(s, 'friend'), saved(s, 'ally')], [undefined, 3], name);
  });
  on(three, s => { forgetless(s); s.act({ kind: 'resolve', note: 'Nic', targetId: s.ids.friend, effect: 'none' }); assert.equal(saved(s, 'friend'), 3, 'a ruling without a move changes nothing'); });
  function forgetless(s) { aura(s, 'friend'); }
  assert.equal(on(three, s => s.call('act', { kind: 'event-report', event: 'moved', moverIds: [s.ids.friend] }, s.player)).status, 409);
});
test('spells and abilities that teleport end it: Misty Step, Moonlight Step and its companion', () => {
  const wizard = { classId: 'wizard', level: 5, values: { int: 16 }, spells: ['misty-step'] };
  on({ hero: paladin(), friend: wizard, first: 'friend' }, s => {
    aura(s, 'friend');
    s.play({ kind: 'cast', slot: 'bonus', spellId: 'misty-step', level: 2, source: 'slot', targetIds: [] }, {}, s.other);
    assert.equal(saved(s, 'friend'), undefined, 'Misty Step');
  });
  const moon = { classId: 'druid', subclass: 'Circle of the Moon', level: 14, values: { wis: 16 }, spells: [] };
  on({ hero: paladin(), friend: moon, first: 'friend' }, s => {
    aura(s, 'friend');
    s.play({ kind: 'moonlight-step', confirmed: true }, {}, s.other);
    assert.equal(saved(s, 'friend'), undefined, 'Moonlight Step');
  });
  on({ hero: moon, friend: paladin() }, s => {
    s.act({ kind: 'aura-members', actorId: s.ids.friend, targetIds: [s.ids.hero] });
    assert.equal(saved(s, 'hero'), 3);
    s.play({ kind: 'moonlight-step', confirmed: true, targetId: s.ids.friend, confirmedCompanion: true }, {}, s.player);
    assert.equal(saved(s, 'hero'), undefined, 'both have moved');
  });
});
test('Thorn Whip and Repelling Blast move the target only when the caster says so', () => {
  const casts = [[{ classId: 'druid', level: 5, values: { wis: 18 }, selections: { cantrips: ['thorn-whip'] }, spells: [] }, 'thorn-whip'],
    [{ classId: 'warlock', level: 2, values: { cha: 18 }, traits: { invocations: ['repelling-blast:eldritch-blast', 'pact-of-the-blade', 'armor-of-shadows'] }, selections: { cantrips: ['eldritch-blast'] }, spells: [] }, 'eldritch-blast']];
  for (const [hero, spellId] of casts) for (const shiftTarget of [true, false]) on({ hero }, s => {
    const before = s.fighter('ogre').place ?? 0;
    s.answer(s.act({ kind: 'cast', slot: 'action', spellId, source: 'cantrip', level: 0, targetIds: [s.ids.ogre] }, s.player));
    s.play({ kind: 'spell-attack', roll: 19, attackRange: 'auto' }, {}, s.player);
    s.answer(s.act({ kind: 'spell-defense', targetId: s.ids.ogre, multiplier: 1 }));
    const { sides, dice } = s.raw().pending.spec, effect = { kind: 'spell-effect', rolls: Array(dice).fill(Math.min(3, sides)), hexRolls: [] };
    if (shiftTarget) {
      s.edit((b, of) => { of('ogre').size = 'Huge'; });
      assert.equal(s.call('act', { ...effect, shiftTarget, confirmedSize: true }, s.player).status, 409, 'Huge stays where it is');
      s.edit((b, of) => { of('ogre').size = 'Large'; });
    }
    s.play({ ...effect, ...(shiftTarget && { shiftTarget, confirmedSize: true }) }, {}, s.player);
    assert.equal((s.fighter('ogre').place ?? 0) > before, shiftTarget, spellId);
  });
});
test('a newer statement that everybody stands together counts for an aura that reaches so far', () => on({ hero: paladin(18) }, s => {
  aura(s); assert.equal(saved(s, 'friend'), undefined);
  s.act({ kind: 'close-together', feet: 30 }); assert.equal(saved(s, 'friend'), 3);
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
