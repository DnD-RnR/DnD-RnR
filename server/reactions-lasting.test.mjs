import assert from 'node:assert/strict';
import test from 'node:test';
import { scene } from './test-fixtures/scene.mjs';
import { casterData, passTime, publicCaster, resourceState } from './spell-resources.mjs';
import { timedAc } from '../shared/timed-effects.mjs';

function on(options, work) { const s = scene(options); try { return work(s); } finally { s.db.close(); } }
const caster = (classId, level, spells, rest = {}) => ({ classId, level, spells, values: { str: 10, dex: 14, con: 14, int: 18, wis: 18, cha: 18, hp: 60, maxHp: 60 }, ...rest });
const cast = (s, spellId, level, body = {}, plan = {}, user = s.player) => s.play({ kind: 'cast', slot: 'action', spellId, source: 'slot', level, targetIds: [], ...body }, plan, user);
const effect = (s, who, spellId) => s.fighter(who).timedEffects?.find(e => e.spellId === spellId);
const refused = (s, body, user = s.player, pattern = /./) => { const result = s.call('act', body, user); assert.equal(result.status, 409, JSON.stringify(body)); assert.match(result.error, pattern); };
const settle = (s, target, rolls, plan) => { s.act({ kind: 'spell-defense', targetId: target, multiplier: 1 }); return s.play({ kind: 'spell-effect', rolls }, plan, s.player); };
const taken = (s, who) => s.fighter(who).damageTaken ?? 0;

test('Magic Missile: darts are shared out, one creature is hurt once, and Shield stops them all', () => {
  on({ hero: caster('wizard', 5, ['magic-missile']), foes: 2 }, s => {
    refused(s, { kind: 'cast', slot: 'action', spellId: 'magic-missile', source: 'slot', level: 2, targetIds: [s.ids.ogre] });
    cast(s, 'magic-missile', 2, { targetIds: [s.ids.ogre, s.ids.ogre2, s.ids.ogre, s.ids.ogre] });
    s.act({ kind: 'spell-defense', targetId: s.ids.ogre2, multiplier: 1 });
    settle(s, s.ids.ogre, [1, 4, 2, 3]);
    assert.equal(taken(s, 'ogre'), 1 + 2 + 3 + 3);
    assert.equal(taken(s, 'ogre2'), 5);
  });
  on({ hero: caster('wizard', 5, ['magic-missile']), friend: caster('wizard', 5, ['shield']) }, s => {
    s.edit((b, f) => { f('friend').askAlways = true; });
    const { options, battle } = cast(s, 'magic-missile', 1, { targetIds: [s.ids.friend, s.ids.ogre, s.ids.friend] }, { use: { friend: { 'shield-missiles': {} } } });
    assert.ok(options.some(option => option.id === 'shield-missiles'));
    assert.deepEqual(battle.pending.darts, [s.ids.ogre]);
    assert.deepEqual(battle.pending.targets, [{ id: s.ids.ogre }]);
    assert.equal(s.fighter('friend').ac, 20);
  });
});

test('REA-11: all darts that hit one creature call for one concentration save, against half of their sum', () => on({ hero: caster('wizard', 17, ['magic-missile']), foes: 2, friend: caster('wizard', 9, ['bless']) }, s => {
  s.edit((b, f) => { for (const [who, key] of [['friend', 'a']]) Object.assign(f(who), { concentration: 'Bless', concentrationKey: key }); f('friend').hp = f('friend').maxHp = 90; });
  s.set('friend', state => Object.assign(state, { concentration: 'Bless', concentrationKey: 'a' }));
  const mine = s.ids.friend, darts = [...Array(9).fill(mine), s.ids.ogre, s.ids.ogre2];
  cast(s, 'magic-missile', 9, { targetIds: darts });
  for (const id of [s.ids.ogre, s.ids.ogre2]) s.act({ kind: 'spell-defense', targetId: id, multiplier: 1 });
  settle(s, mine, Array(11).fill(4), {});
  assert.equal(s.fighter('friend').hp, 90 - 9 * 5);
  assert.deepEqual([s.fighter('friend').concentrationChecks, s.fighter('friend').concentrationDC], [[22], 22], 'not nine saves of 10');
  assert.equal(taken(s, 'ogre'), 5);
}));

