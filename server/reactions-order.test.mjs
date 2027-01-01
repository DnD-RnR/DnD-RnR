import assert from 'node:assert/strict';
import test from 'node:test';
import { scene } from './test-fixtures/scene.mjs';

// What must come before what: the declaration before the dice, the decision of a
// protector before the damage, both reactions of Dominate together, and only
// useful suggestions.
function on(options, work) { const s = scene(options); try { return work(s); } finally { s.db.close(); } }
const wizard = (level, spells, extra = {}) => ({ classId: 'wizard', level, values: { int: 18 }, spells, ...extra });
const flare = { classId: 'cleric', subclass: 'Light Domain', level: 5, values: { wis: 16 } };
const omen = (kind, extra = {}) => ({ classId: 'druid', subclass: 'Circle of the Stars', level: 6, values: { wis: 16 }, resources: { cosmicOmen: kind }, ...extra });
const defender = { choices: { fightingStyle: 'interception' }, weapons: ['longsword'] };
const flowOf = s => s.raw().flow;
const reply = (s, body, user) => s.call('act', { kind: 'flow-answer', flowId: flowOf(s).id, key: flowOf(s).questions[0].key, ...body }, user);
const kinds = played => played.asked.map(question => question.kind);
const claw = (s, target = 'hero', extra = {}) => ({ kind: 'attack', slot: 'action', targetId: s.ids[target], attackRange: 'melee', attack: { id: 'club', name: 'Maczuga', bonus: 6, dice: 2, sides: 8, damageBonus: 4, type: 'obuchowe' }, ...extra });
const clawed = (s, id, extra = {}) => s.edit((b, f) => Object.assign(f(id), extra));

test('an attack is declared without dice; the dice are asked for after the reactions before the roll', () => on({ friend: flare, first: 'ogre' }, s => {
  assert.deepEqual(s.raw().rollsLater[s.ids.ogre], ['attack'], 'the form of the ogre knows that it only declares');
  assert.equal(s.raw().rollsLater[s.ids.hero], undefined, 'an ally has nothing to wait for');
  s.act(claw(s, 'hero', { rollLater: true }));
  let [question] = flowOf(s).questions;
  assert.deepEqual([question.kind, question.to], ['choice', s.ids.friend]);
  assert.ok(!JSON.stringify(flowOf(s)).includes('"roll":'), 'no number exists yet');
  reply(s, { option: 'warding-flare' }, s.other); reply(s, { yes: true });
  [question] = flowOf(s).questions;
  assert.deepEqual([question.kind, question.to, question.dice, question.disadvantage], ['roll', s.ids.ogre, 2, true]);
  assert.equal(s.fighter('friend').reaction, '', 'the stored battle waits untouched until the dice are known');
  assert.equal(reply(s, { action: { roll: 18 } }).status, 409, 'two dice are needed');
  assert.equal(reply(s, { action: { roll: 18, roll2: 3 } }).status, 200);
  assert.equal(s.raw().pending, null, '3 + 6 misses');
  assert.ok(s.fighter('friend').reaction);
}));

test('dice sent with the declaration are not used once somebody was asked before the roll', () => on({ friend: flare, first: 'ogre' }, s => {
  const sent = claw(s, 'hero', { roll: 19, roll2: 19, blessRoll: 4 });
  const played = s.play(sent, { forms: { roll: () => ({ action: { roll: 2 } }) } });
  assert.deepEqual(kinds(played), ['choice', 'roll'], 'also when the reaction was declined');
  assert.equal(s.raw().pending, null);
}));

test('only dice are read from the answer to a question about dice', () => on({ friend: flare, first: 'ogre' }, s => {
  s.play(claw(s), { forms: { roll: () => ({ action: { roll: 15, targetId: s.ids.friend, advantage: true, attack: { bonus: 40 } } }) } });
  assert.equal(s.raw().pending.targetId, s.ids.hero);
  assert.equal(s.raw().pending.attackTotal, 21);
}));

