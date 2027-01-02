import assert from 'node:assert/strict';
import test from 'node:test';
import { diceOnTable } from './active-battle.mjs';
import { scene } from './test-fixtures/scene.mjs';

// The exact moment of a prepared reaction, what the GM has said about positions, and
// answers that no longer fit the situation.
function on(options, work) { const s = scene(options); try { return work(s); } finally { s.db.close(); } }
const kinds = played => played.asked.map(question => question.kind);
const titles = played => played.asked.map(question => question.title);
const windows = played => played.asked.filter(question => question.kind === 'choice' && question.title.startsWith('Ready'));
const swing = q => ({ action: { attackId: q.attackIds[0], roll: 18, attackRange: 'melee' } });
const always = { reactionSettings: { always: true, muted: [] } };
const wizard = (spells, extra = {}) => ({ classId: 'wizard', level: 9, values: { int: 18 }, spells, ...extra });
const ready = (s, body, user = s.player) => { s.play({ kind: 'ready', response: 'attack', ...body }, {}, user); s.answer(s.call('next', {}, user)); };
const ogreCasts = (s, spellId = 'fireball', extra = {}) => ({ kind: 'monster-cast', actorId: s.ids.ogre, spellId, slot: 'action', level: 3, confirmedResources: true, usesSlot: false, ...extra });
const claw = (s, target = 'hero', extra = {}) => ({ kind: 'attack', slot: 'action', targetId: s.ids[target], attackRange: 'melee', attack: { id: 'club', name: 'Maczuga', bonus: 6, dice: 2, sides: 8, damageBonus: 4, type: 'obuchowe' }, ...extra });
const last = s => s.call('', {}, s.gm).battle.log.join('\n');

// 1. Ready
test('Ready on an attack: a prepared blow falls between two attacks of the same action', () => on({ foes: 2, first: 'ogre' }, s => {
  ready(s, { trigger: 'attack-ally' }, s.gm);
  s.edit((b, f) => { b.turn = b.fighters.indexOf(f('hero')); Object.assign(f('ogre2'), { hp: 90, maxHp: 90 }); });
  const own = { kind: 'attack', slot: 'action', targetId: s.ids.ogre2, attackId: s.fighter('hero').attacks[0].id, roll: 15, attackRange: 'melee' };
  s.play(own, {}, s.player);
  assert.ok(s.fighter('ogre').ready, 'the attack is not over without its damage');
  const played = s.damage({ use: { ogre: { ready: {} } } }, undefined, s.player);
  assert.equal(windows(played).length, 1);
  assert.ok(s.fighter('ogre2').damageTaken > 0, 'the blow that triggered it has landed');
  assert.ok(s.fighter('hero').hp < 60);
  assert.equal(s.raw().pending, null);
  s.play({ ...own, roll: 14 }, {}, s.player);
  assert.ok(s.raw().pending, 'the second attack of Extra Attack comes after the reaction');
  assert.equal(windows(s.damage({}, undefined, s.player)).length, 0);
}));

test('Ready on an attack: a miss ends the attack too', () => on({}, s => {
  ready(s, { trigger: 'attack-ally' });
  const played = s.play(claw(s, 'friend', { roll: 2 }), { use: { hero: { ready: {} } }, forms: { attack: swing } });
  assert.deepEqual(kinds(played).filter(kind => kind !== 'facts'), ['choice', 'attack', 'damage']);
}));

test('Ready tells the beginning of a casting from its end', () => {
  on({}, s => {
    ready(s, { trigger: 'casting' });
    const played = s.play(ogreCasts(s), { use: { hero: { ready: {} } }, forms: { attack: swing } });
    assert.deepEqual([played.asked[0].kind, played.asked[0].title], ['choice', 'Ogre rzuca Fireball (3. krąg)'], 'before anything else happens');
    assert.ok(s.fighter('ogre').damageTaken > 0);
    assert.equal(s.raw().pending.spellId, 'fireball', 'the spell goes on after the reaction');
    assert.deepEqual(s.play({ kind: 'resolve', note: 'Nic.' }).asked, [], 'used once');
  });
  on({}, s => {
    ready(s, { trigger: 'cast' });
    assert.deepEqual(s.play(ogreCasts(s)).asked, [], 'the casting has begun, not ended');
    assert.ok(s.fighter('hero').ready);
    const played = s.play({ kind: 'resolve', note: 'Nic.' }, { use: { hero: { ready: {} } }, forms: { attack: swing } });
    assert.equal(windows(played)[0]?.title, 'Ready: Ogre kończy rzucać czar');
    assert.ok(s.fighter('ogre').damageTaken > 0);
  });
});