test('REA-11: several parts of one reported event are also one save', () => on({ hero: caster('wizard', 9, ['bless']) }, s => {
  s.edit((b, f) => Object.assign(f('hero'), { concentration: 'Bless', concentrationKey: 'a' }));
  s.set('hero', state => Object.assign(state, { concentration: 'Bless', concentrationKey: 'a' }));
  s.play({ kind: 'event-report', event: 'harm', title: 'Magic Missile', sourceId: s.ids.ogre, hits: [{ targetId: s.ids.hero, parts: [{ amount: 13, type: 'moc' }, { amount: 13, type: 'moc' }] }] });
  assert.deepEqual(s.fighter('hero').concentrationChecks, [13]);
}));

test('Spell Thief: a failed save takes the spell away for eight hours at its real level', () => {
  const thief = { classId: 'rogue', level: 17, subclass: 'Arcane Trickster', values: { int: 18, dex: 18 } };
  const setup = { hero: caster('wizard', 9, ['fireball', 'charm-person']), friend: thief };
  on(setup, s => {
    s.edit((b, f) => { f('friend').askAlways = true; });
    const { options } = cast(s, 'fireball', 3, { targetIds: [s.ids.friend, s.ids.ogre] }, { use: { friend: { 'spell-thief': {} } }, forms: { save: () => ({ action: { roll: 1 } }) } });
    assert.ok(options.some(option => option.id === 'spell-thief'));
    assert.deepEqual(s.raw().pending.targets.map(t => t.id), [s.ids.ogre]);
    assert.equal(s.resources('friend').pools['spell-thief'], 1);
    assert.ok(casterData(s.db, 2).spells.some(spell => spell.id === 'fireball'));
    assert.ok(!casterData(s.db, 1).spells.some(spell => spell.id === 'fireball'), 'the caster has lost it');
    passTime(s.db, [1, 2], 8 * 3600);
    assert.ok(!casterData(s.db, 2).spells.some(spell => spell.id === 'fireball'));
    assert.ok(casterData(s.db, 1).spells.some(spell => spell.id === 'fireball'));
  });
  on(setup, s => {
    s.edit((b, f) => { f('friend').askAlways = true; });
    cast(s, 'fireball', 5, { targetIds: [s.ids.friend] }, { use: { friend: { 'spell-thief': {} } }, forms: { save: () => ({ action: { roll: 1 } }) } });
    assert.equal(s.raw().pending, null, 'the effect is still negated');
    assert.equal(s.resources('friend').pools?.['spell-thief'], undefined, 'too high to steal, so the ability stays');
  });
  on(setup, s => {
    s.edit((b, f) => { f('friend').askAlways = true; });
    cast(s, 'fireball', 3, { targetIds: [s.ids.friend] }, { use: { friend: { 'spell-thief': {} } }, forms: { save: () => ({ action: { roll: 20 } }) } });
    assert.equal(s.raw().pending.targets.length, 1);
    assert.equal(s.fighter('friend').reaction, 'Spell Thief');
    assert.equal(s.resources('friend').pools?.['spell-thief'], undefined);
  });
});

test('a spell of a monster reaches the thief when the GM names its targets, also afterwards', () => {
  const setup = { hero: { classId: 'rogue', level: 17, subclass: 'Arcane Trickster', values: { int: 18 } }, first: 'ogre' };
  const plan = { use: { hero: { 'spell-thief': {} } }, forms: { save: () => ({ action: { roll: 1 } }) } };
  on(setup, s => {
    s.play({ kind: 'monster-cast', actorId: s.ids.ogre, spellId: 'fireball', slot: 'action', level: 3, usesSlot: false, confirmedResources: true, targetIds: [s.ids.hero] }, plan);
    assert.match(s.raw().pending.description, /nie działa na/);
  });
  on(setup, s => {
    refused(s, { kind: 'event-report', event: 'spell-reaches', casterId: s.ids.ogre, spellId: 'fireball', level: 3, targetIds: [s.ids.hero] }, s.player, /MG/);
    s.play({ kind: 'event-report', event: 'spell-reaches', casterId: s.ids.ogre, spellId: 'fireball', level: 3, targetIds: [s.ids.hero] }, plan);
    assert.equal(s.resources('hero').pools['spell-thief'], 1);
  });
});

