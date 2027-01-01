import assert from 'node:assert/strict';
import test from 'node:test';
import { scene } from './test-fixtures/scene.mjs';
import { classPools } from '../shared/class-pools.mjs';

// What each of these abilities changes, from the offer to the cost. Found while
// checking that every defined reaction is used by some test.
function on(options, work) { const s = scene(options); try { return work(s); } finally { s.db.close(); } }
const caster = (classId, level, spells, rest = {}) => ({ classId, level, spells, values: { str: 18, dex: 14, con: 14, int: 18, wis: 18, cha: 18, hp: 60, maxHp: 60 }, ...rest });
const result = (s, who, total, plan = {}, extra = {}) => s.play({ kind: 'event-report', event: 'result', roll: 'save', ability: 'wis', dc: 15, results: [{ targetId: s.ids[who], natural: 10, total, success: total >= 15 }], ...extra }, plan);
const harm = (s, parts, plan = {}) => s.play({ kind: 'event-report', event: 'harm', sourceId: s.ids.ogre, hits: [{ targetId: s.ids.hero, parts: parts.map(([amount, type]) => ({ amount, type })) }] }, plan);
const swing = (s, roll, plan = {}) => s.play({ kind: 'attack', slot: 'action', attackId: s.fighter('hero').attacks[0].id, targetId: s.ids.ogre, roll, roll2: roll, attackRange: 'melee' }, plan, s.player);
const ids = played => played.options.map(option => option.id);
const lastLine = s => s.call('').battle.log.at(-1);
const taken = (s, who = 'hero') => s.fighter(who).damageTaken ?? 0;
const again = s => s.edit((b, f) => { f('hero').reaction = ''; f('hero').action = ''; b.pending = null; delete b.slotCasters; });

test('Living Legend: a failed save is rolled again with the reaction, and one miss a turn becomes a hit without it', () => on({ hero: caster('paladin', 20, ['bless'], { subclass: 'Oath of Glory', weapons: ['longsword'] }) }, s => {
  assert.ok(!ids(result(s, 'hero', 12)).includes('living-legend-save'), 'only while the form lasts');
  s.play({ kind: 'living-legend' }, {}, s.player);
  result(s, 'hero', 12, { use: { hero: { 'living-legend-save': {} } }, dice: () => [14] });
  assert.match(lastLine(s), /sukces/, '14 + 2 against 15');
  assert.equal(s.fighter('hero').reaction, 'Living Legend');
  again(s);
  result(s, 'hero', 14, { use: { hero: { 'living-legend-save': {} } }, dice: () => [3] });
  assert.match(lastLine(s), /porażka/, 'the new number has to be used');
  again(s);
  s.edit((b, f) => { f('ogre').ac = 22; });
  const missed = swing(s, 2, { use: { hero: { 'unerring-strike': {} } } });
  assert.match(missed.options.find(option => option.id === 'unerring-strike').cost, /bez reakcji/);
  assert.equal(s.raw().pending.kind, 'damage');
  assert.equal(s.fighter('hero').reaction, '');
  again(s);
  assert.ok(!ids(swing(s, 2)).includes('unerring-strike'), 'once in a turn');
}));

test('Moment of Prescience: twenty on the own die, one on the die of the attacker, also against a critical hit', () => {
  const sage = caster('wizard', 17, ['moment-of-prescience'], { weapons: ['quarterstaff'] }), plan = { use: { hero: { 'moment-of-prescience': {} } } };
  on({ hero: sage }, s => {
    result(s, 'hero', 12, plan);
    assert.match(lastLine(s), /sukces/, '20 + 2');
    assert.equal(s.resources('hero').spent[7], 1);
  });
  on({ hero: sage }, s => assert.ok(!ids(result(s, 'hero', 12, {}, { dc: 30 })).includes('moment-of-prescience'), '22 is not enough, so the slot is not suggested'));
  on({ hero: sage }, s => {
    s.edit((b, f) => { f('ogre').ac = 22; });
    swing(s, 2, plan);
    assert.deepEqual([s.raw().pending.kind, s.raw().pending.critical], ['damage', true]);
  });
  on({ hero: sage, first: 'ogre' }, s => {
    s.strike('hero', { use: { hero: { 'moment-of-prescience-hit': {} } } }, { roll: 20 });
    assert.equal(s.raw().pending, null, 'the critical hit has missed');
    assert.equal(s.resources('hero').spent[7], 1);
    assert.match(s.fighter('hero').reaction, /Moment of Prescience/);
  });
});

