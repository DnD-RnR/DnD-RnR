import assert from 'node:assert/strict';
import test from 'node:test';
import { chanceAtLeast, chanceD20, dicePool } from './reactions/chance.mjs';
import { scene } from './test-fixtures/scene.mjs';

// Reactions before and after a d20. Results are reported by the GM.
function on(options, work) { const s = scene(options); try { return work(s); } finally { s.db.close(); } }
const result = (s, who, total, plan = {}, extra = {}) => s.play({ kind: 'event-report', event: 'result', roll: 'save', ability: 'wis', dc: 15, results: [{ targetId: s.ids[who], natural: 10, total, success: total >= 15 }], ...extra }, plan);
const roll = (s, body, plan = {}) => s.play({ kind: 'event-report', event: 'before-roll', roll: 'attack', actorId: s.ids.ogre, targetId: s.ids.hero, ...body }, plan);
const ids = played => played.options.map(option => option.id);
const lastLine = s => s.call('').battle.log.at(-1);
const bard = (level, extra = {}) => ({ classId: 'bard', level, subclass: 'College of Lore', values: { cha: 16 }, ...extra });

test('chances are counted from the dice: they agree with every possible throw', () => {
  for (const [count, sides] of [[1, 4], [2, 4], [2, 8], [3, 6]]) {
    const all = Array.from({ length: sides ** count }, (_, i) => Array.from({ length: count }, (_, j) => Math.floor(i / sides ** j) % sides + 1).reduce((a, c) => a + c, 0));
    for (let need = 0; need <= count * sides + 1; need++) assert.ok(Math.abs(chanceAtLeast(count, sides, need) - all.filter(n => n >= need).length / all.length) < 1e-12);
    assert.ok(Math.abs([...dicePool(count, sides).values()].reduce((a, c) => a + c, 0) - 1) < 1e-12);
  }
  assert.equal(chanceD20(11), 0.5);
  assert.equal(chanceD20(11, { advantage: true }), 0.75);
  assert.equal(chanceD20(11, { disadvantage: true }), 0.25);
  assert.equal(chanceD20(30), 0);
});

test('before the roll: Protection needs a shield and a near ally, lasts, and ends when they part', () => on({ friend: { choices: { fightingStyle: 'protection' }, shield: true }, first: 'ogre' }, s => {
  const { asked } = roll(s, {}, { use: { friend: { protection: {} } } });
  assert.equal(asked.find(q => q.kind === 'choice').options[0].chance, undefined);
  assert.match(lastLine(s), /utrudnienie/);
  assert.equal(s.fighter('friend').reaction, 'Protection');
  roll(s, {});
  assert.match(lastLine(s), /utrudnienie/, 'also the next attack');
  s.play({ kind: 'event-report', event: 'leave-reach', moverId: s.ids.hero, reactorIds: [s.ids.ogre] });
  roll(s, {}, { facts: false });
  assert.match(lastLine(s), /zwykły rzut/);
}));

test('before the roll: Warding Flare, Shadowy Dodge, Restore Balance and Cosmic Omen', () => {
  on({ friend: { classId: 'cleric', subclass: 'Light Domain', level: 6, values: { wis: 16 } }, first: 'ogre' }, s => {
    roll(s, {}, { use: { friend: { 'warding-flare': {} } }, dice: () => [4, 3] });
    assert.match(lastLine(s), /utrudnienie/);
    assert.equal(s.fighter('hero').tempHp, 10);
    assert.equal(s.resources('friend').pools['warding-flare'], 1);
  });
  on({ hero: { classId: 'ranger', subclass: 'Gloom Stalker', level: 15 }, first: 'ogre' }, s => {
    s.strike('hero', { use: { hero: { 'shadowy-dodge': {}, teleport: {} } } }, { roll: 18 });
    assert.equal(s.raw().pending, null, 'the second die shows 1');
    assert.ok(s.fighter('hero').place > 0);
  });
  on({ friend: { classId: 'sorcerer', subclass: 'Clockwork Sorcery', level: 5, values: { cha: 16 } }, first: 'ogre' }, s => {
    assert.ok(!ids(roll(s, {})).includes('restore-balance'), 'an ordinary roll has nothing to restore');
    roll(s, { advantage: true }, { use: { friend: { 'restore-balance': {} } } });
    assert.match(lastLine(s), /zwykły rzut/);
  });
  on({ friend: { classId: 'druid', subclass: 'Circle of the Stars', level: 6, values: { wis: 16 }, resources: { cosmicOmen: 'woe' } }, first: 'ogre' }, s => {
    roll(s, {}, { use: { friend: { 'cosmic-omen': {} } }, dice: () => [5] });
    assert.match(lastLine(s), /−5 do wyniku/);
  });
});