test('Holy Star: cover, one bolt with the casting, then a bonus action; the last sphere of Elminster ends the spell', () => {
  on({ hero: caster('wizard', 17, ['holy-star-of-mystra']) }, s => {
    cast(s, 'holy-star-of-mystra', 8, { slot: 'bonus' });
    assert.equal(timedAc(s.fighter('hero')), 20, 'three-quarters cover');
    const bolt = { kind: 'holy-star', targetId: s.ids.ogre, damageType: 'Radiant' };
    refused(s, { ...bolt, damageType: 'Fire' });
    s.play(bolt, {}, s.player);
    assert.equal(s.raw().pending.stage, 'attack');
    s.play({ kind: 'spell-attack', roll: 15 }, {}, s.player);
    settle(s, s.ids.ogre, [1, 1, 1, 1]);
    assert.equal(taken(s, 'ogre'), 8);
    refused(s, bolt, s.player, /Akcja dodatkowa/);
  });
  on({ hero: caster('wizard', 13, ['elminster-s-effulgent-spheres']) }, s => {
    cast(s, 'elminster-s-effulgent-spheres', 7);
    assert.equal(effect(s, 'hero', 'elminster-s-effulgent-spheres').remaining, 7);
    s.edit((b, f) => { f('hero').timedEffects[0].remaining = 1; });
    s.set('hero', state => { state.activeEffects[0].remaining = 1; });
    s.play({ kind: 'energy-blast', targetId: s.ids.ogre, damageType: 'Cold' }, {}, s.player);
    assert.equal(s.fighter('hero').bonus, 'Energy Blast');
    assert.equal(effect(s, 'hero', 'elminster-s-effulgent-spheres'), undefined, 'spent also before the attack roll');
    s.play({ kind: 'spell-attack', roll: 2 }, {}, s.player);
    refused(s, { kind: 'energy-blast', targetId: s.ids.ogre, damageType: 'Cold' });
  });
});

test('Holy Star of Mystra turns a spell of level 7 or lower back at its caster', () => {
  const setup = { hero: caster('wizard', 17, ['holy-star-of-mystra', 'blight']), friend: caster('wizard', 17, ['holy-star-of-mystra']), first: 'friend' };
  const star = s => cast(s, 'holy-star-of-mystra', 8, { slot: 'bonus' }, {}, s.other);
  on(setup, s => {
    star(s);
    s.edit((b, f) => { f('friend').askAlways = true; b.turn = b.fighters.indexOf(f('hero')); });
    cast(s, 'blight', 4, { targetIds: [s.ids.friend] });
    s.play({ kind: 'spell-save', targetId: s.ids.friend, roll: 20 }, { use: { friend: { 'holy-star': {} } }, forms: { save: () => ({ action: { roll: 1 } }) } }, s.other);
    assert.deepEqual(s.raw().pending.targets, [{ id: s.ids.hero, saved: false }]);
    assert.equal(s.fighter('friend').reaction, 'Holy Star of Mystra');
  });
  on(setup, s => {
    star(s);
    const report = level => ({ kind: 'event-report', event: 'result', roll: 'save', ability: 'con', dc: 15, results: [{ targetId: s.ids.friend, natural: 15, total: 20, success: true }], spell: { casterId: s.ids.ogre, level, dc: 15, onlyTarget: true } });
    assert.deepEqual(s.play(report(8)).options, []);
    const { options } = s.play(report(7), { use: { friend: { 'holy-star': {} } } });
    assert.deepEqual(options.map(option => option.id), ['holy-star']);
    assert.match(s.call().battle.log.join('\n'), /odbity czar/);
  });
});

