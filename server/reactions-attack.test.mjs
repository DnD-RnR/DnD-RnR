import assert from 'node:assert/strict';
import test from 'node:test';
import { scene } from './test-fixtures/scene.mjs';

const wizard = { classId: 'wizard', level: 9, values: { int: 18 }, spells: ['shield', 'counterspell'] };
const names = options => options.map(option => `${option.by}:${option.id}`);

test('Shield is offered only when it can stop the hit, shows the chance and costs one slot', () => {
  const s = scene({ hero: wizard, first: 'ogre' });
  // KP 15; the ogre rolls d20 + 6.
  let hit = s.strike('hero', { use: { hero: { shield: {} } } }, { roll: 12 });
  assert.deepEqual(names(hit.options), ['hero:shield']);
  assert.equal(hit.options[0].chance, 100);
  assert.match(hit.options[0].cost, /miejsce/);
  assert.equal(hit.battle.pending, null, 'the hit became a miss');
  assert.equal(s.fighter('hero').ac, 20);
  assert.equal(s.resources('hero').spent.reduce((a, n) => a + n), 1);
  assert.match(s.fighter('hero').reaction, /Shield/);
  s.db.close();
  for (const roll of [20, 19]) {
    const other = scene({ hero: wizard, first: 'ogre' });
    hit = other.strike('hero', {}, { roll });
    assert.deepEqual(hit.options, [], 'a critical hit or a high total cannot be stopped');
    assert.equal(hit.battle.pending.kind, 'damage');
    other.db.close();
  }
});

test('Shield passed changes nothing, and the GM may pass for an absent player but not cast for them', () => {
  const s = scene({ hero: wizard, first: 'ogre' });
  const asked = s.act({ kind: 'attack', slot: 'action', targetId: s.ids.hero, roll: 12, attackRange: 'melee', attack: { id: 'club', name: 'Maczuga', bonus: 6, dice: 1, sides: 8, damageBonus: 0, type: 'obuchowe' } });
  const { flow } = asked.battle, [question] = flow.questions;
  assert.equal(flow.canUndo, false, 'the attack has been made; only a request can be undone');
  const answer = body => s.call('act', { kind: 'flow-answer', flowId: flow.id, key: question.key, ...body });
  assert.equal(answer({ option: 'shield', values: {} }).status, 409, 'the GM does not spend a player’s slot');
  assert.equal(answer({ pass: true }).status, 409, 'a present player decides alone');
  s.db.exec('DELETE FROM session_participants WHERE member_id = 1');
  const passed = answer({ pass: true });
  assert.equal(passed.status, 200, passed.error);
  assert.equal(passed.battle.pending.kind, 'damage');
  assert.match(passed.battle.log.join('\n'), /MG rozstrzyga za gracza: Hero/);
  assert.equal(s.resources('hero').spent[0], 0);
  s.db.close();
});

test('a player sees only their own question and never the AC of a monster', () => {
  const s = scene({ hero: { classId: 'bard', subclass: 'College of Lore', level: 5, values: { cha: 16 } }, friend: { classId: 'fighter' }, first: 'ogre' });
  s.act({ kind: 'attack', slot: 'action', targetId: s.ids.friend, roll: 12, attackRange: 'melee', attack: { id: 'club', name: 'Maczuga', bonus: 6, dice: 1, sides: 8, damageBonus: 0, type: 'obuchowe' } });
  const mine = s.call('', {}, s.player).battle, theirs = s.call('', {}, s.other).battle;
  assert.equal(mine.flow.questions.length, 1);
  assert.equal(mine.flow.questions[0].mine, true);
  assert.deepEqual(theirs.flow.questions, []);
  assert.deepEqual(theirs.flow.waitingFor, ['Hero']);
  for (const view of [mine, theirs]) for (const key of ['events', 'facts', 'postponed']) assert.equal(view[key], undefined);
  assert.equal(JSON.stringify(theirs.flow).includes('unit'), false);
  assert.equal(s.call('act', { kind: 'flow-answer', flowId: mine.flow.id, key: mine.flow.questions[0].key, pass: true }, s.other).status, 409);
  s.db.close();
});