test('Ready on a casting: a spell stopped by Counterspell has begun, but has not ended', () => {
  const counter = { use: { friend: { counterspell: {} } }, forms: { save: () => ({ action: { roll: 1 } }), attack: swing } };
  const friend = wizard(['counterspell'], { resources: always });
  on({ friend }, s => {
    ready(s, { trigger: 'cast' });
    s.edit((b, f) => { f('ogre').saves = { ...f('ogre').saves, con: 0 }; });
    const played = s.play(ogreCasts(s), { ...counter, use: { ...counter.use, hero: { ready: {} } } });
    assert.ok(titles(played).includes('rzut przeciw Counterspell'));
    assert.deepEqual(windows(played), []);
    assert.ok(s.fighter('hero').ready);
  });
  on({ friend }, s => {
    ready(s, { trigger: 'casting' });
    s.edit((b, f) => { f('ogre').saves = { ...f('ogre').saves, con: 0 }; });
    const played = s.play(ogreCasts(s), { ...counter, use: { ...counter.use, hero: { ready: {} } } });
    assert.ok(titles(played).includes('rzut przeciw Counterspell'));
    assert.equal(s.fighter('hero').ready, undefined);
    assert.ok(s.fighter('ogre').damageTaken > 0);
    assert.equal(s.raw().pending, null, 'no spell is left');
  });
});

test('Ready on a casting: a caster who falls does not finish the spell', () => on({}, s => {
  ready(s, { trigger: 'casting' });
  s.edit((b, f) => { f('ogre').hp = 1; });
  s.play(ogreCasts(s), { use: { hero: { ready: {} } }, forms: { attack: swing } });
  assert.equal(s.raw().pending, null);
  assert.ok(!s.fighter('ogre') || s.fighter('ogre').hp === 0);
}));

test('Ready on a casting: a released spell is settled before the spell that triggered it', () => on({ hero: wizard(['magic-missile']) }, s => {
  ready(s, { trigger: 'casting', response: 'spell', spellId: 'magic-missile', source: 'slot', level: 1 });
  s.play(ogreCasts(s), { use: { hero: { ready: {} } }, forms: { cast: () => ({ action: { targetIds: [s.ids.ogre, s.ids.ogre, s.ids.ogre] } }) } });
  assert.match(s.raw().pending.spellName ?? s.raw().pending.description, /Magic Missile/);
  s.edit((b, f) => { f('ogre').hp = 1; });
  while (s.raw().pending?.spellName === 'Magic Missile') { s.act({ kind: 'spell-defense', targetId: s.ids.ogre, multiplier: 1 }); s.play({ kind: 'spell-effect', targetId: s.ids.ogre, rolls: [4, 4, 4] }, {}, s.player); }
  assert.equal(s.raw().pending, null, 'the caster is dead, so Fireball never comes');
  assert.match(last(s), /nie może dokończyć czaru/);
}));

test('Ready on a casting: an action settled by the GM can spoil the spell', () => {
  for (const stops of [true, false]) on({}, s => {
    ready(s, { trigger: 'casting', response: 'action', readyAction: 'other', description: 'Zatykam mu usta' });
    const played = s.play(ogreCasts(s), { use: { hero: { ready: {} } }, forms: { form: () => ({ values: { stops } }) } });
    const form = played.asked.find(question => question.kind === 'form');
    assert.equal(form.to ?? null, null, 'the GM decides');
    assert.equal(s.raw().pending?.spellId, stops ? undefined : 'fireball');
    assert.equal(s.fighter('hero').reaction, 'Ready');
  });
});