test('Fount of Moonlight adds to melee hits, Mooncloak heals once and ends', () => {
  on({ hero: caster('druid', 9, ['fount-of-moonlight'], { weapons: ['quarterstaff'] }) }, s => {
    cast(s, 'fount-of-moonlight', 4);
    s.edit((b, f) => { f('hero').action = ''; });
    s.play({ kind: 'attack', slot: 'action', attackId: s.fighter('hero').attacks[0].id, targetId: s.ids.ogre, roll: 18, attackRange: 'melee' }, {}, s.player);
    assert.deepEqual(s.raw().pending.bonusDice.map(({ count, sides, type }) => [count, sides, type]), [[2, 6, 'promieniste']]);
    // Blinded by the light: a short blindness can be made longer, a lasting one cannot.
    const hurt = () => { s.edit((b, f) => { b.pending = null; f('hero').concentrationDC = null; }); return s.play({ kind: 'event-report', event: 'harm', sourceId: s.ids.ogre, hits: [{ targetId: s.ids.hero, parts: [{ amount: 2, type: 'ogień' }] }] }).options.some(option => option.id === 'fount-of-moonlight'); };
    assert.ok(hurt());
    s.edit((b, f) => { f('ogre').marks = [{ kind: 'condition', condition: 'blinded', ownerId: s.ids.hero, sourceId: s.ids.hero, until: 'next-end', name: 'Fount of Moonlight' }]; });
    assert.ok(hurt(), 'it would end earlier');
    s.edit((b, f) => { f('ogre').manualConditions = ['blinded']; });
    assert.ok(!hurt(), 'blinded for longer anyway');
  });
  on({ hero: caster('druid', 9, ['alustriel-s-mooncloak']), friend: { values: { hp: 20 } } }, s => {
    cast(s, 'alustriel-s-mooncloak', 5, { targetIds: [s.ids.hero, s.ids.friend] });
    refused(s, { kind: 'respite', targetId: s.ids.friend }, s.player, /akcji/);
    s.edit((b, f) => { f('hero').action = ''; });
    s.play({ kind: 'respite', targetId: s.ids.friend }, {}, s.player);
    s.play({ kind: 'spell-effect', rolls: [5, 5, 5, 5] }, {}, s.player);
    assert.equal(s.fighter('friend').hp, 20 + 20 + 4);
    assert.equal(effect(s, 'friend', 'alustriel-s-mooncloak'), undefined);
    assert.equal(s.fighter('hero').concentration, null);
  });
});

test('Entropic Embrace: more damage or more healing once a turn, and concentration never breaks', () => {
  on({ hero: caster('warlock', 5, ['entropic-embrace'], { selections: { cantrips: ['eldritch-blast'] } }) }, s => {
    s.set('hero', state => { state.activeEffects = [{ id: 'e', castingId: 'c', spellId: 'entropic-embrace', name: 'Entropic Embrace', level: 2, potency: 0, modifiers: { voidTouch: true, voidCalm: true }, createdAt: 1, remainingSeconds: 60, sessionId: 1, battleStartedAt: s.raw().startedAt, endRound: 9, sourceCharacterId: 1, sourceFighterId: s.ids.hero, sourceInitiative: 20 }]; });
    const blast = plan => { cast(s, 'eldritch-blast', 0, { source: 'cantrip', targetIds: [s.ids.ogre, s.ids.ogre] }); s.play({ kind: 'spell-attack', roll: 18 }, {}, s.player); return settle(s, s.ids.ogre, [5], plan); };
    const { options } = blast({ use: { hero: { 'entropic-touch': {} } }, dice: () => [2, 3] });
    assert.match(options[0].text, /2k4/);
    assert.equal(taken(s, 'ogre'), 5 + 5);
    s.play({ kind: 'spell-attack', roll: 18 }, {}, s.player);
    assert.deepEqual(settle(s, s.ids.ogre, [5]).options, [], 'once a turn');
    s.edit((b, f) => { f('hero').concentration = 'Hex'; f('hero').concentrationKey = 'k'; });
    s.play({ kind: 'resolve', targetId: s.ids.hero, effect: 'damage', amount: 9, damageType: 'ogień', note: 'Pułapka' });
    assert.equal(s.fighter('hero').concentrationDC ?? null, null);
  });
});

test('Confusion: the d10 of each turn limits the creature, without reactions and bonus actions', () => {
  for (const [roll, action, move] of [[1, false, true], [4, false, false], [7, true, false], [9, true, true]]) on({ hero: { classId: 'fighter', level: 5 }, friend: caster('wizard', 9, ['confusion']), first: 'friend' }, s => {
    cast(s, 'confusion', 4, { targetIds: [s.ids.hero] }, {}, s.other);
    s.play({ kind: 'spell-save', targetId: s.ids.hero, roll: 1 }, {}, s.player);
    s.act({ kind: 'spell-defense', targetId: s.ids.hero, multiplier: 1 });
    s.play({ kind: 'spell-effect', rolls: [] }, {}, s.other);
    assert.ok(effect(s, 'hero', 'confusion'));
    const turn = plan => { const next = s.call('next'); assert.equal(next.status, 200, next.error); return s.answer(next, plan); };
    turn({ dice: (q, field) => [field.sides === 10 ? roll : 2] });
    const started = s.raw();
    assert.equal(started.fighters[started.turn].id, s.ids.hero);
    assert.match(s.call().battle.log.join('\n'), new RegExp(`Confusion ${roll} — ${roll === 1 ? '.*na wschód' : ''}`));
    const attack = { kind: 'attack', slot: 'action', attackId: s.fighter('hero').attacks[0].id, targetId: s.ids.ogre, roll: 2, attackRange: 'melee' };
    assert.equal(s.call('act', { kind: 'move', feet: 5 }, s.player).status, move ? 200 : 409, `move ${roll}`);
    assert.equal(s.call('act', attack, s.player).status, action ? 200 : 409, `action ${roll}`);
    if (roll === 7) assert.equal(s.fighter('hero').attacksLeft, 0, 'one attack only');
    refused(s, { kind: 'second-wind', slot: 'bonus', roll: 5 });
  });
});