test('nobody can react: the declaration and the dice go together and nobody is asked', () => on({ first: 'ogre' }, s => {
  assert.equal(s.raw().rollsLater, undefined);
  assert.deepEqual(s.play(claw(s, 'hero', { roll: 15 })).asked, []);
  // A form that waits with the dice works all the same.
  s.damage();
  s.answer(s.call('next')); s.answer(s.call('next')); s.answer(s.call('next'));
  assert.deepEqual(kinds(s.play(claw(s, 'hero', { rollLater: true }), { forms: { roll: () => ({ action: { roll: 15 } }) } })), ['roll']);
}));

test('before the roll of a spell, a save, a check and an attack of a reaction', () => {
  on({ hero: wizard(9, [], { selections: { cantrips: ['fire-bolt'] } }), friend: omen('weal') }, s => {
    s.play({ kind: 'cast', spellId: 'fire-bolt', slot: 'action', source: 'cantrip', level: 0, targetIds: [s.ids.ogre] }, {}, s.player);
    const bolt = s.play({ kind: 'spell-attack', rollLater: true }, { use: { friend: { 'cosmic-omen': {} } }, dice: () => [6], forms: { roll: question => { assert.equal(question.bonus, 6); return { action: { roll: 10 } }; } } }, s.player);
    assert.deepEqual(kinds(bolt), ['choice', 'facts', 'form', 'roll']);
  });
  on({ hero: omen('weal') }, s => {
    // The one who rolls decides in the same window, before the dice.
    const check = s.play({ kind: 'ability-check', actorId: s.ids.hero, skill: 'athletics', dc: 15, rollLater: true }, { use: { hero: { 'cosmic-omen': {} } }, dice: () => [6], forms: { roll: () => ({ action: { roll: 10 } }) } }, s.player);
    assert.deepEqual(kinds(check), ['choice', 'form', 'roll']);
    assert.ok(s.fighter('hero').reaction);
  });
  on({ hero: omen('woe'), first: 'ogre' }, s => {
    s.edit((b, f) => { f('ogre').concentration = 'x'; f('ogre').saves = { con: 3 }; });
    const attack = s.play({ kind: 'event-report', event: 'leave-reach', moverId: s.ids.hero, reactorIds: [s.ids.ogre] },
      { use: { ogre: { 'opportunity-attack': {} }, hero: { 'cosmic-omen': {} } }, dice: () => [6], forms: { roll: () => ({ action: { roll: 12 } }) } });
    assert.deepEqual(kinds(attack).slice(0, 5), ['choice', 'attack', 'choice', 'facts', 'form'].slice(0, 5));
    assert.equal(s.raw().pending, null, '12 + 6 − 6 misses');
    assert.equal(s.fighter('hero').damageTaken ?? 0, 0);
  });
});

test('a save against Sanctuary comes before the dice of the attack', () => on({ hero: { classId: 'cleric', level: 5, values: { wis: 16 }, spells: ['sanctuary'] } }, s => {
  s.play({ kind: 'cast', spellId: 'sanctuary', slot: 'bonus', source: 'slot', level: 1, targetIds: [s.ids.hero] }, {}, s.player);
  s.edit((b, f) => { f('ogre').saves = { wis: 0 }; });
  s.answer(s.call('next'));
  assert.deepEqual(s.raw().rollsLater[s.ids.ogre], ['attack']);
  s.act(claw(s, 'hero', { roll: 20 }));
  assert.equal(s.raw().pending.kind, 'sanctuary');
  assert.equal(s.raw().pending.attempt.roll, undefined);
  assert.deepEqual(kinds(s.play({ kind: 'sanctuary-save', roll: 20 })), ['roll']);
  assert.equal(s.raw().pending.kind, 'damage');
}));