test('Ready of a monster on the casting of a player: the GM decides, the player is told nothing before', () => on({ hero: wizard(['magic-missile']), first: 'ogre' }, s => {
  ready(s, { trigger: 'casting' }, s.gm);
  s.edit((b, f) => { b.turn = b.fighters.indexOf(f('hero')); });
  s.act({ kind: 'cast', spellId: 'magic-missile', slot: 'action', source: 'slot', level: 1, targetIds: [s.ids.ogre, s.ids.ogre, s.ids.ogre] }, s.player);
  const mine = s.call('', {}, s.player).battle;
  assert.deepEqual(mine.flow.questions, []);
  assert.doesNotMatch(JSON.stringify(mine.flow), /Ready/);
  assert.equal(mine.fighters.find(f => f.id === s.ids.ogre).ready, undefined);
  s.answer(s.call('', {}, s.gm), { use: { ogre: { ready: {} } } });
  assert.ok(s.fighter('hero').damageTaken > 0 || s.fighter('hero').hp < 60);
  assert.equal(s.raw().pending.spellName, 'Magic Missile');
}));

test('Ready during a move in stretches: the reaction comes after the stretch that triggers it, then the move goes on', () => on({}, s => {
  ready(s, { trigger: 'enter-reach' });
  assert.deepEqual(s.play({ kind: 'move', feet: 10 }).asked, []);
  const played = s.play({ kind: 'move', feet: 10, enters: [s.ids.hero] }, { use: { hero: { ready: {} } }, forms: { attack: swing } });
  assert.equal(s.fighter('ogre').moved, 20, 'the stretch is over');
  assert.equal(windows(played).length, 1);
  assert.deepEqual(s.play({ kind: 'move', feet: 10 }).asked, []);
  assert.equal(s.fighter('ogre').moved, 30);
}));

test('Ready during a special move: each stretch is answered before the next one', () => on({ hero: { level: 5 }, foes: 2 }, s => {
  // The hero moves with a prepared reaction; the second ogre waits for that.
  ready(s, { trigger: 'ogr krzyczy', response: 'move' });
  s.edit((b, f) => { f('ogre2').ready = { triggerId: 'enter-reach', trigger: 'przeciwnik wchodzi w mój zasięg', response: 'attack' }; });
  let stretch = 0;
  const order = [], played = s.play({ kind: 'ready-trigger', actorId: s.ids.hero }, { use: { hero: { ready: {} }, ogre2: { ready: {} } }, forms: {
    move: question => { order.push(`move ${question.used}`); return ++stretch <= 2 ? { action: { feet: 10 } } : { pass: true }; },
    form: () => ({ values: { leaves: [], enters: stretch === 1 ? [s.ids.ogre2] : [] } }),
    attack: question => { order.push('attack'); return undefined; } } });
  assert.ok(played.asked.length > 3);
  assert.deepEqual(order.slice(0, 3), ['move 0', 'attack', 'move 10']);
  assert.ok(s.fighter('hero').hp < 60);
}));

// 2. What the GM has said about the whole scene
const flare = { classId: 'cleric', subclass: 'Light Domain', level: 5, values: { wis: 20 } };
const together = (s, feet = 30) => s.act({ kind: 'close-together', feet });
const view = s => s.call('', {}, s.gm).battle.closeTogether;
// The ogre attacks the hero; the friend may use Warding Flare, which needs 30 feet and sight.
const askedAbout = (s, by = 'ogre', target = 'hero') => {
  s.edit((b, f) => { b.pending = null; b.turn = b.fighters.indexOf(f(by)); Object.assign(f(by), { action: '', attacksLeft: 0, usedWeapons: [] }); f('friend').reaction = ''; });
  s.set('friend', state => { state.pools = {}; });
  const played = s.play(claw(s, target, { rollLater: true }), { use: { friend: { 'warding-flare': {} } }, forms: { roll: () => ({ action: { roll: 1, roll2: 1 } }) } });
  assert.ok(played.asked.some(question => question.kind === 'choice'), 'the reaction was offered');
  return played.asked.filter(question => question.kind === 'facts').flatMap(question => question.facts);
};

