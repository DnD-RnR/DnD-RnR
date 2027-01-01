import assert from 'node:assert/strict';
import test from 'node:test';
import { scene } from './test-fixtures/scene.mjs';

const kinds = asked => asked.map(question => question.kind);
function on(options, work) { const s = scene(options); try { work(s); } finally { s.db.close(); } }
const caster = { classId: 'wizard', level: 9, values: { int: 18 }, spells: ['hold-person', 'magic-missile', 'burning-hands', 'counterspell', 'shield'], selections: { cantrips: ['fire-bolt'] } };
const ready = (s, body) => s.play({ kind: 'ready', trigger: 'enter-reach', ...body }, {}, s.player);
const trigger = (s, plan, user = s.gm) => s.play({ kind: 'ready-trigger', actorId: s.ids.hero }, plan, user);

test('Ready: one attack after the trigger; an ignored trigger keeps it until the next own turn', () => on({}, s => {
  assert.equal(s.call('act', { kind: 'ready', trigger: ' ', response: 'attack' }, s.player).status, 409, 'a trigger is needed');
  assert.equal(s.call('act', { kind: 'ready-trigger', actorId: s.ids.hero }).status, 409, 'nothing is ready yet');
  ready(s, { response: 'attack' });
  assert.equal(s.fighter('hero').action, 'Ready');
  assert.equal(s.call('act', { kind: 'ready', trigger: 'opens', response: 'attack' }, s.player).status, 409, 'one action');
}));

test('Ready: the GM or the player says that the trigger has happened, and the GM has the last word', () => on({}, s => {
  ready(s, { trigger: 'ogr sięga po dźwignię', response: 'attack' });
  s.call('next', {}, s.player);
  let played = trigger(s, { facts: false }, s.player);
  assert.deepEqual(kinds(played.asked), ['facts']);
  assert.match(played.asked[0].facts[0], /sięga po dźwignię/);
  assert.ok(s.fighter('hero').ready, 'still ready');
  played = trigger(s, {});
  assert.deepEqual(kinds(played.asked), ['choice'], 'the GM is not asked about their own report');
  assert.ok(s.fighter('hero').ready, 'the player has ignored it');
  played = trigger(s, { use: { hero: { ready: { target: s.ids.ogre } } }, forms: { attack: q => ({ action: { attackId: q.attackIds[0], roll: 18, attackRange: 'melee' } }) } });
  assert.deepEqual(kinds(played.asked), ['choice', 'attack', 'damage']);
  assert.equal(s.fighter('hero').ready, undefined);
  assert.equal(s.fighter('hero').reaction, 'Ready');
  assert.ok(s.fighter('ogre').damageTaken > 0);
}));

test('Ready: a move up to the Speed, and the readiness ends at the start of the next own turn', () => on({}, s => {
  ready(s, { response: 'move' });
  s.answer(s.call('next', {}, s.player));
  const { asked } = trigger(s, { use: { hero: { ready: {} } }, forms: { move: q => ({ action: { feet: q.limits.walk - q.used } }) } });
  assert.deepEqual(asked.find(q => q.kind === 'move').limits, { walk: 30 });
  s.answer(s.call('next')); s.answer(s.call('next'));
  ready(s, { response: 'action', readyAction: 'other', description: 'Pociągam za dźwignię' });
  for (let i = 0; i < 3; i++) s.answer(s.call('next'));
  assert.equal(s.fighter('hero').ready, undefined);
  assert.equal(s.call('act', { kind: 'ready-trigger', actorId: s.ids.hero }).status, 409);
}));

test('Ready: a spell pays its slot and takes concentration now, and its targets are chosen on release', () => on({ hero: caster }, s => {
  s.edit((b, f) => { f('hero').concentration = 'Bless'; f('hero').concentrationKey = 'old'; });
  ready(s, { response: 'spell', spellId: 'magic-missile', source: 'slot', level: 1 });
  assert.equal(s.resources('hero').spent[0], 1);
  assert.match(s.fighter('hero').concentration, /Ready: Magic Missile/, 'the earlier concentration has ended');
  s.answer(s.call('next', {}, s.player));
  trigger(s, { use: { hero: { ready: {} } }, forms: { cast: q => { assert.deepEqual([q.spells, q.paid], [['magic-missile'], { level: 1, source: 'slot' }]); return { action: { targetIds: [s.ids.ogre, s.ids.ogre, s.ids.ogre] } }; } } });
  assert.equal(s.resources('hero').spent[0], 1, 'paid once');
  assert.equal(s.fighter('hero').concentration, null);
  assert.equal(s.fighter('hero').reaction, 'Ready');
  assert.match(s.raw().pending.spellName ?? s.raw().pending.description, /Magic Missile/);
}));