test('Interception: whoever proves needless keeps the reaction; the decision comes before the damage', () => on({ hero: defender, friend: defender, first: 'ogre' }, s => {
  const ogre2 = { ...s.fighter('ogre'), id: 'victim', name: 'Cel', characterId: null, ownerId: 1, memberId: null, hp: 50, maxHp: 50 };
  s.edit(b => { b.fighters.push(ogre2); });
  s.ids.victim = 'victim';
  const struck = s.strike('victim', { use: { hero: { interception: {} }, friend: { interception: {} } } }, { roll: 15 });
  assert.equal(struck.asked.filter(question => question.kind === 'choice').length, 2, 'both decide at the same time');
  assert.doesNotMatch(JSON.stringify(struck.asked), /średnio|zostaje/, 'and learn nothing about the damage');
  assert.ok(s.fighter('hero').reaction && s.fighter('friend').reaction);
  // 2 + 4 damage; the first one takes away 10 + 3.
  const done = s.damage({ dice: () => [10] }, () => 1);
  assert.equal(done.asked.filter(question => question.kind === 'form').length, 1, 'the second die is never rolled');
  assert.equal(s.raw().fighters.find(f => f.id === 'victim').damageTaken ?? 0, 0);
  assert.ok(s.fighter('hero').reaction);
  assert.equal(s.fighter('friend').reaction, '', 'the reaction comes back');
  assert.match(s.call('').battle.log.join('\n'), /reakcja nie zostaje zużyta/);
}));

test('Interception: everybody is needed when the damage is large enough', () => on({ hero: defender, friend: defender, first: 'ogre' }, s => {
  s.edit(b => { b.fighters.push({ ...b.fighters.find(f => f.id === s.ids.ogre), id: 'victim', name: 'Cel', ownerId: 1, hp: 50, maxHp: 50 }); });
  s.ids.victim = 'victim';
  s.strike('victim', { use: { hero: { interception: {} }, friend: { interception: {} } } }, { roll: 15 });
  s.damage({ dice: () => [5] }, () => 8);
  assert.equal(s.raw().fighters.find(f => f.id === 'victim').lastDamage.amount, 20 - 8 - 8);
  assert.ok(s.fighter('hero').reaction && s.fighter('friend').reaction);
}));

test('a reaction that changes nothing is not suggested; the player can ask to see it', () => on({ hero: { ...wizard(9, ['shield']), feats: ['Defensive Duelist'], weapons: ['dagger'] }, first: 'ogre' }, s => {
  const offered = roll => {
    const played = s.strike('hero', {}, { roll });
    if (s.raw().pending) s.damage();
    s.edit((b, f) => { f('ogre').action = ''; f('hero').hp = 60; });
    return played.options.map(option => option.id);
  };
  const settings = body => s.act({ kind: 'reaction-settings', actorId: s.ids.hero, always: false, muted: [], ...body }, s.player);
  assert.deepEqual(offered(10), ['shield', 'defensive-duelist'], '16 against 15: each is enough');
  assert.deepEqual(offered(13), ['shield'], '19 against 15: +4 is not enough, +5 is');
  assert.deepEqual(offered(14), [], '20 against 15: neither is enough');
  assert.deepEqual(offered(20), [], 'nothing stops a natural 20');
  // The legal reaction stays available: this one is always shown, the other still only when it helps.
  settings({ chosen: ['shield'] });
  assert.deepEqual(offered(14), ['shield']);
  assert.deepEqual(offered(20), ['shield']);
  assert.deepEqual(s.call('', {}, s.player).battle.fighters.find(f => f.id === s.ids.hero).reactionList.map(entry => [entry.id, entry.always]), [['shield', true], ['defensive-duelist', false]]);
  settings({ always: true });
  assert.deepEqual(offered(14), ['shield', 'defensive-duelist']);
  assert.equal(s.call('act', { kind: 'reaction-settings', actorId: s.ids.hero, always: false, muted: ['shield'], chosen: ['shield'] }, s.player).status, 409);
}));

