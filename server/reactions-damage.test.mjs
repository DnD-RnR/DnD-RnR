import assert from 'node:assert/strict';
import test from 'node:test';
import { scene } from './test-fixtures/scene.mjs';

// Reactions once the amounts are known, and what follows the damage. Damage is
// reported by the GM, because every other way ends in the same window.
function on(options, work) { const s = scene(options); try { return work(s); } finally { s.db.close(); } }
const harm = (s, hits, plan = {}, extra = {}) => s.play({ kind: 'event-report', event: 'harm', sourceId: s.ids.ogre, hits: Object.entries(hits).map(([who, parts]) => ({ targetId: s.ids[who], parts: parts.map(([amount, type]) => ({ amount, type })) })), ...extra }, plan);
const ids = played => played.options.map(option => option.id);
const lost = (s, who) => s.fighter(who).damageTaken ?? 0;
const wizard = (level, spells, extra = {}) => ({ classId: 'wizard', level, values: { int: 18 }, spells, ...extra });
const always = { reactionSettings: { always: true, muted: [] } };

test('Stone’s Endurance: a reduction goes where it saves the most, and one use is spent', () => on({ hero: { species: 'Goliath' } }, s => {
  s.edit((b, f) => Object.assign(f('hero'), { goliathAncestry: { id: 'stone' }, giantAncestryUses: 3, damageResistances: ['ogień'] }));
  harm(s, { hero: [[10, 'ogień'], [10, 'zimno']] }, { use: { hero: { 'stones-endurance': {} } }, dice: () => [8] });
  // 8 + 2 off the Cold damage leaves half of the Fire damage.
  assert.equal(lost(s, 'hero'), 5);
  assert.equal(s.fighter('hero').giantAncestryUses, 2);
}));

test('Protective Field: one of several hurt creatures, for one die, not for an enemy', () => on({ hero: { subclass: 'Psi Warrior', level: 7, values: { int: 16 } } }, s => {
  const before = s.fighter('hero').psiUses;
  const played = harm(s, { hero: [[12, 'ogień']], friend: [[12, 'ogień']], ogre: [[12, 'ogień']] }, { use: { hero: { 'protective-field': { target: s.ids.friend } } }, dice: () => [5] });
  const field = played.options.find(option => option.id === 'protective-field').fields.find(field => field.id === 'target');
  assert.deepEqual(field.options.map(option => option.value).sort(), [s.ids.hero, s.ids.friend].sort());
  assert.deepEqual([lost(s, 'hero'), lost(s, 'friend')], [12, 4]);
  assert.equal(s.fighter('hero').psiUses, before - 1);
}));

test('Superior Hunter’s Defense: every type of this damage, until the end of the current turn', () => on({ hero: { classId: 'ranger', subclass: 'Hunter', level: 15 } }, s => {
  harm(s, { hero: [[11, 'cięte'], [5, 'ogień']] }, { use: { hero: { 'superior-hunters-defense': {} } } });
  assert.equal(lost(s, 'hero'), 7, '5 + 2');
  harm(s, { hero: [[10, 'ogień'], [4, 'zimno']] });
  assert.equal(lost(s, 'hero'), 16, 'Fire is still halved, Cold is not');
  s.answer(s.call('next', {}, s.player));
  harm(s, { hero: [[10, 'ogień']] });
  assert.equal(lost(s, 'hero'), 26, 'the turn is over');
}));

test('Projected Ward takes the damage after the resistances, and the wizard loses nothing', () => on({ hero: wizard(6, ['shield'], { subclass: 'Abjurer' }) }, s => {
  s.edit((b, f) => { f('hero').arcaneWard = { hp: 6, max: 16 }; f('friend').damageResistances = ['ogień']; });
  harm(s, { friend: [[20, 'ogień']] }, { use: { hero: { 'projected-ward': {} } } });
  assert.equal(s.fighter('hero').arcaneWard.hp, 0);
  assert.deepEqual([lost(s, 'friend'), lost(s, 'hero')], [4, 0]);
}));

test('Cutting Words lowers one roll of damage for everybody, but not a mastery without a roll', () => on({ hero: { classId: 'bard', subclass: 'College of Lore', level: 5, values: { cha: 16 } } }, s => {
  harm(s, { hero: [[10, 'ogień']], friend: [[10, 'ogień']] }, { use: { hero: { 'cutting-words-damage': {} } }, dice: () => [4] });
  assert.deepEqual([lost(s, 'hero'), lost(s, 'friend')], [6, 6]);
  assert.equal(s.resources('hero').bardicSpent, 1);
}));

test('Backlash: a reduction, then Force for whoever dealt the damage, half after a success', () => on({ hero: wizard(9, ['backlash']) }, s => {
  harm(s, { hero: [[20, 'ogień']] }, { use: { hero: { backlash: {} } }, dice: (q, field) => Array(field.count).fill(3), forms: { save: () => ({ action: { roll: 20, roll2: 20 } }) } });
  assert.equal(lost(s, 'hero'), 4, '20 − (12 + 4)');
  assert.equal(lost(s, 'ogre'), 6);
  assert.equal(s.resources('hero').spent[3], 1);
}));