test('Ready: a concentration spell is concentrated on again once released, and is lost with broken concentration', () => {
  on({ hero: caster }, s => {
    ready(s, { response: 'spell', spellId: 'hold-person', source: 'slot', level: 2 });
    s.answer(s.call('next', {}, s.player));
    trigger(s, { use: { hero: { ready: {} } }, forms: { cast: () => ({ action: { targetIds: [s.ids.friend], conditionChoice: 'paralyzed', confirmedHumanoid: true } }) } });
    assert.equal(s.fighter('hero').concentration, 'Hold Person');
    assert.equal(s.raw().pending.spellId, 'hold-person');
  });
  on({ hero: caster }, s => {
    ready(s, { response: 'spell', spellId: 'burning-hands', source: 'slot', level: 1 });
    s.act({ kind: 'end-concentration' }, s.player);
    assert.equal(s.fighter('hero').ready, undefined);
    assert.match(s.call().battle.log.join('\n'), /przepada razem z koncentracją/);
    assert.equal(s.resources('hero').spent[0], 1, 'the slot is gone');
  });
});

test('Ready: Counterspell answers the casting, not the release', () => on({ hero: caster, friend: { ...caster, resources: { reactionSettings: { always: true, muted: [] } } } }, s => {
  const first = s.play({ kind: 'ready', trigger: 'casting', response: 'spell', spellId: 'fire-bolt', source: 'cantrip', level: 0 }, {}, s.player);
  assert.deepEqual(first.options.map(option => `${option.by}:${option.id}`), ['friend:counterspell']);
  s.answer(s.call('next', {}, s.player));
  const { options } = trigger(s, { use: { hero: { ready: {} } }, forms: { cast: () => ({ action: { targetIds: [s.ids.ogre] } }) } });
  assert.ok(!options.some(option => option.id === 'counterspell'));
}));

test('Ready: a countered casting costs the action, but not the slot, and nothing is held', () => on({ hero: caster, friend: { ...caster, resources: { reactionSettings: { always: true, muted: [] } } } }, s => {
  s.play({ kind: 'ready', trigger: 'casting', response: 'spell', spellId: 'magic-missile', source: 'slot', level: 1 }, { use: { friend: { counterspell: {} } }, forms: { save: () => ({ action: { roll: 1 } }) } }, s.player);
  assert.equal(s.fighter('hero').action, 'Ready');
  assert.equal(s.fighter('hero').ready, undefined);
  assert.equal(s.fighter('hero').concentration, null);
  assert.equal(s.resources('hero').spent[0], 0);
}));

test('a reaction described by the player is used only after the GM confirms its trigger', () => on({}, s => {
  const request = { kind: 'request', slot: 'reaction', actorId: s.ids.hero, description: 'Zatrzaskuję drzwi' };
  s.play(request, { facts: false }, s.player);
  assert.equal(s.fighter('hero').reaction, '');
  assert.equal(s.raw().pending, null);
  assert.match(s.call().battle.log.at(-1), /Nic nie zostało zużyte/);
  s.play(request, {}, s.player);
  assert.equal(s.fighter('hero').reaction, 'Rozstrzyga GM');
  assert.equal(s.raw().pending.kind, 'request');
}));