test('Cutting Words: a real chance, one die of Bardic Inspiration, and the second offer after the damage', () => {
  const hero = { classId: 'bard', subclass: 'College of Lore', level: 5, values: { cha: 16 } };
  let s = scene({ hero, first: 'ogre' });
  // Total 18 against 15: d8 has to show at least 4.
  let hit = s.strike('friend', { use: { hero: { 'cutting-words': {} } }, dice: () => [5] }, { roll: 12 });
  assert.equal(hit.options[0].chance, 63);
  assert.equal(hit.battle.pending, null);
  assert.equal(s.resources('hero').bardicSpent, 1);
  assert.ok(hit.asked.some(q => q.kind === 'facts'), 'the GM confirms 60 feet and sight');
  s.db.close();
  s = scene({ hero, first: 'ogre' });
  hit = s.strike('friend', {}, { roll: 12 });
  const hurt = s.damage({ use: { hero: { 'cutting-words-damage': {} } }, dice: () => [5] });
  assert.equal(s.fighter('friend').lastDamage.amount, 12 - 5);
  assert.equal(hurt.battle.pending, null);
  s.db.close();
  // The GM says it is too far: nothing is spent.
  s = scene({ hero, first: 'ogre' });
  hit = s.strike('friend', { use: { hero: { 'cutting-words': {} } }, facts: false }, { roll: 12 });
  assert.equal(hit.battle.pending.kind, 'damage');
  assert.equal(s.resources('hero').bardicSpent ?? 0, 0);
  assert.equal(s.fighter('hero').reaction, '');
  s.db.close();
});

test('two defenders who can stop a hit only together are both asked', () => {
  const s = scene({ hero: { classId: 'paladin', subclass: 'Oath of Glory', level: 15, values: { cha: 16 } }, friend: { classId: 'bard', subclass: 'College of Lore', level: 3, values: { cha: 14 } }, first: 'ogre' });
  // 22 against 15 needs 8: +3 and up to d6.
  const hit = s.strike('hero', { use: { hero: { 'glorious-defense': {} }, friend: { 'cutting-words': {} } }, dice: () => [6] }, { roll: 16 });
  assert.deepEqual(names(hit.options).slice(0, 2).sort(), ['friend:cutting-words', 'hero:glorious-defense']);
  assert.equal(hit.battle.pending, null);
  s.db.close();
});

test('Defensive Duelist needs a Finesse weapon and a melee attack, and stays until the next own turn', () => {
  const hero = { feats: ['Defensive Duelist'], weapons: ['rapier'], values: { dex: 16 } };
  let s = scene({ hero, first: 'ogre' });
  let hit = s.strike('hero', { use: { hero: { 'defensive-duelist': {} } } }, { roll: 11 });
  assert.equal(hit.battle.pending, null);
  assert.deepEqual(s.fighter('hero').marks.map(mark => [mark.kind, mark.ac, mark.meleeOnly]), [['armor', 3, true]]);
  s.call('next');
  assert.equal(s.fighter('hero').marks, undefined);
  s.db.close();
  s = scene({ hero, first: 'ogre' });
  assert.deepEqual(s.strike('hero', {}, { roll: 11, ranged: true }).options, []);
  s.db.close();
  s = scene({ hero: { ...hero, weapons: ['longsword'] }, first: 'ogre' });
  assert.deepEqual(s.strike('hero', {}, { roll: 11 }).options, []);
  s.db.close();
});

test('Combat Inspiration: the holder decides; the die is lost also when the attack still hits', () => {
  const inspired = { bardicInspiration: { die: 8, expiresAt: Date.now() + 3600000, combat: true } };
  let s = scene({ hero: { resources: inspired }, first: 'ogre' });
  let hit = s.strike('hero', { use: { hero: { 'combat-inspiration-defense': {} } }, dice: () => [1] }, { roll: 12 });
  assert.equal(hit.battle.pending.kind, 'damage');
  assert.equal(s.resources('hero').bardicInspiration, undefined);
  s.db.close();
  s = scene({ hero: { resources: inspired } });
  hit = s.play({ kind: 'attack', slot: 'action', attackId: '1', targetId: s.ids.ogre, roll: 15 }, { use: { hero: { 'combat-inspiration-offense': {} } } }, s.player);
  assert.equal(hit.battle.pending.bonusDice[0].sides, 8);
  s.damage({}, () => 4, s.player);
  assert.equal(s.fighter('ogre').lastDamage.amount, 4 + 3 + 4);
  assert.equal(s.fighter('hero').reaction, '', 'Offense takes no reaction');
  s.db.close();
  // An ordinary die of Bardic Inspiration does neither.
  s = scene({ hero: { resources: { bardicInspiration: { ...inspired.bardicInspiration, combat: false } } }, first: 'ogre' });
  assert.deepEqual(s.strike('hero', {}, { roll: 12 }).options, []);
  s.db.close();
});