test('after the roll: a die that cannot be enough alone or together is not recommended', () => on({ hero: bard(14) }, s => {
  const check = { roll: 'check', ability: 'str', skill: 'athletics' };
  assert.ok(!ids(result(s, 'hero', 2, {}, check)).includes('peerless-skill'), 'k10 cannot add 13');
  let played = result(s, 'hero', 12, { use: { hero: { 'peerless-skill': {} } }, dice: () => [2] }, check);
  assert.equal(played.options.find(option => option.id === 'peerless-skill').chance, 80);
  assert.equal(s.resources('hero').bardicSpent ?? 0, 0, 'the die comes back after a failure');
  assert.equal(s.fighter('hero').reaction, 'Peerless Skill', 'the reaction does not');
  s.edit((b, f) => { f('hero').reaction = ''; });
  played = result(s, 'hero', 12, { use: { hero: { 'peerless-skill': {} } }, dice: () => [3] }, check);
  assert.equal(s.resources('hero').bardicSpent, 1);
}));

test('after the roll: a hidden DC never leaks through a percentage or through what is offered', () => on({ friend: { feats: ['Arcane Omens'] } }, s => {
  const { asked } = result(s, 'hero', 12, { use: { friend: { 'arcane-omens': {} } }, dice: () => [4] }, { dc: null, results: [{ targetId: s.ids.hero, natural: 10, total: 12, success: false }] });
  const choice = asked.find(q => q.kind === 'choice'), option = choice.options.find(option => option.id === 'arcane-omens');
  assert.equal(option.chance, undefined);
  assert.equal(option.helps, undefined);
  assert.match(choice.detail, /ST zna MG/);
  assert.ok(asked.some(q => q.kind === 'facts' && /Nowy wynik wystarcza/.test(q.facts[0])), 'the GM settles the new result');
}));

test('after the roll: a monster’s result shows neither its number nor the chance', () => on({ hero: { classId: 'sorcerer', subclass: 'Wild Magic Sorcery', level: 6, values: { cha: 16 } } }, s => {
  const { asked } = result(s, 'ogre', 16, { use: { hero: { 'bend-luck': {} } }, dice: () => [3] });
  const choice = asked.find(q => q.kind === 'choice');
  assert.equal(choice.options[0].chance, undefined);
  assert.doesNotMatch(choice.detail, /16/);
  assert.equal(s.resources('hero').pools.sorcery, 1);
}));

test('after the roll: Countercharm, Reweave Fate, Moment of Prescience and a success turned against another', () => {
  const fear = { conditions: ['frightened'] };
  on({ hero: bard(7, { subclass: 'College of Dance' }) }, s => {
    assert.ok(!ids(result(s, 'friend', 12)).includes('countercharm'), 'only against Charmed and Frightened');
    result(s, 'friend', 12, { use: { hero: { countercharm: {} } }, dice: () => [4, 17] }, fear);
    assert.match(lastLine(s), /sukces/);
  });
  on({ hero: { classId: 'wizard', level: 17, values: { int: 18 }, spells: ['reweave-fate', 'moment-of-prescience'] } }, s => {
    result(s, 'friend', 12, { use: { hero: { 'reweave-fate': {} } } });
    assert.equal(s.fighter('hero').reaction, '', 'the other one has not accepted, so nothing is spent');
    result(s, 'friend', 12, { use: { hero: { 'reweave-fate': {} }, friend: { accept: {} } }, dice: (q, field) => field.count === 2 ? [18, 3] : null });
    assert.match(s.call('').battle.log.join('\n'), /Reweave Fate/);
    assert.ok(s.fighter('friend').tempHp > 0);
    // The caster is a creature in range too, and asks nobody for consent.
    s.edit((b, f) => { f('hero').reaction = ''; delete b.slotCasters; });
    s.set('hero', state => { state.spent = []; });
    const own = result(s, 'hero', 12, { use: { hero: { 'reweave-fate': {} } }, dice: (q, field) => field.count === 2 ? [18, 3] : null });
    assert.ok(!own.asked.some(q => q.about === 'reweave'));
    assert.match(s.fighter('hero').reaction, /Reweave Fate/);
    assert.ok(s.fighter('hero').tempHp > 0);
  });
  on({ hero: { classId: 'ranger', subclass: 'Fey Wanderer', level: 7, values: { wis: 16 } } }, s => {
    result(s, 'hero', 18, { use: { hero: { 'beguiling-twist': { condition: 'frightened' } } }, forms: { save: () => ({ action: { roll: 2, roll2: 2 } }) } }, fear);
    assert.equal(s.fighter('ogre').timedEffects.at(-1).name, 'Beguiling Twist');
  });
});