test('Tortoise Shell gives 3, and 1 after an own move until the next turn', () => on({ hero: caster('druid', 5, ['tortoise-shell']) }, s => {
  cast(s, 'tortoise-shell', 2, { targetIds: [s.ids.hero], willing: true });
  assert.equal(s.call().battle.fighters[0].ac, 18);
  s.play({ kind: 'move', feet: 5 }, {}, s.player);
  assert.equal(s.call().battle.fighters[0].ac, 16);
  for (let i = 0; i < 3; i++) assert.equal(s.call('next').status, 200);
  assert.equal(s.call().battle.fighters[0].ac, 18);
}));

test('REA-12: Tortoise Shell drops after an own teleport with an action, a Bonus Action or a reaction, not after a push', () => {
  const shell = (options, work) => on(options, s => {
    cast(s, 'tortoise-shell', 2, { targetIds: [s.ids.hero], willing: true });
    for (let i = 0; i < 3; i++) s.call('next');
    const ac = () => s.call('').battle.fighters.find(f => f.id === s.ids.hero).ac;
    assert.equal(ac(), 18);
    work(s, ac);
  });
  const druid = extra => ({ hero: caster('druid', 9, ['tortoise-shell', ...extra]) });
  shell({ hero: { ...caster('druid', 9, ['tortoise-shell']), species: 'Goliat (Goliath)', traits: { giantAncestry: ['cloud'] } } }, (s, ac) => {
    s.act({ kind: 'species-cloud', confirmed: true }, s.player);
    assert.equal(ac(), 16, 'a Bonus Action');
    for (let i = 0; i < 3; i++) s.call('next');
    assert.equal(ac(), 18, 'until the start of the next own turn');
  });
  // The druid protects somebody else, who then moves by magic.
  const shelled = (hero, work) => on({ hero, friend: caster('druid', 9, ['tortoise-shell']), first: 'friend' }, s => {
    cast(s, 'tortoise-shell', 2, { targetIds: [s.ids.hero], willing: true }, {}, s.other);
    const ac = () => s.call('').battle.fighters.find(f => f.id === s.ids.hero).ac;
    assert.equal(ac(), 18);
    work(s, ac);
  });
  shelled(caster('wizard', 9, ['dimension-door']), (s, ac) => { s.call('next'); cast(s, 'dimension-door', 4); assert.equal(ac(), 16, 'an action'); });
  shelled(caster('warlock', 6, ['hex'], { subclass: 'Archfey Patron' }), (s, ac) => {
    s.play({ kind: 'event-report', event: 'harm', sourceId: s.ids.ogre, hits: [{ targetId: s.ids.hero, parts: [{ amount: 5, type: 'ogień' }] }] }, { use: { hero: { 'misty-escape': { step: 'none' } } } });
    assert.ok(s.fighter('hero').reaction);
    assert.equal(ac(), 16, 'a reaction');
  });
  shell(druid([]), (s, ac) => { s.act({ kind: 'event-report', event: 'enter-reach', moverId: s.ids.hero, source: 'forced', reactorIds: [s.ids.ogre] }); assert.equal(ac(), 18, 'a push'); });
});