test('Illusory Self turns even a critical hit into a miss and can be bought back with a slot of level 2 or higher', () => {
  const s = scene({ hero: { classId: 'wizard', subclass: 'Illusionist', level: 10, values: { int: 18 } }, first: 'ogre' });
  let hit = s.strike('hero', { use: { hero: { 'illusory-self': {} } } }, { roll: 20 });
  assert.equal(hit.battle.pending, null);
  assert.equal(s.resources('hero').pools['illusory-self'], 1);
  s.edit((b, at) => { at('hero').reaction = ''; Object.assign(at('ogre'), { action: '', attacksLeft: 0 }); });
  hit = s.strike('hero', { use: { hero: { 'illusory-self': {} } } }, { roll: 20 });
  assert.equal(hit.options[0].fields[0].value, 'slot:2', 'the lowest slot is proposed');
  assert.equal(hit.battle.pending, null);
  assert.equal(s.resources('hero').spent[1], 1);
  assert.equal(s.raw().slotCasters?.length ?? 0, 0, 'nothing was cast');
  s.db.close();
});

test('Uncanny Dodge and Interception are chosen before the damage is known and work together', () => {
  const s = scene({ hero: { classId: 'rogue', level: 5, values: { dex: 16 } }, friend: { choices: { fightingStyle: 'interception' }, weapons: ['longsword'] }, first: 'ogre' });
  const hit = s.strike('hero', { use: { hero: { 'uncanny-dodge': {} }, friend: { interception: {} } } }, { roll: 15 });
  assert.equal(hit.battle.pending.kind, 'damage');
  assert.equal(JSON.stringify(hit.asked).includes('średnio'), false);
  s.damage({ dice: () => [6] }, () => 8);
  // 20 halved is 10, minus k10 + 3.
  assert.equal(s.fighter('hero').lastDamage.amount, 1);
  assert.ok(s.fighter('hero').reaction && s.fighter('friend').reaction);
  s.db.close();
});

test('Deflect Attacks reduces the whole attack and redirects it for a Focus Point only at 0 damage', () => {
  const hero = { classId: 'monk', level: 5, values: { dex: 18, wis: 14 } };
  const s = scene({ hero, first: 'ogre' });
  s.strike('hero', { use: { hero: { 'deflect-attacks': {} } }, dice: () => [10] }, { roll: 15 });
  const hurt = s.damage({ use: { hero: { redirect: {} } }, forms: { save: () => ({ action: { roll: 1 } }) }, dice: () => [4, 4] }, () => 5);
  assert.equal(s.fighter('hero').hp, 60);
  assert.ok(hurt.options.some(option => option.id === 'redirect' && /Focus/.test(option.cost)));
  assert.equal(s.resources('hero').monkFocusSpent, 1);
  assert.equal(s.fighter('ogre').lastDamage.amount, 8 + 4);
  s.db.close();
  const energy = scene({ hero, first: 'ogre' });
  assert.deepEqual(energy.strike('hero', {}, { roll: 15, type: 'ogień' }).options, [], 'energy needs level 13');
  energy.db.close();
});

test('Beguiling Defenses halves the hit and returns as much Psychic damage as was taken', () => {
  const s = scene({ hero: { classId: 'warlock', subclass: 'Archfey Patron', level: 10, values: { cha: 18 } }, first: 'ogre' });
  s.strike('hero', { use: { hero: { 'beguiling-defenses': {} } } }, { roll: 15 });
  s.damage({ forms: { save: () => ({ action: { roll: 1 } }) } }, () => 8);
  assert.equal(s.fighter('hero').lastDamage.amount, 10);
  assert.equal(s.fighter('ogre').lastDamage.amount, 10);
  assert.equal(s.resources('hero').pools['beguiling-defenses'], 1);
  s.db.close();
});
