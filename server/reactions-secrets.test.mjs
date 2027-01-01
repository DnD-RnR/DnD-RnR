import assert from 'node:assert/strict';
import test from 'node:test';
import { scene } from './test-fixtures/scene.mjs';

// What only the GM knows never reaches a player, not even in a question, in the
// journal or in a number that lets one work it out. The monsters get numbers that
// appear nowhere else, and after every step everything a player receives is searched.
function on(options, work) { const s = scene(options); try { return work(s); } finally { s.db.close(); } }
const secret = /(?<![\w.])7[789]\d(?!\w|\.\d)/;
function guard(s) {
  const look = () => {
    for (const user of [s.player, s.other]) {
      const text = JSON.stringify(s.call('', {}, user)), at = text.search(secret);
      assert.equal(at, -1, `${user.name ?? user.id} sees: …${text.slice(Math.max(0, at - 160), at + 20)}`);
    }
  };
  const plan = (own = {}) => ({ ...own, forms: new Proxy({}, { get: (_, kind) => question => { look(); return own.forms?.[kind]?.(question); } }) });
  return { look, play: (body, own, user) => { const played = s.play(body, plan(own), user); look(); return played; }, answer: (result, own) => { const played = s.answer(result, plan(own)); look(); return played; } };
}
const seen = s => assert.match(JSON.stringify(s.call('', {}, s.gm)), secret, 'the GM has the number, so the search is not empty');
const fighter = { classId: 'fighter', subclass: 'Battle Master', level: 7, traits: { maneuvers: ['precision-attack'] }, weapons: ['longsword'] };
const questions = (s, user) => s.call('', {}, user).battle.flow?.questions ?? [];

test('the AC of a monster: no chance, no number, and the offer does not depend on it', () => on({ hero: fighter, friend: { classId: 'bard', level: 5, values: { cha: 16 } } }, s => {
  s.edit((b, f) => Object.assign(f('ogre'), { ac: 779, hp: 785, maxHp: 785, saves: { str: 771, dex: 771, con: 771, int: 771, wis: 771, cha: 771 } }));
  const safe = guard(s);
  seen(s); safe.look();
  s.act({ kind: 'attack', slot: 'action', targetId: s.ids.ogre, attackId: s.raw().fighters.find(f => f.id === s.ids.hero).attacks[0].id, roll: 5, attackRange: 'melee' }, s.player);
  const [question] = questions(s, s.player);
  assert.ok(question.options.some(option => option.id === 'precision-attack'), 'AC 779 cannot be reached, but the player is not told so');
  for (const option of question.options) assert.deepEqual([option.chance, option.helps], [undefined, undefined]);
  safe.answer(s.call('', {}, s.gm), { use: { hero: { 'precision-attack': {} } } });
}));

test('the saves of monsters against a spell: only their result is public', () => on({ hero: { classId: 'wizard', level: 9, values: { int: 18 }, spells: ['fireball'] }, foes: 2 }, s => {
  s.edit((b, f) => { for (const id of ['ogre', 'ogre2']) Object.assign(f(id), { hp: 790, maxHp: 790, saves: { ...f(id).saves, dex: 772 } }); });
  const safe = guard(s);
  safe.play({ kind: 'cast', spellId: 'fireball', slot: 'action', source: 'slot', level: 3, confirmed: true, targetIds: [s.ids.ogre, s.ids.ogre2] }, {}, s.player);
  safe.play({ kind: 'spell-save', targetId: s.ids.ogre, roll: 5 });
  seen(s);
  const { targets } = s.call('', {}, s.player).battle.pending;
  assert.deepEqual(targets, [{ id: s.ids.ogre, saved: true }, { id: s.ids.ogre2 }]);
  safe.play({ kind: 'spell-save', targetId: s.ids.ogre2, roll: 5 });
}));

test('the DC of a monster: the player rolls against a number known to the GM, and no chance betrays it', () => on({ foe: 'srd521-chain-devil', friend: { classId: 'bard', subclass: 'College of Lore', level: 9, values: { cha: 18 } }, hero: { resources: { bardicInspiration: { die: 8, expiresAt: Date.now() + 3_600_000 } } } }, s => {
  s.edit(b => { const text = JSON.stringify(b.monsterStatBlocks); b.monsterStatBlocks = JSON.parse(text.replace(/DC \d+/g, 'DC 778')); });
  const safe = guard(s), asked = [];
  s.answer(s.call('next')); s.answer(s.call('next'));
  safe.answer(s.call('next', {}, s.other), { use: { ogre: { 'monster-gaze': {} } }, forms: { save: question => { assert.equal(question.dc, 778, 'the GM sees it'); asked.push(...questions(s, s.player)); } } });
  assert.deepEqual(asked.map(question => [question.kind, question.dc]), [['save', null]]);
}));

test('effects that stay: the DC of a monster is removed, that of the party stays', () => on({}, s => {
  s.edit((b, f) => {
    f('hero').barbarianFears = [{ id: 'fear', sourceId: s.ids.ogre, dc: 776, endRound: 20, expiresAt: Date.now() + 60_000, lastSave: null }];
    f('hero').conditionSources = [{ id: 'fear', kind: 'frightened', sourceId: s.ids.ogre, sourceName: 'Ogr' }];
    f('hero').spellConditions = [{ kind: 'paralyzed', sourceId: s.ids.friend, dc: 14, save: 'wis', expiresRound: 20, concentrationKey: 'x' }];
  });
  guard(s).look(); seen(s);
  const hero = s.call('', {}, s.player).battle.fighters.find(f => f.id === s.ids.hero);
  assert.equal(hero.barbarianFears[0].dc, null);
}));

test('a player does not learn whose rolls somebody else wants to change, nor the settings of others', () => on({ friend: { classId: 'cleric', subclass: 'Light Domain', level: 5, values: { wis: 16 } } }, s => {
  s.act({ kind: 'reaction-settings', actorId: s.ids.friend, always: true, muted: [], chosen: ['warding-flare'] }, s.other);
  assert.ok(s.call('', {}, s.gm).battle.rollsLater[s.ids.ogre]);
  const view = s.call('', {}, s.player).battle;
  assert.deepEqual(Object.keys(view.rollsLater).filter(id => id !== s.ids.hero), []);
  const friend = view.fighters.find(f => f.id === s.ids.friend);
  for (const key of ['alwaysReactions', 'mutedReactions', 'askAlways', 'reactionList', 'orderedBy']) assert.equal(friend[key], undefined, key);
}));

test('the GM rolls for an absent player, but does not spend their limited abilities', () => on({ foe: 'srd521-chain-devil' }, s => {
  s.answer(s.call('next')); s.answer(s.call('next')); s.call('next', {}, s.other);
  const answer = body => s.call('act', { kind: 'flow-answer', flowId: s.raw().flow.id, key: s.raw().flow.questions[0].key, ...body }, s.gm);
  assert.equal(answer({ option: 'monster-gaze' }).status, 200);
  const roll = { confirmedTakeover: true, action: { roll: 12, roll2: 12 } };
  assert.match(answer({ ...roll, action: { ...roll.action, luckRoll: 5 } }).error, /decyduje tylko gracz/);
  assert.equal(answer(roll).status, 200);
}));