test('Absorb Energy: one sphere, half of this energy until the next own turn, by default of the larger part', () => on({ hero: caster('wizard', 13, ['elminster-s-effulgent-spheres']) }, s => {
  s.play({ kind: 'cast', slot: 'action', spellId: 'elminster-s-effulgent-spheres', source: 'slot', level: 6, targetIds: [] }, {}, s.player);
  const left = () => s.fighter('hero').timedEffects[0].remaining;
  assert.ok(!ids(harm(s, [[10, 'cięte']])).includes('absorb-energy'), 'not this kind of damage');
  const before = taken(s), { asked } = harm(s, [[6, 'zimno'], [20, 'ogień']], { use: { hero: { 'absorb-energy': {} } } });
  const field = asked.flatMap(q => q.options ?? []).find(option => option.id === 'absorb-energy').fields.find(field => field.id === 'type');
  assert.deepEqual(field.options.map(option => option.value), ['ogień', 'zimno']);
  assert.equal(taken(s) - before, 6 + 10);
  assert.equal(left(), 5);
  harm(s, [[10, 'ogień']]);
  assert.equal(taken(s) - before, 16 + 5, 'the resistance lasts');
}));

test('Steel Yourself: the proficiency bonus once until a long rest', () => on({ hero: { feats: ['Survivor'] } }, s => {
  const fear = { conditions: ['frightened'] }, { proficiency } = s.fighter('hero');
  assert.ok(!ids(result(s, 'hero', 15 - proficiency - 1, {}, fear)).includes('steel-yourself'), 'it would not be enough');
  result(s, 'hero', 15 - proficiency, { use: { hero: { 'steel-yourself': {} } } }, fear);
  assert.match(lastLine(s), /sukces/);
  assert.equal(s.fighter('hero').reaction, 'Steel Yourself');
  again(s);
  assert.ok(!ids(result(s, 'hero', 15 - proficiency, {}, fear)).includes('steel-yourself'));
  assert.equal(classPools.find(pool => pool.id === 'steel-yourself').max({ stats: { values: {} }, proficiency: 3 }), 1);
}));

test('Fount of Moonlight: a failed save blinds the one who has hurt the caster until the end of the next own turn', () => {
  for (const [roll, blind] of [[2, true], [20, false]]) on({ hero: caster('druid', 9, ['fount-of-moonlight']) }, s => {
    s.play({ kind: 'cast', slot: 'action', spellId: 'fount-of-moonlight', source: 'slot', level: 4, targetIds: [] }, {}, s.player);
    const saves = { save: q => ({ action: { roll: q.to === s.ids.hero ? 20 : roll, roll2: 20 } }) };
    harm(s, [[4, 'cięte']], { use: { hero: { 'fount-of-moonlight': {} } }, forms: saves });
    assert.equal(s.fighter('hero').reaction, 'Fount of Moonlight');
    const marks = () => (s.fighter('ogre').marks ?? []).filter(mark => mark.condition === 'blinded').length;
    assert.equal(marks(), Number(blind));
    if (!blind) return;
    s.edit((b, f) => { f('hero').concentrationDC = null; });
    for (let i = 0; i < 3; i++) s.answer(s.call('next'));
    assert.equal(marks(), 1, 'the end of this turn is not the next one');
    s.answer(s.call('next'));
    assert.equal(marks(), 0);
  });
});

test('Burst of Ingenuity: the number from the card helps a failed save near the sphinx', () => on({ foe: 'srd521-sphinx-of-wonder' }, s => {
  const { asked } = result(s, 'ogre', 13, { use: { ogre: { 'monster-roll': {} } } });
  assert.ok(asked.length);
  assert.match(lastLine(s), /sukces/, '13 + 2');
  assert.match(s.fighter('ogre').reaction, /Burst of Ingenuity/);
}));