test('positions of the whole scene: known between those who stand still, and never asked again', () => on({ friend: flare, foes: 2, first: 'ogre' }, s => {
  together(s);
  assert.deepEqual(view(s), { feet: 30, moved: [] });
  for (const by of ['ogre', 'ogre2', 'ogre']) assert.deepEqual(askedAbout(s, by), []);
  // The one who moves is asked about once more; the other ogre is not.
  s.edit((b, f) => { b.turn = b.fighters.indexOf(f('ogre')); });
  s.play({ kind: 'move', feet: 10 });
  assert.deepEqual(view(s).moved, [s.ids.ogre]);
  assert.deepEqual(askedAbout(s, 'ogre2'), [], 'nothing has changed between these two');
  assert.ok(askedAbout(s, 'ogre').length > 0);
  assert.deepEqual(askedAbout(s, 'ogre'), [], 'the new answer is kept as well');
}));

test('positions of the whole scene: a push, a fall, a flight and a teleport end them for the moved one only', () => {
  const ways = {
    flight: s => s.act({ kind: 'flight-state', actorId: s.ids.ogre, aloft: true }),
    push: s => s.edit((b, f) => { f('ogre').place = (f('ogre').place ?? 0) + 1; }),
  };
  for (const [name, move] of Object.entries(ways)) on({ friend: flare, foes: 2, first: 'ogre' }, s => {
    together(s); move(s);
    assert.deepEqual(view(s).moved, [s.ids.ogre], name);
    assert.deepEqual(askedAbout(s, 'ogre2'), [], name);
    assert.ok(askedAbout(s, 'ogre').length > 0, name);
  });
  on({ friend: { level: 20, feats: ['Boon of Dimensional Travel'] }, first: 'friend' }, s => {
    together(s);
    s.edit((b, f) => { b.turn = b.fighters.indexOf(f('friend')); Object.assign(f('friend'), { epicBoons: ['Boon of Dimensional Travel'], epicBlinkReady: true }); });
    s.play({ kind: 'epic-blink', actorId: s.ids.friend, confirmed: true }, {}, s.other);
    assert.deepEqual(view(s).moved, [s.ids.friend]);
  });
});

test('positions of the whole scene: a condition or an opaque cloud takes the sight away, not the distance', () => on({ friend: flare, first: 'ogre' }, s => {
  together(s);
  s.edit((b, f) => { f('ogre').conditionSources = [{ id: 'hide', kind: 'invisible', sourceId: s.ids.ogre, sourceName: 'Hide', speciesHide: true, dc: 15 }]; });
  assert.throws(() => askedAbout(s), /the reaction was offered/, 'nobody reacts to a creature in hiding that has to be seen');
  s.edit((b, f) => { f('ogre').conditionSources = []; });
  assert.deepEqual(askedAbout(s), []);
  s.edit((b, f) => { Object.assign(f('hero'), { concentration: 'Cloudkill', concentrationKey: 'c' }); b.spellZones = [{ concentrationKey: 'c', id: 'cloud', spellId: 'cloudkill', name: 'Cloudkill', sourceId: s.ids.hero, sourceName: 'Hero', dc: 15, memberIds: [s.ids.ogre], spec: {}, triggered: {} }]; });
  assert.equal(view(s).moved.length, 3, 'the cloud may stand between any two of them');
  assert.deepEqual(askedAbout(s).map(fact => /widzi/.test(fact)), [true]);
  together(s);
  assert.deepEqual([view(s).moved, askedAbout(s)], [[], []], 'the GM has looked at the scene again');
}));

test('positions of the whole scene: a creature that comes later is not covered, and players learn nothing', () => on({ friend: flare, first: 'ogre' }, s => {
  together(s);
  s.edit(b => { const ogre = b.fighters.find(f => f.id === s.ids.ogre); b.fighters.push({ ...structuredClone(ogre), id: 'late', name: 'Late' }); });
  s.ids.late = 'late';
  assert.deepEqual(view(s).moved, ['late']);
  assert.ok(askedAbout(s, 'late').length > 0);
  assert.deepEqual(askedAbout(s, 'ogre'), []);
  for (const user of [s.player, s.other]) assert.equal(s.call('', {}, user).battle.closeTogether, undefined);
}));

// 3. Answers that no longer fit
const flow = s => s.raw().flow;
const reply = (s, body, user = s.gm) => s.call('act', { kind: 'flow-answer', flowId: flow(s).id, key: flow(s).questions[0].key, ...body }, user);
const question = s => flow(s).questions[0];