test('Cutting Words: first only against the attack it can stop, then against the damage', () => on({ friend: { classId: 'bard', subclass: 'College of Lore', level: 5, values: { cha: 16 } }, first: 'ogre' }, s => {
  // The Bardic Inspiration die is a d8.
  assert.deepEqual(s.strike('hero', {}, { roll: 16 }).options.map(option => option.id), ['cutting-words'], '22 against 15 needs an 8');
  assert.deepEqual(s.damage().options.map(option => option.id), ['cutting-words-damage']);
  s.edit((b, f) => { f('ogre').action = ''; });
  assert.deepEqual(s.strike('hero', {}, { roll: 17 }).options, [], '23 against 15 would need a 9');
  assert.deepEqual(s.damage().options.map(option => option.id), ['cutting-words-damage']);
}));

test('two reactions chosen together: the second one is not spent once the first was enough', () => {
  on({ hero: flare, friend: { choices: { fightingStyle: 'protection' }, shield: true }, first: 'ogre' }, s => {
    s.edit(b => { b.fighters.push({ ...b.fighters.find(f => f.id === s.ids.ogre), id: 'victim', name: 'Cel', ownerId: 1, hp: 50, maxHp: 50 }); });
    s.ids.victim = 'victim';
    s.strike('victim', { use: { hero: { 'warding-flare': {} }, friend: { protection: {} } } }, { roll: 15, extra: { roll2: 15 } });
    assert.equal(['hero', 'friend'].filter(who => s.fighter(who).reaction).length, 1, 'one Disadvantage is enough');
    assert.match(s.call('').battle.log.join('\n'), /już niepotrzebne, bez kosztu/);
  });
});

// The ogre obeys the hero, who has cast the spell. Then the other ogre acts.
const master = wizard(17, ['dominate-monster', 'counterspell']);
function dominated(s, card = null) {
  s.play({ kind: 'cast', spellId: 'dominate-monster', slot: 'action', source: 'slot', level: 8, targetIds: [s.ids.ogre] }, {}, s.player);
  s.act({ kind: 'spell-save', targetId: s.ids.ogre, roll: 2, roll2: 3 });
  s.act({ kind: 'spell-defense', targetId: s.ids.ogre, multiplier: 1 });
  s.act({ kind: 'spell-effect', rolls: [] }, s.player);
  s.edit((b, f) => {
    b.turn = b.fighters.findIndex(other => other.id === s.ids.ogre2);
    if (card) { b.monsterStatBlocks = { mage: card }; for (const who of ['ogre', 'ogre2']) Object.assign(f(who), { monsterStatBlockId: 'mage', saves: { con: 0 } }); }
  });
}
const mage = { id: 'mage', actions: [{ name: 'Spellcasting', description: 'The mage casts one spell (spell save DC 14).' }], reactions: [{ name: 'Protective Magic', description: 'The mage casts Counterspell or Shield in response.' }] };
const fireball = s => ({ kind: 'monster-cast', actorId: s.ids.ogre2, spellId: 'fireball', slot: 'action', level: 3, confirmedResources: true, usesSlot: true });
const leaves = s => ({ kind: 'event-report', event: 'leave-reach', moverId: s.ids.ogre2, reactorIds: [s.ids.ogre] });

test('Dominate: the order of a player is no decision of the GM, so unknown facts are confirmed first', () => on({ hero: master, foes: 2 }, s => {
  dominated(s);
  const report = s.act(leaves(s)), [question] = report.battle.flow.questions;
  assert.equal(question.to, s.ids.hero);
  assert.doesNotMatch(JSON.stringify(question.options), /Jeden atak|k\d/, 'the card of the monster stays with the GM');
  assert.match(question.options[0].cost, /twoja reakcja i reakcja istoty/);
  assert.equal(reply(s, { option: 'opportunity-attack' }, s.other).status, 409, 'nobody else gives orders');
  assert.equal(reply(s, { option: 'opportunity-attack' }, s.player).status, 200);
  assert.equal(flowOf(s).questions[0].to, s.ids.ogre, 'the GM rolls for the monster');
  assert.equal(s.fighter('hero').reaction, '', 'nothing is paid before the attack is settled');
  s.answer(s.call(''), {});
  assert.ok(s.fighter('hero').reaction && s.fighter('ogre').reaction);
}));