test('Power Word Pain: up to 100 Hit Points it also slows, disturbs rolls and spoils spells without the slot', () => {
  on({ hero: caster('bard', 13, ['fireball', 'power-word-pain']), friend: caster('wizard', 13, ['fireball', 'power-word-pain']), first: 'friend' }, s => {
    cast(s, 'power-word-pain', 7, { targetIds: [s.ids.hero] }, {}, s.other);
    s.act({ kind: 'spell-defense', targetId: s.ids.hero, multiplier: 1 });
    s.play({ kind: 'spell-effect', rolls: [1, 1, 1, 1, 1, 1] }, {}, s.other);
    const pain = effect(s, 'hero', 'power-word-pain');
    assert.equal(pain.modifiers.condition, 'charmed');
    const hero = s.call().battle.fighters.find(f => f.id === s.ids.hero);
    assert.equal(hero.speed, 10);
    s.edit((b, f) => { b.turn = b.fighters.indexOf(f('hero')); });
    const before = s.resources('hero').spent.join();
    const { asked } = cast(s, 'power-word-pain', 7, { targetIds: [s.ids.ogre] }, { forms: { save: () => ({ action: { roll: 1 } }) } });
    assert.match(asked[0].title, /Power Word Pain przy rzucaniu/);
    assert.equal(s.fighter('hero').action, 'Czar: Power Word Pain');
    assert.equal(s.resources('hero').spent.join(), before);
    assert.equal(s.raw().pending, null);
  });
});

test('Spellfire Storm spoils spells of those inside, but not of the excluded', () => {
  for (const excluded of [false, true]) on({ hero: caster('sorcerer', 9, ['fireball']), friend: caster('wizard', 9, ['spellfire-storm']), first: 'friend' }, s => {
    cast(s, 'spellfire-storm', 4, { targetIds: excluded ? [s.ids.ogre] : [s.ids.hero], excludedIds: excluded ? [s.ids.hero] : [] }, {}, s.other);
    s.edit((b, f) => { b.pending = null; b.turn = b.fighters.indexOf(f('hero')); });
    const { asked } = cast(s, 'fireball', 3, { targetIds: [s.ids.ogre] }, { forms: { save: () => ({ action: { roll: 1 } }) } });
    assert.equal(asked.some(q => /Spellfire Storm/.test(q.title)), !excluded);
    assert.equal(Boolean(s.raw().pending), excluded);
    assert.equal(s.resources('hero').spent[2], excluded ? 1 : 0);
  });
});

test('Misty Step of an Archfey warlock: a free use, and the steps are chosen in the application', () => on({ hero: caster('warlock', 5, [], { subclass: 'Archfey Patron' }) }, s => {
  const { asked } = cast(s, 'misty-step', 2, { slot: 'bonus', source: 'steps-of-the-fey' }, { use: { hero: { refreshing: {} } }, dice: () => [7] });
  assert.ok(asked.some(q => /Steps of the Fey/.test(q.title)));
  assert.equal(s.resources('hero').pools['steps-of-the-fey'], 1);
  assert.equal(s.resources('hero').pactSpent, 0);
  assert.equal(s.fighter('hero').tempHp, 7);
}));

test('War God’s Blessing: Channel Divinity instead of a slot, a minute without concentration, one at a time', () => on({ hero: caster('cleric', 6, ['bless'], { subclass: 'War Domain' }) }, s => {
  cast(s, 'shield-of-faith', 1, { slot: 'bonus', source: 'war-god', targetIds: [s.ids.friend] });
  assert.equal(s.fighter('hero').concentration, null);
  assert.equal(s.resources('hero').clericChannelSpent, 1);
  assert.equal(timedAc(s.fighter('friend')), 17);
  s.edit((b, f) => { f('hero').bonus = ''; });
  cast(s, 'shield-of-faith', 1, { slot: 'bonus', source: 'war-god', targetIds: [s.ids.hero] });
  assert.equal(timedAc(s.fighter('friend')), 15, 'the first one has ended');
  s.edit((b, f) => { f('hero').bonus = ''; });
  cast(s, 'spiritual-weapon', 2, { slot: 'bonus', source: 'war-god' });
  assert.equal(s.raw().repeatSpells.length, 1);
  for (let i = 0; i < 3; i++) assert.equal(s.call('next').status, 200);
  s.play({ kind: 'repeat-spell', effectId: s.raw().repeatSpells[0].id, targetId: s.ids.ogre, confirmed: true }, {}, s.player);
  assert.equal(s.raw().pending.stage, 'attack');
  s.edit(b => { b.pending = null; b.round = 11; });
  s.act({ kind: 'reaction-settings', actorId: s.ids.hero, always: false, muted: [] }, s.player);
  assert.deepEqual(s.raw().repeatSpells, [], 'over after a minute');
  refused(s, { kind: 'cast', slot: 'bonus', spellId: 'shield-of-faith', source: 'war-god', level: 1, targetIds: [s.ids.hero] });
}));