test('Backlash against a trap only reduces the damage', () => on({ hero: wizard(9, ['backlash']) }, s => {
  const played = harm(s, { hero: [[20, 'ogień']] }, { use: { hero: { backlash: {} } }, dice: (q, field) => Array(field.count).fill(3) }, { sourceId: null });
  assert.ok(!played.options.find(option => option.id === 'backlash').fields.some(field => field.id === 'strike'));
  assert.equal(lost(s, 'hero'), 4);
}));

test('Divine Shield: nothing hurts, slows or moves until the next own turn', () => on({ hero: { classId: 'paladin', level: 17, values: { cha: 18 }, spells: ['divine-shield'] }, first: 'ogre' }, s => {
  harm(s, { hero: [[40, 'ogień']] }, { use: { hero: { 'divine-shield': {} } } });
  harm(s, { hero: [[40, 'nekrotyczne']] });
  assert.equal(lost(s, 'hero'), 0);
  s.answer(s.call('next'));
  harm(s, { hero: [[5, 'nekrotyczne']] });
  assert.equal(lost(s, 'hero'), 5);
}));

test('Time Dilation: four later losses are not damage and do not touch concentration', () => on({ hero: { classId: 'sorcerer', level: 9, values: { cha: 18 }, spells: ['time-dilation'] } }, s => {
  harm(s, { hero: [[30, 'ogień']] }, { use: { hero: { 'time-dilation': {} } }, dice: (q, field) => field.id === 'later' ? [1, 2, 3, 4] : [5, 5, 5, 5] });
  assert.equal(lost(s, 'hero'), 10);
  s.edit((b, f) => { f('hero').concentration = 'Bless'; f('hero').concentrationKey = 'x'; f('hero').concentrationDC = null; f('hero').concentrationChecks = []; f('hero').tempHp = 5; });
  const { hp } = s.fighter('hero');
  s.answer(s.call('next', {}, s.player));
  const f = s.fighter('hero');
  assert.deepEqual([f.hp, f.tempHp, f.concentrationDC], [hp - 1, 5, null]);
  assert.deepEqual(f.hpDebts, [[2, 3, 4]]);
}));

test('Hellish Rebuke, Retaliation, Storm’s Thunder: one reaction for each damage, only against its source', () => {
  on({ hero: { classId: 'warlock', level: 5, values: { cha: 18 }, spells: ['hellish-rebuke'] } }, s => {
    const played = harm(s, { hero: [[5, 'ogień']] }, { use: { hero: { 'hellish-rebuke': {} } }, dice: (q, field) => Array(field.count).fill(6), forms: { save: () => ({ action: { roll: 2, roll2: 2 } }) } });
    assert.equal(lost(s, 'ogre'), 24, 'a pact slot of level 3 rolls 4d10');
    assert.ok(ids(played).includes('hellish-rebuke'));
    assert.ok(!ids(harm(s, { hero: [[5, 'ogień']] })).includes('hellish-rebuke'), 'the reaction is used up');
  });
  on({ hero: { classId: 'warlock', level: 5, values: { cha: 18 }, spells: ['hellish-rebuke'] } }, s => {
    assert.ok(!ids(harm(s, { hero: [[5, 'ogień']] }, {}, { sourceId: null })).includes('hellish-rebuke'), 'a trap cannot be answered');
    assert.ok(!ids(harm(s, { friend: [[5, 'ogień']] })).includes('hellish-rebuke'));
  });
  on({ hero: { classId: 'barbarian', subclass: 'Path of the Berserker', level: 10 } }, s => {
    harm(s, { hero: [[5, 'ogień']] }, { use: { hero: { retaliation: {} } }, forms: { attack: q => ({ action: { attackId: q.attackIds[0], roll: 18, roll2: 18, attackRange: 'melee' } }) } });
    assert.ok(lost(s, 'ogre') > 0);
    assert.equal(s.fighter('hero').reaction, 'Retaliation');
  });
  on({}, s => {
    s.edit((b, f) => Object.assign(f('hero'), { goliathAncestry: { id: 'storm' }, giantAncestryUses: 1 }));
    harm(s, { hero: [[5, 'ogień']] }, { use: { hero: { 'storms-thunder': {} } }, dice: () => [7] });
    assert.equal(lost(s, 'ogre'), 7);
    assert.equal(s.fighter('hero').giantAncestryUses, 0);
  });
});

test('a refused fact costs nothing: the enemy was too far for the answer', () => on({ hero: { classId: 'warlock', level: 5, values: { cha: 18 }, spells: ['hellish-rebuke'] } }, s => {
  harm(s, { hero: [[5, 'ogień']] }, { use: { hero: { 'hellish-rebuke': {} } }, facts: false });
  assert.equal(lost(s, 'ogre'), 0);
  assert.equal(s.fighter('hero').reaction, '');
  assert.equal(s.resources('hero').pactSpent ?? 0, 0);
}));