test('an answer fits only the question it was given to: another bonus, value or target asks again', async () => {
  const { signature } = await import('./reactions/flow.mjs');
  const asked = { kind: 'choice', to: 'a', title: 'Atak trafia', detail: '', subject: ['x', 'y'], options: [{ id: 'shield', name: 'Shield', cost: 'reakcja', price: 1, fields: [{ id: 'level', type: 'select', value: 1, options: [{ value: 1, label: '1. krąg' }] }] }], pass: true };
  const changed = change => { const other = structuredClone(asked); change(other); return signature(other) !== signature(asked); };
  for (const change of [q => { q.subject = ['x', 'z']; }, q => { q.options[0].fields[0].value = 2; }, q => { q.options[0].fields[0].options[0].value = 2; }, q => { q.options[0].cost = 'bez kosztu'; }, q => { q.options[0].price = 0; }, q => { q.dc = 15; }, q => { q.bonus = 2; }, q => { q.pass = false; }])
    assert.ok(changed(change), String(change));
  assert.ok(!changed(q => { Object.assign(q, { key: '9:choice:a', castingId: 'new', rollId: 'new', thrown: { roll: 4 } }); }), 'names made anew change nothing');
});

// A check of a bard who can still add a die: the roll, then the decision about the die.
const bard = { hero: { classId: 'bard', subclass: 'College of Lore', level: 14, values: { cha: 18 } } };
const checking = (s, roll = 8) => {
  s.act({ kind: 'ability-check', actorId: s.ids.hero, skill: 'athletics', dc: 15, rollLater: true }, s.player);
  if (question(s).kind === 'choice') reply(s, { pass: true }, s.player);
  assert.equal(question(s).kind, 'roll');
  assert.equal(reply(s, { action: { roll } }, s.player).status, 200);
  assert.ok(question(s).options.some(option => option.id === 'peerless-skill'));
};

test('a changed situation: the decision is made again, and the roll in front of it stays', () => on(bard, s => {
  checking(s);
  const { detail } = question(s);
  s.edit((b, f) => { f('hero').exhaustion = 1; });
  assert.equal(reply(s, { option: 'peerless-skill', values: {} }, s.player).status, 200);
  assert.equal(question(s)?.kind, 'choice', 'the die has not been spent on the old numbers');
  assert.notEqual(question(s).detail, detail);
  assert.equal(s.resources('hero').bardicSpent ?? 0, 0);
  assert.equal(s.call('', {}, s.player).battle.flow.again, true, 'the player is told why the question is put again');
  assert.equal(s.call('act', { kind: 'flow-undo', flowId: flow(s).id }, s.gm).status, 409, 'the roll has been seen');
}));

test('a changed situation: a die that has been seen cannot be thrown again for a better result', () => on(bard, s => {
  checking(s, 2);
  // Now the same check has Disadvantage: another question about the dice, but not another first die.
  s.edit((b, f) => { f('hero').manualConditions = ['poisoned']; });
  s.set('hero', state => { state.manualConditions = ['poisoned']; });
  assert.equal(reply(s, { option: 'peerless-skill', values: {} }, s.player).status, 200);
  const [asked] = s.call('', {}, s.player).battle.flow.questions;
  assert.deepEqual([asked.kind, asked.dice, asked.thrown], ['roll', 2, { roll: 2 }]);
  assert.equal(reply(s, { action: { roll: 20, roll2: 20 } }, s.player).status, 200);
  s.answer(s.call('', {}, s.gm));
  assert.ok(s.fighter('hero').lastAbilityCheck.total < 10, 'the twenty does not replace the two');
}));

test('the sheet cannot be changed while somebody decides about dice that have been thrown', () => on({ hero: wizard(['shield']), first: 'ogre' }, s => {
  assert.equal(diceOnTable(s.db, 1), false);
  s.act(claw(s, 'hero', { roll: 10 }));
  assert.equal(question(s)?.kind, 'choice');
  assert.equal(diceOnTable(s.db, 1), true);
  s.answer(s.call('', {}, s.gm));
  assert.equal(diceOnTable(s.db, 1), false);
}));

test('the sheet can be changed while an action has only been declared', () => on({ friend: flare, first: 'ogre' }, s => {
  s.act(claw(s, 'hero', { rollLater: true }));
  assert.ok(question(s));
  assert.equal(diceOnTable(s.db, 1), false);
}));
