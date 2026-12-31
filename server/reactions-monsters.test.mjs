import assert from 'node:assert/strict';
import test from 'node:test';
import { scene } from './test-fixtures/scene.mjs';

function on(options, work) { const s = scene(options); try { return work(s); } finally { s.db.close(); } }
const names = played => played.options.map(option => option.id);
// The hero strikes with the sword: STR +3 and proficiency +3.
const swing = (s, roll, plan = {}, extra = {}) => s.play({ kind: 'attack', slot: 'action', targetId: s.ids.ogre, attackId: '1', roll, roll2: 1, attackRange: 'melee', ...extra }, plan, s.player);

test('Parry of a monster: its own bonus, one melee hit and one reaction', () => on({ foe: 'srd521-knight' }, s => {
  const knight = s.fighter('ogre');
  let played = swing(s, knight.ac - 6 + 1, { use: { ogre: { 'monster-armor': {} } } });
  assert.equal(played.battle.pending, null, 'a hit by 1 became a miss');
  assert.equal(s.fighter('ogre').reaction, 'Parry');
  played = swing(s, 19);
  assert.ok(!names(played).includes('monster-armor'), 'the reaction is used up');
}));

test('Parry of a monster is not shown when it cannot help, nor against a ranged attack', () => on({ foe: 'srd521-knight' }, s => {
  const played = swing(s, 19);
  assert.ok(!names(played).includes('monster-armor'), '25 against 18 + 2');
}));

test('Riposte of a Pirate Captain: a miss lets it strike back in the same reaction', () => on({ foe: 'srd521-pirate-captain' }, s => {
  const { ac } = s.fighter('ogre');
  const { asked } = swing(s, ac - 6, { use: { ogre: { 'monster-armor': {} } }, forms: { attack: q => ({ action: { attackId: q.attackIds[0], roll: 18, roll2: 18 } }) } });
  const attack = asked.find(q => q.kind === 'attack');
  assert.equal(attack.attackIds.length, 1, 'only the Rapier');
  assert.ok(s.fighter('hero').damageTaken > 0);
}));

test('Shield Guardian: +5 AC for the wearer until its next turn', () => on({ foe: 'srd521-shield-guardian', foes: 2 }, s => {
  const played = s.play({ kind: 'attack', slot: 'action', targetId: s.ids.ogre2, attackId: '1', roll: 8, roll2: 1, attackRange: 'melee' }, { use: { ogre: { 'monster-protection': {} } } }, s.player);
  assert.equal(played.battle.pending, null, '14 against 12 + 5');
  assert.equal(s.fighter('ogre2').marks[0].ac, 5);
  s.answer(s.call('next', {}, s.player));
  assert.equal(s.fighter('ogre2').marks, undefined);
}));

test('Unnerving Gaze: a failure frightens for this turn, a success makes immune', () => on({ foe: 'srd521-chain-devil' }, s => {
  const gaze = { use: { ogre: { 'monster-gaze': {} } } };
  s.answer(s.call('next', {}, s.player));
  s.answer(s.call('next'), { ...gaze, forms: { save: () => ({ action: { roll: 2, roll2: 2 } }) } });
  assert.equal(s.fighter('friend').marks[0].condition, 'frightened');
  s.answer(s.call('next', {}, s.other), { ...gaze });
  assert.equal(s.fighter('friend').marks, undefined, 'over with the turn');
  assert.equal(s.fighter('ogre').reaction, 'Unnerving Gaze', 'one reaction until its own turn');
}));

test('Deflect Missile: physical damage of a ranged hit, redirected when nothing is left', () => on({ hero: { weapons: ['shortbow'] }, foe: 'srd521-stone-giant' }, s => {
  swing(s, 19, {}, { attackId: s.fighter('hero').attacks.find(attack => attack.id !== 'unarmed').id, attackRange: 'ranged' });
  const before = s.fighter('hero').hp;
  const { asked } = s.damage({ use: { ogre: { 'monster-deflect': {}, redirect: { target: s.ids.hero } } }, forms: { save: () => ({ action: { roll: 1, roll2: 1 } }) } }, undefined, s.player);
  assert.equal(s.fighter('ogre').damageTaken, 0);
  assert.ok(asked.some(q => q.title.includes('spadły do 0')));
  assert.ok(s.fighter('hero').hp < before);
}));

test('Marilith has a reaction on every turn; the GM can give one back by hand', () => on({ foe: 'srd521-marilith' }, s => {
  s.edit((b, f) => { f('ogre').reaction = 'Parry'; f('hero').reaction = 'Shield'; });
  s.answer(s.call('next', {}, s.player));
  assert.equal(s.fighter('ogre').reaction, '');
  assert.equal(s.fighter('hero').reaction, 'Shield');
  assert.equal(s.call('act', { kind: 'restore-reaction', fighterId: s.ids.hero }, s.player).status, 409);
  s.act({ kind: 'restore-reaction', fighterId: s.ids.hero });
  assert.equal(s.fighter('hero').reaction, '');
}));

test('Protections that need no reaction: Dreadful Strikes ward, Beguiling Defenses and the immunities of a card', () => {
  const frightened = (options, condition = 'frightened') => on(options, s => s.call('act', { kind: 'condition-source', targetId: s.ids.hero, sourceId: s.ids.ogre, condition, enabled: true, confirmed: true }));
  assert.equal(frightened({ hero: { classId: 'warlock', subclass: 'Archfey Patron', level: 10 } }, 'charmed').status, 409);
  assert.equal(frightened({ hero: { classId: 'warlock', subclass: 'Archfey Patron', level: 10 } }).error, frightened({}).error, 'immune only to Charmed');
  on({ hero: { classId: 'ranger', subclass: 'Fey Wanderer', level: 7 } }, s => assert.equal(s.fighter('hero').mindWard, true));
});