test('Arcane Ward: made by the first Abjuration spell, mended by the next ones and by a slot', () => on({ hero: caster('wizard', 5, ['mage-armor', 'shield'], { subclass: 'Abjurer' }) }, s => {
  refused(s, { kind: 'arcane-ward', level: 1 }, s.player, /Najpierw/);
  cast(s, 'mage-armor', 1, { targetIds: [s.ids.friend], willing: true });
  assert.deepEqual(s.fighter('hero').arcaneWard, { max: 14, hp: 14 });
  s.play({ kind: 'resolve', targetId: s.ids.hero, effect: 'damage', amount: 20, damageType: 'ogień', note: 'Pułapka' });
  assert.equal(s.fighter('hero').arcaneWard.hp, 0);
  assert.equal(s.fighter('hero').hp, 54);
  s.play({ kind: 'arcane-ward', level: 2 }, {}, s.player);
  assert.equal(s.resources('hero').arcaneWard.hp, 4);
  assert.equal(s.fighter('hero').bonus, 'Arcane Ward');
  assert.equal(publicCaster(s.db, 1).arcaneWard.hp, 4);
}));

test('Living Legend: a bonus action, once until a rest or for a slot of level 5', () => on({ hero: caster('paladin', 20, [], { subclass: 'Oath of Glory' }) }, s => {
  s.play({ kind: 'living-legend' }, {}, s.player);
  assert.ok(effect(s, 'hero', 'living-legend'));
  s.edit((b, f) => { f('hero').bonus = ''; });
  refused(s, { kind: 'living-legend' }, s.player, /5\. kręgu/);
  s.play({ kind: 'living-legend', renew: true }, {}, s.player);
  assert.equal(s.resources('hero').spent[4], 1);
}));

test('the attacker who dies from a reaction still deals the damage of the hit', () => on({ hero: caster('paladin', 15, [], { subclass: 'Oath of Vengeance' }), first: 'ogre' }, s => {
  s.edit((b, f) => { f('ogre').hp = 1; f('hero').vowOfEnmity = { targetId: s.ids.ogre, expiresRound: 99, expiresAt: Date.now() + 1e6 }; });
  s.strike('hero', { use: { hero: { 'soul-of-vengeance': {} } }, forms: { attack: q => ({ action: { attackId: q.attackIds[0], roll: 19, roll2: 19, attackRange: 'melee' } }) } }, { roll: 18 });
  assert.equal(s.fighter('ogre').hp, 0);
  assert.ok(s.raw().pending.landed);
  s.damage();
  assert.ok(s.fighter('hero').hp < 60);
  assert.equal(s.fighter('ogre'), undefined);
}));

test('Vow of Enmity: declared with the attack, answered by Soul of Vengeance with advantage, moved for free', () => on({ hero: caster('paladin', 15, [], { subclass: 'Oath of Vengeance' }), foes: 2 }, s => {
  assert.equal(publicCaster(s.db, 1).paladin.vow, true);
  assert.equal(publicCaster(s.db, 2).paladin.vow, false);
  const before = publicCaster(s.db, 1).paladin.channelDivinityRemaining;
  s.play({ kind: 'attack', slot: 'action', attackId: '1', targetId: s.ids.ogre, vowTargetId: s.ids.ogre, roll: 2, roll2: 3 }, {}, s.player);
  assert.equal(publicCaster(s.db, 1).paladin.channelDivinityRemaining, before - 1);
  refused(s, { kind: 'vow-of-enmity-transfer', actorId: s.ids.hero, targetId: s.ids.ogre2 }, s.player, /spaść do 0 PW/);
  assert.equal(s.call('next', { skipPending: true }).status, 200);
  // The ogre misses somebody else; the vow needs no second use of Channel Divinity.
  s.edit((b, f) => { f('ogre').hp = 1; });
  const answered = s.strike('friend', { use: { hero: { 'soul-of-vengeance': {} } }, forms: { attack: q => ({ action: { attackId: q.attackIds[0], roll: 2, roll2: 19, attackRange: 'melee' } }) } }, { roll: 2 });
  assert.ok(answered.asked.some(q => q.kind === 'attack' && q.hint?.advantage));
  assert.equal(s.fighter('hero').reaction, 'Soul of Vengeance');
  assert.equal(s.fighter('ogre'), undefined);
  assert.equal(s.fighter('hero').vowOfEnmity.transferAvailable, true);
  refused(s, { kind: 'vow-of-enmity-transfer', actorId: s.ids.hero, targetId: s.ids.ogre2 }, s.other);
  s.act({ kind: 'vow-of-enmity-transfer', actorId: s.ids.hero, targetId: s.ids.ogre2 }, s.player);
  assert.deepEqual([s.fighter('hero').vowOfEnmity.targetId, s.fighter('hero').vowOfEnmity.transferAvailable], [s.ids.ogre2, false]);
  assert.equal(publicCaster(s.db, 1).paladin.channelDivinityRemaining, before - 1);
}));