test('Misty Escape: the damage is taken first, then the step with its effect', () => on({ hero: { classId: 'warlock', subclass: 'Archfey Patron', level: 6, values: { cha: 18 }, spells: ['hex'] } }, s => {
  const { asked } = harm(s, { hero: [[5, 'ogień']] }, { use: { hero: { 'misty-escape': { step: 'disappearing' } } } });
  const step = asked[0].options[0].fields.find(field => field.id === 'step');
  assert.deepEqual([step.value, step.options.map(option => option.value)], [null, ['refreshing', 'taunting', 'disappearing', 'dreadful', 'none']], 'one window, nothing chosen in advance');
  assert.ok(!asked.some(q => /Steps of the Fey/.test(q.title)));
  assert.equal(lost(s, 'hero'), 5);
  assert.equal(s.fighter('hero').marks[0].condition, 'invisible');
  // An answer without the effect is not accepted, and nothing is spent.
  s.edit((b, f) => { f('hero').reaction = ''; });
  const { battle } = s.act({ kind: 'event-report', event: 'harm', sourceId: s.ids.ogre, hits: [{ targetId: s.ids.hero, parts: [{ amount: 5, type: 'ogień' }] }] });
  assert.match(s.call('act', { kind: 'flow-answer', flowId: battle.flow.id, key: battle.flow.questions[0].key, option: 'misty-escape', values: {} }, s.player).error, /wybierz jedną z możliwości/);
  assert.equal(s.fighter('hero').reaction, '');
}));

test('Guided Prayer: only at half Hit Points or fewer', () => on({ hero: { classId: 'paladin', level: 9, values: { cha: 18 }, spells: ['guided-prayer'] } }, s => {
  assert.ok(!ids(harm(s, { hero: [[20, 'ogień']] })).includes('guided-prayer'));
  harm(s, { hero: [[15, 'ogień']] }, { use: { hero: { 'guided-prayer': {} } }, dice: (q, field) => Array(field.count).fill(2) });
  assert.equal(s.fighter('hero').hp, 25 + 16 + 4);
  assert.equal(s.fighter('hero').marks[0].kind, 'next-attack');
}));

test('Revivification: full of rage, the ally or the barbarian stands at once with Hit Points equal to the level', () => {
  const zealot = { classId: 'barbarian', subclass: 'Path of the Zealot', level: 14 };
  const enrage = (s, change = () => {}) => s.edit((b, f) => { Object.assign(f('hero'), { divineForm: { expiresRound: 99 }, rage: { id: 'r', expiresRound: 99 }, rageUses: 2 }); change(b, f); });
  for (const who of ['friend', 'hero']) on({ hero: zealot }, s => {
    enrage(s);
    harm(s, { [who]: [[60, 'ogień']] }, { use: { hero: { revivification: {} } } });
    assert.equal(s.fighter(who).hp, 14, who);
    assert.equal(s.fighter('hero').rageUses, 1);
    assert.equal(s.fighter(who).deathFailures, 0);
  });
  // Relentless Endurance is free, so it comes first unless the current player says otherwise.
  on({ hero: { ...zealot, resources: always }, friend: { species: 'Orc' } }, s => {
    enrage(s, (b, f) => { f('friend').relentlessEnduranceAvailable = true; });
    harm(s, { friend: [[60, 'ogień']] }, { use: { hero: { revivification: {} } } });
    assert.equal(s.fighter('friend').hp, 1);
    assert.equal(s.fighter('hero').rageUses, 2, 'no cost');
  });
});

test('falling: Feather Fall makes the other reactions needless; Slow Fall and water count at the landing', () => {
  const fall = (s, plan, extra = {}) => s.play({ kind: 'fall-start', targetIds: [s.ids.hero], ...extra }, plan);
  on({ hero: { classId: 'monk', level: 5 }, friend: wizard(5, ['feather-fall']) }, s => {
    const played = fall(s, { use: { friend: { 'feather-fall': {} } } });
    assert.deepEqual(ids(played), ['feather-fall'], 'Slow Fall is not asked about');
    assert.equal(s.fighter('hero').reaction, '');
  });
  on({ hero: { classId: 'monk', level: 5 }, friend: wizard(5, ['feather-fall']) }, s => {
    fall(s, { use: { hero: { 'slow-fall': {} } } });
    assert.equal(s.fighter('hero').slowFall, 25);
  });
  on({}, s => {
    const played = fall(s, { use: { hero: { 'fall-water': {} } }, forms: { check: () => ({ action: { roll: 15, roll2: 1 } }) } }, { liquid: true });
    assert.ok(ids(played).includes('fall-water'));
    assert.equal(s.fighter('hero').fallWaterSuccess, true);
  });
});
