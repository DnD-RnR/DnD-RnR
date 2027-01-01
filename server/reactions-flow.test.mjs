import assert from 'node:assert/strict';
import test from 'node:test';
import { handleSpellResources, resourceState } from './spell-resources.mjs';
import { scene } from './test-fixtures/scene.mjs';

// How decisions travel: undo, skip, absent players, order, what others see, and
// that a cost is paid once whatever happens in between.
function on(options, work) { const s = scene(options); try { return work(s); } finally { s.db.close(); } }
const wizard = (spells, extra = {}) => ({ classId: 'wizard', level: 9, values: { int: 18 }, spells, ...extra });
const hit = (s, extra = {}, user = s.gm) => s.act({ kind: 'attack', slot: 'action', targetId: s.ids.hero, roll: 12, roll2: 1, attackRange: 'melee', attack: { id: 'club', name: 'Maczuga', bonus: 5, dice: 2, sides: 8, damageBonus: 4, type: 'obuchowe' }, ...extra }, user);
const flowOf = s => s.raw().flow;
const reply = (s, body, user) => s.call('act', { kind: 'flow-answer', flowId: flowOf(s).id, key: flowOf(s).questions[0].key, ...body }, user);

test('the GM withdraws an action before its roll: nothing has been paid', () => on({ friend: { choices: { fightingStyle: 'protection' }, shield: true }, first: 'ogre' }, s => {
  const before = s.raw();
  hit(s);
  assert.ok(flowOf(s));
  assert.equal(s.fighter('ogre').action, '', 'the stored battle is untouched');
  assert.equal(s.call('act', { kind: 'flow-undo', flowId: flowOf(s).id }, s.player).status, 409);
  assert.equal(s.call('act', { kind: 'flow-undo', flowId: 'other' }).status, 409);
  assert.equal(s.call('act', { kind: 'flow-undo', flowId: flowOf(s).id }).status, 200);
  const after = s.raw();
  assert.equal(after.flow, undefined);
  assert.deepEqual(after.fighters, before.fighters);
}));

test('a roll that has been made cannot be withdrawn, only answered', () => on({ hero: wizard(['shield']), first: 'ogre' }, s => {
  hit(s);
  assert.equal(s.call('').battle.flow.canUndo, false);
  assert.equal(s.call('act', { kind: 'flow-undo', flowId: flowOf(s).id }).status, 409);
  assert.equal(s.raw().pending.kind, 'damage');
}));

test('nothing else is possible while a reaction waits, except the end of the battle by the GM', () => on({ hero: wizard(['shield']), first: 'ogre' }, s => {
  hit(s);
  for (const [action, body] of [['next', {}], ['act', { kind: 'move', feet: 5 }], ['end', {}]]) assert.equal(s.call(action, body).status, 409, action);
  assert.equal(s.call('end', { discardUnresolved: true }, s.player).status, 409);
  assert.equal(s.call('end', { discardUnresolved: true }).status, 200);
  assert.equal(s.raw().active, false);
}));

test('two answers sent at the same time: the second is refused and pays nothing', () => on({ hero: wizard(['shield']), first: 'ogre' }, s => {
  hit(s);
  const { version } = s.raw(), { id, questions } = flowOf(s), body = { kind: 'flow-answer', flowId: id, key: questions[0].key, option: 'shield', values: { payment: 'slot:1' }, version };
  assert.equal(s.call('act', body, s.player).status, 200);
  assert.equal(s.call('act', body, s.player).status, 409, 'the same answer again');
  assert.equal(s.call('act', { ...body, version: s.raw().version }, s.player).status, 409, 'also with the current version');
  assert.equal(s.resources('hero').spent[0], 1);
}));

test('two people asked together answer together: nobody has to repeat the choice', () => on({ hero: { ...wizard(['counterspell']), level: 9 }, friend: { ...wizard(['counterspell']), level: 9 }, first: 'ogre' }, s => {
  s.act({ kind: 'monster-cast', actorId: s.ids.ogre, spellId: 'fireball', slot: 'action', level: 3, confirmedResources: true, usesSlot: true });
  const { version, flow } = s.raw(), questionOf = who => flow.questions.find(question => question.to === s.ids[who]);
  assert.equal(flow.questions.length, 2);
  for (const [who, user] of [['hero', s.player], ['friend', s.other]]) {
    const answered = s.call('act', { kind: 'flow-answer', flowId: flow.id, key: questionOf(who).key, pass: true, version }, user);
    assert.equal(answered.status, 200, answered.error);
  }
  assert.equal(s.raw().flow, undefined);
  assert.equal(s.raw().pending.spellId, 'fireball');
}));