const master = maneuvers => ({ classId: 'fighter', subclass: 'Battle Master', level: 7, values: { str: 16, dex: 14 }, traits: { maneuvers } });
test('every maneuver used on a hit has its own effect after the damage, only after a failed save', () => {
  const mark = (s, kind) => s.fighter('ogre').marks?.find(entry => entry.kind === kind || entry.condition === kind);
  const effects = {
    'pushing-attack': { works: s => s.call('').battle.log.some(line => /odepchnięcie do 15 stóp/.test(line)) },
    'disarming-attack': { works: s => s.call('').battle.log.some(line => /upuszcza wybrany przedmiot/.test(line)) },
    'menacing-attack': { works: s => Boolean(mark(s, 'frightened')) },
    'goading-attack': { works: s => mark(s, 'taunted')?.ownerId === s.ids.hero },
    'distracting-strike': { works: s => Boolean(mark(s, 'exposed')), always: true },
    'mortal-strike': { works: s => Boolean(mark(s, 'no-healing')), always: true },
  };
  for (const [id, { works, always }] of Object.entries(effects)) for (const roll of [1, 20]) on({ hero: master([id]) }, s => {
    swing(s, 18, { use: { hero: { [id]: {} } } });
    assert.equal(s.raw().pending.bonusDice[0].id, id);
    const { asked } = s.damage({ forms: { save: () => ({ action: { roll, roll2: roll } }) } }, () => 3, s.player);
    assert.equal(asked.some(q => q.kind === 'save'), !always, id);
    assert.equal(works(s), always || roll === 1, `${id}, ${roll}`);
    assert.equal(s.resources('hero').pools.superiority, 1);
    assert.equal(s.fighter('hero').reaction, '');
  });
});

test('maneuvers of ability checks add a die only to their own skills', () => {
  for (const [id, { ability, skill }] of Object.entries({ ambush: { ability: 'dex', skill: 'stealth' }, 'commanding-presence': { ability: 'cha', skill: 'persuasion' }, 'tactical-assessment': { ability: 'int', skill: 'history' } })) on({ hero: master([id]) }, s => {
    const check = { roll: 'check', ability };
    assert.ok(!ids(result(s, 'hero', 12, {}, { ...check, skill: 'athletics' })).includes(id));
    result(s, 'hero', 12, { use: { hero: { [id]: {} } }, dice: () => [5] }, { ...check, skill });
    assert.match(lastLine(s), /sukces/, id);
    assert.equal(s.resources('hero').pools.superiority, 1);
  });
});

test('Lunging Attack: the die paid with the Dash joins one hit of the same turn', () => on({ hero: master(['lunging-attack']) }, s => {
  s.play({ kind: 'maneuver', maneuver: 'lunging-attack' }, {}, s.player);
  assert.equal(s.fighter('hero').extraMove, 30);
  swing(s, 18, { use: { hero: { 'lunging-attack': {} } } });
  assert.deepEqual(s.raw().pending.bonusDice.map(extra => [extra.id, extra.sides]), [['lunging-attack', 8]]);
  assert.equal(s.resources('hero').pools.superiority, 1, 'paid once');
  again(s);
  assert.ok(!ids(swing(s, 18)).includes('lunging-attack'));
}));

test('Glorious Defense: a hit turned into a miss allows one weapon attack in the same reaction', () => {
  const guard = caster('paladin', 15, ['bless'], { subclass: 'Oath of Glory', weapons: ['longsword'] });
  const forms = { attack: q => ({ action: { attackId: q.attackIds[0], roll: 18, roll2: 18, attackRange: 'melee' } }) };
  // 9 + 6 against 15; Charisma adds 4.
  on({ hero: guard, first: 'ogre' }, s => {
    const { asked } = s.strike('friend', { use: { hero: { 'glorious-defense': {}, counter: {} } }, forms }, { roll: 9 });
    assert.equal(s.raw().pending, null);
    assert.ok(asked.some(q => q.kind === 'attack'));
    assert.ok(taken(s, 'ogre') > 0);
    assert.equal(s.fighter('hero').reaction, 'Glorious Defense');
    assert.equal(s.resources('hero').pools['glorious-defense'], 1);
  });
  on({ hero: guard, first: 'ogre' }, s => {
    const { asked } = s.strike('friend', { use: { hero: { 'glorious-defense': {} } }, forms }, { roll: 9 });
    assert.ok(!asked.some(q => q.kind === 'attack'), 'the attack is optional');
    assert.equal(taken(s, 'ogre'), 0);
  });
});