test('Dominate: the GM can deny a fact and then neither reaction is spent', () => on({ hero: master, foes: 2 }, s => {
  dominated(s, mage);
  s.edit((b, f) => { f('hero').mutedReactions = ['counterspell']; });
  const cast = s.act(fireball(s));
  assert.equal(cast.battle.flow.questions[0].to, s.ids.hero);
  reply(s, { option: 'counterspell' }, s.player);
  const [facts] = flowOf(s).questions;
  assert.equal(facts.kind, 'facts', 'the GM confirms sight and distance');
  reply(s, { yes: false });
  s.answer(s.call(''), {});
  assert.deepEqual([s.fighter('hero').reaction, s.fighter('ogre').reaction], ['', '']);
}));

test('Dominate: the caster cannot use the same reaction in the middle of the order', () => on({ hero: master, foes: 2 }, s => {
  dominated(s, mage);
  // The other ogre counters the ordered Counterspell. The hero could answer that, had the reaction not been promised.
  const played = s.play(fireball(s), { forms: { choice: question => question.to === s.ids.hero && /Dominate/.test(question.title) || question.to === s.ids.ogre2 ? { option: 'counterspell' } : null } });
  const choices = played.asked.filter(question => question.kind === 'choice').map(question => [question.to, /Dominate/.test(question.title)]);
  assert.deepEqual(choices, [[s.ids.hero, true], [s.ids.ogre2, false]]);
  assert.match(s.fighter('hero').reaction, /Dominate/);
  assert.ok(s.fighter('ogre').reaction && s.fighter('ogre2').reaction);
}));

test('Dominate: two people who answer the same question at the same time', () => on({ hero: master, foes: 2 }, s => {
  dominated(s);
  s.act(leaves(s));
  const { version } = s.raw(), body = { kind: 'flow-answer', flowId: flowOf(s).id, key: flowOf(s).questions[0].key, version };
  assert.equal(s.call('act', { ...body, option: 'opportunity-attack' }, s.player).status, 200);
  assert.equal(s.call('act', { ...body, pass: true }, s.gm).status, 409);
  s.answer(s.call(''), {});
  assert.deepEqual([Boolean(s.fighter('hero').reaction), Boolean(s.fighter('ogre').reaction)], [true, true]);
}));

test('the GM says once that everybody is close and visible; only what is still unknown is asked', () => on({ friend: { ...flare, values: { wis: 20 } }, first: 'ogre' }, s => {
  for (const [feet, user] of [[30, s.player], [45, s.gm], [undefined, s.gm]]) assert.equal(s.call('act', { kind: 'close-together', feet }, user).status, 409);
  s.act({ kind: 'close-together', feet: 60 });
  const use = { use: { friend: { 'warding-flare': {} } } }, again = () => s.edit((b, f) => { delete b.facts; b.pending = null; f('friend').reaction = ''; f('ogre').action = ''; f('ogre').attacksLeft = 0; });
  assert.ok(kinds(s.play(claw(s, 'hero', { rollLater: true }), use)).includes('facts'), '60 feet say nothing about 30');
  again(); s.act({ kind: 'close-together', feet: 30 });
  assert.deepEqual(kinds(s.play(claw(s, 'hero', { rollLater: true }), use)), ['choice', 'roll']);
  // One that hides is not seen by everybody, so a reaction that needs the sight is not offered.
  again(); clawed(s, 'ogre', { conditionSources: [{ id: 'hide', kind: 'invisible', sourceId: s.ids.ogre, sourceName: 'Hide', speciesHide: true, dc: 15 }] });
  assert.ok(!kinds(s.play(claw(s, 'hero', { rollLater: true, roll2: 5 }), use)).some(kind => ['choice', 'facts'].includes(kind)));
  again(); clawed(s, 'ogre', { conditionSources: [] });
  s.act({ kind: 'close-together', feet: null });
  assert.ok(kinds(s.play(claw(s, 'hero', { rollLater: true }), use)).includes('facts'));
}));