test('the GM skips what is left; a present player decides about resources alone', () => on({ hero: wizard(['shield']), friend: wizard(['shield']), first: 'ogre' }, s => {
  hit(s);
  assert.equal(reply(s, { option: 'shield', values: { payment: 'slot:1' }, confirmedTakeover: true }).status, 409, 'the GM cannot spend the slot of a player');
  assert.match(reply(s, { pass: true }).error, /Potwierdź/);
  assert.equal(s.call('act', { kind: 'flow-skip', flowId: flowOf(s).id }, s.player).status, 409);
  const skipped = s.call('act', { kind: 'flow-skip', flowId: flowOf(s).id });
  assert.equal(skipped.status, 200, skipped.error);
  assert.equal(flowOf(s), undefined);
  assert.equal(s.raw().pending.kind, 'damage');
}));

test('an absent player is passed over with a note, also the one who has just left', () => on({ hero: wizard(['shield']), first: 'ogre' }, s => {
  hit(s);
  s.db.exec('DELETE FROM session_participants WHERE member_id = 1');
  const view = s.call('').battle.flow;
  assert.equal(view.questions[0].absent, true);
  assert.equal(reply(s, { pass: true }).status, 200);
  assert.match(s.call('').battle.log.join('\n'), /MG rozstrzyga za gracza: Hero/);
}));

test('others learn whom the battle waits for, but not about what', () => on({ hero: wizard(['shield']), first: 'ogre' }, s => {
  hit(s);
  const seen = s.call('', {}, s.other).battle;
  assert.deepEqual(seen.flow.waitingFor, ['Hero']);
  assert.deepEqual(seen.flow.questions, []);
  assert.equal(JSON.stringify(seen.flow).includes('Shield'), false);
  for (const secret of ['events', 'facts', 'postponed', 'followers', 'lastRoll']) assert.equal(seen[secret], undefined, secret);
  const mine = s.call('', {}, s.player).battle.flow;
  assert.equal(mine.questions.length, 1);
  assert.equal(mine.questions[0].mine, true);
  assert.equal(mine.unit, undefined, 'the request of somebody else is not shown');
}));

test('the question is still there after a reload, from another copy of the server', () => on({ hero: wizard(['shield']), first: 'ogre' }, s => {
  hit(s);
  const first = s.call('', {}, s.player).battle.flow, second = s.call('', {}, s.player).battle.flow;
  assert.deepEqual(first, second);
  assert.equal(reply(s, { option: 'shield', values: { payment: 'slot:1' } }, s.player).status, 200);
}));

test('things that happen at the same time are ordered by whoever has the turn', () => on({ hero: wizard(['hellish-rebuke', 'shield'], { classId: 'warlock', values: { cha: 18 }, spells: ['hellish-rebuke'] }), friend: { classId: 'barbarian', subclass: 'Path of the Berserker', level: 10 }, first: 'ogre' }, s => {
  const hits = ['hero', 'friend'].map(who => ({ targetId: s.ids[who], parts: [{ amount: 5, type: 'ogień' }] }));
  const { asked } = s.play({ kind: 'event-report', event: 'harm', sourceId: s.ids.ogre, hits }, { use: { hero: { 'hellish-rebuke': {} }, friend: { retaliation: {} } }, forms: { order: q => ({ order: q.items.map(item => item.id).reverse() }) } });
  const order = asked.find(q => q.kind === 'order');
  assert.equal(order.to, s.ids.ogre, 'the ogre has the turn, so the GM');
  assert.equal(order.items.length, 2);
  assert.deepEqual([s.fighter('hero').reaction, s.fighter('friend').reaction], ['Czar: Hellish Rebuke', 'Retaliation']);
}));

test('a concentration save and an answer to the same damage can be put in order', () => on({ hero: { classId: 'warlock', level: 9, values: { cha: 18 }, spells: ['hellish-rebuke'] }, first: 'ogre' }, s => {
  s.edit((b, f) => { f('hero').concentration = 'Hex'; f('hero').concentrationKey = 'x'; });
  const { asked } = s.play({ kind: 'event-report', event: 'harm', sourceId: s.ids.ogre, hits: [{ targetId: s.ids.hero, parts: [{ amount: 5, type: 'ogień' }] }] }, { use: { hero: { 'hellish-rebuke': {} } } });
  assert.ok(asked.find(q => q.kind === 'order').items.some(item => /koncentrację/.test(item.name)));
  assert.equal(s.fighter('hero').concentrationDC, null);
}));

