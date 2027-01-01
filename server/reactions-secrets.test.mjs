import assert from 'node:assert/strict';
import test from 'node:test';
import { publicCaster } from './spell-resources.mjs';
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

// A DC is shown only when it certainly comes from the party.
test('Counterspell of a monster: the caster rolls against a DC known to the GM', () => on({ hero: { classId: 'wizard', level: 5, values: { int: 16 }, spells: ['magic-missile'], feats: ['War Caster'] } }, s => {
  s.edit((b, f) => Object.assign(f('ogre'), { counterspellDC: 777 }));
  const safe = guard(s), asked = [];
  const cast = s.call('act', { kind: 'cast', spellId: 'magic-missile', slot: 'action', source: 'slot', level: 1, targetIds: [s.ids.ogre, s.ids.ogre, s.ids.ogre] }, s.player);
  assert.equal(cast.status, 200, cast.error);
  safe.answer(cast, { use: { ogre: { counterspell: {} } }, forms: { save: question => { assert.equal(question.dc, 777, 'the GM sees it'); asked.push(...questions(s, s.player)); } } });
  assert.deepEqual(asked.map(question => [question.kind, question.dc]), [['save', null]]);
  assert.match(asked[0].title, /Counterspell/);
}));

test('Sanctuary: the DC of a monster stays with the GM, that of the party is shown', () => {
  const ward = (source, extra = {}) => ({ id: 'ward', castingId: 'c', spellId: 'sanctuary', name: 'Sanctuary', dc: 776, modifiers: {}, sourceName: 'x', sourceFighterId: source, sourceInitiative: 1, expiresAt: Date.now() + 60_000, endRound: 20, ...extra });
  const attack = s => ({ kind: 'attack', slot: 'action', targetId: s.ids.ogre, attackId: s.raw().fighters.find(f => f.id === s.ids.hero).attacks[0].id, rollLater: true, attackRange: 'melee' });
  const pending = s => s.call('', {}, s.player).battle.pending;
  for (const gone of [false, true]) on({ hero: fighter }, s => {
    s.edit((b, f) => { f('ogre').timedEffects = [ward(gone ? 'left the battle' : s.ids.ogre)]; });
    const safe = guard(s);
    s.act(attack(s), s.player); safe.look(); seen(s);
    assert.deepEqual([pending(s).kind, pending(s).dc], ['sanctuary', null]);
    safe.play({ kind: 'sanctuary-save', roll: 2 }, {}, s.player);
    assert.deepEqual([pending(s).stage, pending(s).dc], ['choice', null]);
  });
  on({ hero: fighter }, s => {
    s.edit((b, f) => { f('ogre').timedEffects = [ward(s.ids.friend, { sourceCharacterId: 2, dc: 14 })]; });
    s.act(attack(s), s.player);
    assert.equal(pending(s).dc, 14);
  });
});

test('an effect whose source has left the battle or is not known: its DC stays with the GM', () => on({}, s => {
  const timed = { id: 't', castingId: 'c', spellId: 'hold-person', name: 'Hold Person', modifiers: { condition: 'paralyzed', repeatSave: 'wis' }, endRound: 20, expiresAt: Date.now() + 60_000 };
  s.edit((b, f) => {
    f('hero').barbarianFears = [{ id: 'fear', sourceId: 'gone', dc: 776, endRound: 20, expiresAt: Date.now() + 60_000, lastSave: null }];
    f('hero').conditionSources = [{ id: 'fear', kind: 'frightened', sourceId: 'gone', sourceName: 'Ogr' }, { id: 'grip', kind: 'grappled', sourceId: 'gone', sourceName: 'Ogr', escapeDC: 775 }, { id: 'hold', kind: 'grappled', sourceId: s.ids.friend, sourceCharacterId: 2, sourceName: 'Other', escapeDC: 15 }];
    f('hero').spellConditions = [{ kind: 'paralyzed', dc: 774, save: 'wis', expiresRound: 20, concentrationKey: 'x' }];
    b.spellZones = [{ id: 'web', spellId: 'web', name: 'Web', sourceId: 'gone', dc: 773, memberIds: [], restrainedIds: [], spec: {}, triggered: {} }];
  });
  // The sheet keeps the effects as well, and the player reads it directly.
  s.set('hero', state => { state.activeEffects = [{ ...timed, dc: 772, attack: 771, sourceFighterId: 'gone', sourceCharacterId: null }, { ...timed, id: 'own', castingId: 'own', dc: 13, sourceCharacterId: 2 }]; });
  guard(s).look(); seen(s);
  const hero = s.call('', {}, s.player).battle.fighters.find(f => f.id === s.ids.hero);
  assert.deepEqual(hero.conditionSources.filter(entry => entry.kind === 'grappled').map(entry => entry.escapeDC), [null, 15]);
  const sheet = publicCaster(s.db, 1);
  assert.doesNotMatch(JSON.stringify(sheet.activeEffects), secret);
  assert.ok(sheet.activeEffects.some(effect => effect.dc === 13), 'the DC of the party is shown');
}));

test('an escape from the grapple of a monster: no DC in the window, in the result or in the journal', () => on({ hero: { ...fighter, level: 5 } }, s => {
  const hold = [{ id: 'grip', kind: 'grappled', sourceId: s.ids.ogre, sourceName: 'Ogre', escapeDC: 97 }];
  s.edit((b, f) => { f('hero').conditionSources = hold; });
  s.set('hero', state => { state.conditionSources = hold; });
  const look = () => { for (const user of [s.player, s.other]) { const { id, startedAt, ...battle } = s.call('', {}, user).battle; assert.doesNotMatch(JSON.stringify(battle), /(?<![\w-])97(?![\w-])/); } };
  look();
  s.play({ kind: 'grapple-escape', actorId: s.ids.hero, effectId: 'grip', skill: 'athletics', roll: 5 }, {}, s.player); look();
  assert.equal(s.call('', {}, s.gm).battle.fighters.find(f => f.id === s.ids.hero).lastAbilityCheck.dc, 97, 'the GM sees it');
  s.play({ kind: 'tactical-mind', actorId: s.ids.hero, roll: 3 }, {}, s.player); look();
  assert.match(s.call('', {}, s.player).battle.log.join('\n'), /Tactical Mind, wynik \d+ —/);
}));

test('Shield of a monster: the journal does not tell its AC', () => on({ hero: fighter, foe: 'srd521-mage' }, s => {
  const { attacks: [attack] } = s.fighter('hero');
  s.edit((b, f) => { f('ogre').ac = attack.bonus + 10; });
  s.play({ kind: 'attack', slot: 'action', targetId: s.ids.ogre, attackId: attack.id, roll: 11, attackRange: 'melee' }, { use: { ogre: { shield: {} } } }, s.player);
  for (const user of [s.player, s.other, s.gm]) {
    const lines = s.call('', {}, user).battle.log.filter(line => /Shield/.test(line)).join('\n');
    assert.match(lines, /atak chybia/);
    assert.doesNotMatch(lines, /KP \d/);
  }
}));