test('after the roll: feats and Bardic Inspiration of the one who rolls', () => {
  on({ hero: { feats: ['Survivor', 'Transmuted Anatomy'], resources: { bardicInspiration: { die: 8, expiresAt: Date.now() + 1e6 } } } }, s => {
    const played = result(s, 'hero', 12, { use: { hero: { 'bardic-inspiration': {} } }, dice: () => [3] }, { conditions: ['frightened'] });
    assert.deepEqual(ids(played).slice(0, 2).sort(), ['bardic-inspiration', 'steel-yourself'], 'Transmuted Anatomy is for CON');
    assert.equal(s.resources('hero').bardicInspiration, undefined);
    assert.equal(s.fighter('hero').reaction, '');
    const con = result(s, 'hero', 12, { use: { hero: { 'transmuted-anatomy': {} } }, dice: () => [4] }, { ability: 'con' });
    assert.ok(ids(con).includes('transmuted-anatomy'));
    assert.match(lastLine(s), /sukces/);
  });
});

test('two equal dice let the caster embrace entropy at once', () => on({ hero: { classId: 'warlock', level: 9, values: { cha: 18 }, spells: ['entropic-embrace'] } }, s => {
  s.play({ kind: 'event-report', event: 'same-dice', actorId: s.ids.hero, natural: 7 }, { use: { hero: { 'entropic-embrace': {} } } });
  assert.ok(s.fighter('hero').timedEffects.some(effect => effect.spellId === 'entropic-embrace'));
}));

test('Branches of the Tree: the ally may fail on purpose, and an enemy is also stopped', () => on({ hero: { classId: 'barbarian', subclass: 'Path of the World Tree', level: 6 }, first: 'hero' }, s => {
  s.edit((b, f) => { f('hero').rage = { id: 'r', expiresRound: 99 }; });
  s.answer(s.call('next', {}, s.player), { use: { hero: { 'branches-of-the-tree': { stop: true } } }, forms: { save: () => ({ action: { fail: true } }) } });
  assert.equal(s.fighter('ogre').marks.find(mark => mark.kind === 'speed-zero').until, 'end');
  assert.equal(s.fighter('hero').reaction, 'Branches of the Tree');
}));

test('Guided Strike adds 10 to a missed attack: one’s own without a reaction, an ally’s with one', () => {
  const cleric = { classId: 'cleric', subclass: 'War Domain', level: 6, values: { wis: 16 }, weapons: ['mace'] };
  const swing = (s, roll, plan) => s.play({ kind: 'attack', slot: 'action', attackId: s.fighter('hero').attacks?.[0]?.id ?? s.call('', undefined, s.player).battle.fighters[0].attacks[0].id, targetId: s.ids.ogre, roll, attackRange: 'melee' }, plan, s.player);
  on({ hero: cleric }, s => {
    swing(s, 2, { use: { hero: { 'guided-strike': {} } } });
    assert.equal(s.raw().pending.kind, 'damage');
    assert.deepEqual([s.fighter('hero').reaction, s.resources('hero').clericChannelSpent], ['', 1]);
  });
  on({ friend: cleric }, s => {
    const { asked } = swing(s, 2, { use: { friend: { 'guided-strike': {} } } });
    assert.ok(asked.some(question => question.kind === 'facts' && /30/.test(question.facts.join())), 'the GM confirms the distance');
    assert.deepEqual([s.fighter('friend').reaction, s.resources('friend').clericChannelSpent], ['Guided Strike', 1]);
  });
  on({ friend: cleric }, s => {
    swing(s, 2, { use: { friend: { 'guided-strike': {} } }, facts: false });
    assert.equal(s.raw().pending, null);
    assert.deepEqual([s.fighter('friend').reaction, s.resources('friend').clericChannelSpent ?? 0], ['', 0], 'a refusal costs nothing');
  });
});