test('what the GM reports: rolls and attacks made outside the application', () => on({ hero: { classId: 'cleric', subclass: 'Light Domain', level: 6, values: { wis: 16 } }, friend: { classId: 'bard', subclass: 'College of Lore', level: 7, values: { cha: 16 } } }, s => {
  const report = body => ({ kind: 'event-report', ...body });
  assert.equal(s.call('act', report({ event: 'before-roll', roll: 'attack', actorId: s.ids.ogre, targetId: s.ids.friend }), s.player).status, 409, 'only the GM');
  const flare = s.play(report({ event: 'before-roll', roll: 'attack', actorId: s.ids.ogre, targetId: s.ids.friend }), { use: { hero: { 'warding-flare': {} } } });
  assert.match(flare.battle && s.call().battle.log.at(-1), /utrudnienie/);
  // The DC is known only to the GM: the player sees no chance, and the GM says what the new total means.
  const words = s.play(report({ event: 'result', roll: 'check', ability: 'dex', results: [{ targetId: s.ids.ogre, natural: 12, total: 14, success: true }] }), { use: { friend: { 'cutting-words-check': {} } }, facts: q => !/Nowy wynik/.test(q.facts[0]) });
  assert.equal(words.options[0].chance, undefined);
  assert.match(words.asked.at(-1).title, /z 14 na/);
  assert.match(s.call().battle.log.at(-1), /porażka/);
  assert.equal(s.call('act', report({ event: 'result', roll: 'save', ability: 'dex', dc: 15, results: [{ targetId: s.ids.ogre, natural: 12, total: 14, success: true }] })).status, 409, 'the result has to match the DC');
  const charm = s.play(report({ event: 'result', roll: 'save', ability: 'wis', dc: 15, conditions: ['charmed'], results: [{ targetId: s.ids.hero, natural: 3, total: 6, success: false }, { targetId: s.ids.friend, natural: 2, total: 3, success: false }] }), {});
  assert.equal(charm.options.length, 0, 'the bard has used the reaction');
  const strike = s.play(report({ event: 'attack', actorId: s.ids.ogre, targetId: s.ids.hero, reason: 'Akcja legendarna' }), {});
  assert.deepEqual(kinds(strike.asked).slice(0, 1), ['attack']);
  assert.equal(s.fighter('ogre').action, '');
  assert.equal(s.fighter('ogre').reaction, '');
}));

test('settings of reactions: ask about every legal one, or never about some', () => on({ hero: caster, first: 'ogre' }, s => {
  const settings = body => ({ kind: 'reaction-settings', actorId: s.ids.hero, always: false, muted: [], ...body });
  assert.equal(s.call('act', settings({}), s.other).status, 409);
  assert.equal(s.call('act', settings({ muted: ['nic'] }), s.player).status, 409);
  s.act(settings({ always: true }), s.player);
  const hit = s.strike('hero', {}, { roll: 19 });
  assert.deepEqual(hit.options.map(option => [option.id, option.helps]), [['shield', false]], 'legal, although it stops nothing now');
  s.damage();
  assert.deepEqual(s.resources('hero').reactionSettings, { always: true, muted: [] }, 'kept between battles');
  s.act(settings({ muted: ['shield'] }), s.player);
  s.answer(s.call('next')); s.answer(s.call('next')); s.answer(s.call('next'));
  assert.deepEqual(s.strike('hero', {}, { roll: 10 }).options, []);
}));

// The application notices by itself what passes through it, and only that.
const swing = q => ({ action: { attackId: q.attackIds[0], roll: 18, attackRange: 'melee' } });
const windows = played => played.asked.filter(q => q.title.startsWith('Ready'));
const club = (s, target, extra = {}) => ({ kind: 'attack', slot: 'action', targetId: s.ids[target], attackRange: 'melee', roll: 15, attack: { id: 'club', name: 'Maczuga', bonus: 6, dice: 1, sides: 4, damageBonus: 0, type: 'obuchowe' }, ...extra });

test('a known trigger is kept under its identifier; own words stay for the GM', () => on({}, s => {
  ready(s, { trigger: 'attack-ally', response: 'attack' });
  assert.deepEqual([s.fighter('hero').ready.triggerId, s.fighter('hero').ready.trigger], ['attack-ally', 'przeciwnik atakuje sojusznika']);
  on({}, other => {
    ready(other, { trigger: 'przeciwnik atakuje sojusznika', response: 'attack' });
    assert.equal(other.fighter('hero').ready.triggerId, null, 'the same words are not recognised');
    other.answer(other.call('next', {}, other.player));
    assert.deepEqual(windows(other.play(club(other, 'friend'))), []);
  });
}));

test('Ready recognises an attack on an ally, after the whole attack, and asks the GM only what is not known', () => on({ foes: 2 }, s => {
  ready(s, { trigger: 'attack-ally', response: 'attack' });
  s.answer(s.call('next', {}, s.player));
  s.act(club(s, 'hero')); s.damage(); // an attack on oneself is not an attack on an ally
  assert.ok(s.fighter('hero').ready);
  s.edit((b, f) => { f('ogre').action = ''; f('ogre').attacksLeft = 0; f('ogre').usedWeapons = []; });
  assert.deepEqual(s.play(club(s, 'friend')).asked, [], 'first the damage of the trigger');
  const hp = s.fighter('friend').hp, played = s.damage({ use: { hero: { ready: {} } }, forms: { attack: swing } });
  assert.ok(s.fighter('friend').hp < hp);
  const [question] = windows(played);
  assert.equal(question.to, s.ids.hero);
  assert.match(question.title, /atakuje/);
  assert.equal(question.options[0].fields[0].value, s.ids.ogre, 'the attacker is suggested');
  assert.deepEqual(played.asked.filter(q => q.kind === 'facts').map(q => q.facts.length), [1]);
  assert.equal(s.fighter('hero').reaction, 'Ready');
  assert.equal(s.fighter('hero').ready, undefined);
}));