test('the GM takes reactions away and gives them back; corrects a counted ability only for whom it exists', () => on({ hero: wizard(['shield']), first: 'ogre' }, s => {
  assert.equal(s.call('act', { kind: 'block-reactions', fighterId: s.ids.hero, blocked: true }, s.player).status, 409);
  s.act({ kind: 'block-reactions', fighterId: s.ids.hero, blocked: true });
  assert.equal(s.strike('hero').options.length, 0);
  s.act({ kind: 'block-reactions', fighterId: s.ids.hero, blocked: false });
  assert.equal(s.fighter('hero').marks, undefined);
}));

// The same abilities on the sheet, outside a battle.
test('outside a battle: Arcane Ward, Living Legend, Cosmic Omen and counted points keep their rules', () => {
  const outside = (hero, work) => on({ hero }, s => {
    assert.equal(s.call('end', { discardUnresolved: true }).status, 200);
    work(body => { let reply; handleSpellResources(s.db, { id: 2, role: 'player' }, '/api/characters/1/spell-resources', 'POST', { version: resourceState(s.db, 1).version, ...body }, (status, data) => { reply = { status, ...data }; }); return reply; }, s);
  });
  outside(wizard(['mage-armor'], { subclass: 'Abjurer', resources: { arcaneWard: { hp: 3, max: 22 } } }), (use, s) => {
    assert.equal(use({ kind: 'arcane-ward', level: 9 }).status, 409, 'no such slot');
    const restored = use({ kind: 'arcane-ward', level: 2 });
    assert.equal(restored.status, 200, restored.error);
    assert.match(restored.message, /odzyskuje 4 PW/);
    assert.deepEqual([s.resources('hero').arcaneWard.hp, s.resources('hero').spent[1]], [7, 1]);
  });
  outside({ classId: 'paladin', subclass: 'Oath of Glory', level: 20, values: { cha: 18 } }, (use, s) => {
    assert.equal(use({ kind: 'living-legend' }).status, 200);
    assert.equal(use({ kind: 'living-legend' }).status, 409, 'used until a Long Rest');
    assert.equal(use({ kind: 'living-legend', renew: true }).status, 200);
    assert.equal(s.resources('hero').spent[4], 1);
  });
  outside({ classId: 'druid', subclass: 'Circle of the Stars', level: 6, values: { wis: 16 } }, (use, s) => {
    assert.equal(use({ kind: 'cosmic-omen', roll: 21 }).status, 409);
    assert.match(use({ kind: 'cosmic-omen', roll: 7 }).message, /Woe/);
    assert.equal(use({ kind: 'cosmic-omen', roll: 8 }).status, 409, 'one omen until the next Long Rest');
    assert.equal(s.resources('hero').cosmicOmen, 'woe');
  });
  outside({ classId: 'sorcerer', subclass: 'Wild Magic Sorcery', level: 6, values: { cha: 16 } }, (use, s) => {
    assert.equal(use({ kind: 'pool-change', pool: 'sorcery', spent: 7 }).status, 409);
    assert.equal(use({ kind: 'pool-change', pool: 'sorcery', spent: 4 }).status, 200);
    assert.equal(use({ kind: 'pool-change', pool: 'sorcery', spent: -5 }).status, 409, 'not above the maximum');
    assert.equal(use({ kind: 'pool-change', pool: 'warding-flare', spent: 1 }).status, 409);
    assert.equal(s.resources('hero').pools.sorcery, 4);
  });
});

test('reactions already met can be switched off; others do not see that list', () => on({ hero: wizard(['shield']), first: 'ogre' }, s => {
  const listOf = user => s.call('', {}, user).battle.fighters.find(f => f.id === s.ids.hero).reactionList;
  assert.deepEqual(listOf(s.player), []);
  hit(s);
  assert.equal(reply(s, { pass: true }, s.player).status, 200);
  assert.deepEqual(listOf(s.player), [{ id: 'shield', name: 'Shield', muted: false, always: false }]);
  assert.deepEqual(listOf(s.gm), listOf(s.player));
  assert.equal(listOf(s.other), undefined);
  s.act({ kind: 'reaction-settings', actorId: s.ids.hero, always: false, muted: ['shield'] }, s.player);
  assert.equal(listOf(s.player)[0].muted, true);
}));

test('an attack of a reaction tells how many dice to roll', () => on({ first: 'ogre' }, s => {
  s.edit((b, who) => { who('hero').vexTargets = { [s.ids.ogre]: 99 }; });
  s.act({ kind: 'event-report', event: 'leave-reach', source: 'own', moverId: s.ids.ogre, reactorIds: [s.ids.hero] });
  assert.equal(reply(s, { option: 'opportunity-attack' }, s.player).status, 200);
  const [question] = s.call('', {}, s.player).battle.flow.questions;
  assert.equal(question.kind, 'attack');
  assert.equal(question.hint.advantage, true, 'Vex');
  assert.equal(question.hint.disadvantage, false);
}));