test('damage written down by the GM as a melee attack can be parried', () => on({ hero: { subclass: 'Battle Master', level: 7, traits: { maneuvers: ['parry'] }, values: { str: 16 } } }, s => {
  const hit = attackKind => s.play({ kind: 'resolve', targetId: s.ids.hero, sourceId: s.ids.ogre, effect: 'damage', amount: 12, damageType: 'cięte', note: 'Atak z legendarnej akcji', ...(attackKind && { attackKind }) }).options.map(option => option.id);
  assert.deepEqual(hit(), []);
  assert.deepEqual(hit('ranged'), []);
  assert.deepEqual(hit('melee'), ['parry']);
}));

test('initiative: Survivor rerolls a low die by itself, Ambush spends a die', () => {
  on({ hero: { subclass: 'Battle Master', level: 7, traits: { maneuvers: ['ambush'] }, feats: ['Survivor'] } }, s => {
    assert.equal(s.call('end', { discardUnresolved: true }).status, 200);
    const start = (roll, ambushRoll) => { const r = s.call('start', { fighters: [{ memberId: 1, initiativeRoll: roll, ambushRoll }, { enemyId: 'ogre', initiative: 1 }] }); assert.equal(r.status, 200, r.error); s.call('end', { discardUnresolved: true }); return r.battle; };
    const high = start(10, 6), log = battle => battle.log.join('\n');
    assert.doesNotMatch(log(high), /Hypervigilance/);
    assert.match(log(high), /Ambush, \+6/);
    assert.equal(resourceState(s.db, 1).pools.superiority, 1);
    const low = start(9), again = Number(log(low).match(/k20 inicjatywy 9, przerzut (\d+)/)[1]);
    const difference = high.fighters.find(f => f.characterId).initiative - 16;
    assert.equal(low.fighters.find(f => f.characterId).initiative, again + difference);
    assert.equal(s.call('start', { fighters: [{ memberId: 1, initiativeRoll: 10, ambushRoll: 9 }, { enemyId: 'ogre', initiative: 1 }] }).status, 409);
  });
});

test('Hit Points owed to Time Dilation are also lost outside a battle, and only once', () => on({ hero: { values: { hp: 10 } } }, s => {
  s.call('end', { discardUnresolved: true });
  s.set('hero', state => { state.hpDebts = [[3, 4, 5, 6]]; });
  const hp = () => JSON.parse(s.db.prepare('SELECT data FROM character_statistics WHERE character_id = 1').get().data).values.hp;
  passTime(s.db, [1], 12);
  assert.equal(hp(), 3);
  assert.deepEqual(s.resources('hero').hpDebts, [[5, 6]]);
  passTime(s.db, [1], 60);
  assert.equal(hp(), 0);
  assert.equal(s.resources('hero').hpDebts, undefined);
}));

test('Mooncloak: Liberation turns a failed save against Restrained into a success and ends the spell for everybody', () => on({ hero: caster('druid', 9, ['alustriel-s-mooncloak']) }, s => {
  cast(s, 'alustriel-s-mooncloak', 5, { targetIds: [s.ids.hero, s.ids.friend] });
  const failed = (who, conditions) => s.play({ kind: 'event-report', event: 'result', roll: 'save', ability: 'str', dc: 15, conditions, results: [{ targetId: s.ids[who], natural: 5, total: 5, success: false }] }, { use: { [who]: { 'mooncloak-liberation': {} } } });
  assert.ok(!failed('hero', ['prone']).options.some(option => option.id === 'mooncloak-liberation'), 'only the listed conditions');
  assert.ok(!failed('friend', ['restrained']).options.some(option => option.id === 'mooncloak-liberation'), 'only the caster');
  assert.ok(failed('hero', ['restrained']).options.some(option => option.id === 'mooncloak-liberation'));
  assert.equal(s.fighter('hero').reaction, 'Mooncloak: Liberation');
  for (const who of ['hero', 'friend']) assert.equal(effect(s, who, 'alustriel-s-mooncloak'), undefined);
}));