test('an ignored trigger keeps the readiness, and a refusal of the GM costs nothing', () => on({ foes: 2 }, s => {
  ready(s, { trigger: 'attack-ally', response: 'attack' });
  s.answer(s.call('next', {}, s.player));
  s.play(club(s, 'friend')); let played = s.damage();
  assert.equal(windows(played).length, 1);
  s.answer(s.call('next')); s.answer(s.call('next', {}, s.other));
  assert.ok(s.fighter('hero').ready && !s.fighter('hero').reaction);
  s.play(club(s, 'friend')); played = s.damage({ use: { hero: { ready: {} } }, facts: false });
  assert.equal(windows(played).length, 1);
  assert.ok(s.fighter('hero').ready && !s.fighter('hero').reaction);
}));

test('Ready recognises a spell, a move into reach and a teleport of an enemy', () => {
  on({}, s => {
    ready(s, { trigger: 'casting', response: 'move' });
    s.answer(s.call('next', {}, s.player));
    assert.deepEqual(s.play({ kind: 'monster-cast', actorId: s.ids.ogre, spellId: 'fireball', slot: 'action', level: 3, confirmedResources: true, usesSlot: false }).asked, [], 'first the spell itself');
    const played = s.play({ kind: 'resolve', note: 'Nic nie trafiono.' }, { use: { hero: { ready: {} } }, forms: { move: () => ({ pass: true }) } });
    assert.equal(windows(played)[0]?.title, 'Ready: Ogre rzuca czar');
  });
  on({}, s => {
    ready(s, { trigger: 'enter-reach', response: 'attack' });
    s.answer(s.call('next', {}, s.player));
    assert.deepEqual(s.play({ kind: 'move', feet: 10 }).asked, [], 'the GM has named nobody');
    const played = s.play({ kind: 'move', feet: 10, enters: [s.ids.hero] }, { use: { hero: { ready: {} } }, forms: { attack: swing } });
    assert.deepEqual(kinds(played.asked), ['choice', 'attack', 'damage']);
  });
  on({ first: 'ogre', friend: { level: 20, feats: ['Boon of Dimensional Travel'] } }, s => {
    s.act({ kind: 'ready', trigger: 'enter-reach', response: 'attack' });
    s.answer(s.call('next'));
    s.edit((b, f) => { b.turn = b.fighters.indexOf(f('friend')); Object.assign(f('friend'), { epicBoons: ['Boon of Dimensional Travel'], epicBlinkReady: true }); });
    const played = s.play({ kind: 'epic-blink', actorId: s.ids.friend, confirmed: true }, { use: { ogre: { ready: {} } }, forms: { form: q => q.fields[0].id === 'enters' && { values: { enters: [s.ids.ogre] } } } }, s.other);
    assert.deepEqual(kinds(played.asked), ['form', 'choice', 'attack', 'damage'], 'a teleport names nobody, so the GM is asked');
  });
});

test('a player who walks up to a prepared monster: the GM is asked, the player is told nothing', () => on({ first: 'ogre' }, s => {
  s.act({ kind: 'ready', trigger: 'enter-reach', response: 'attack' });
  s.answer(s.call('next'));
  // The order is ogre, hero, friend or ogre, friend, hero.
  const who = s.raw().fighters[s.raw().turn].id === s.ids.hero ? ['hero', s.player] : ['friend', s.other];
  s.act({ kind: 'move', feet: 10 }, who[1]);
  const mine = s.call('', {}, who[1]).battle;
  assert.deepEqual(mine.flow.questions, []);
  assert.ok(!JSON.stringify(mine).includes('zasięg wchodzi'), 'the plan of a monster is not betrayed');
  const played = s.answer(s.call('', {}, s.gm), { use: { ogre: { ready: {} } }, forms: { form: () => ({ values: { enters: [s.ids.ogre] } }), attack: () => undefined } });
  assert.deepEqual(kinds(played.asked), ['form', 'choice', 'attack', 'damage']);
  assert.equal(s.fighter(who[0]).moved, 10);
}));
