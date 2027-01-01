import assert from 'node:assert/strict';
import test from 'node:test';
import { scene } from './test-fixtures/scene.mjs';
import { handleStatistics } from './statistics.mjs';

const kinds = asked => asked.map(question => question.kind);
const names = options => options.map(option => `${option.by}:${option.id}`);
const master = (maneuvers, rest = {}) => ({ classId: 'fighter', subclass: 'Battle Master', level: 7, values: { str: 16, dex: 14 }, traits: { maneuvers }, ...rest });
function on(options, work) { const s = scene(options); try { return work(s); } finally { s.db.close(); } }
const spent = s => s.resources('hero').pools?.superiority ?? 0;
const all = result => (question, field) => Array(field.count).fill(result);
const hit = (s, plan, roll = 18, extra = {}) => s.play({ kind: 'attack', slot: 'action', attackId: s.fighter('hero').attacks[0].id, targetId: s.ids.ogre, roll, attackRange: 'melee', ...extra }, plan, s.player);
const use = (s, maneuver, body, plan) => s.play({ kind: 'maneuver', maneuver, ...body }, plan, s.player);

test('on a hit: one die for damage, then the save decides the rest', () => {
  for (const [roll, prone] of [[1, true], [20, false]]) on({ hero: master(['trip-attack', 'menacing-attack']) }, s => {
    const { options, battle } = hit(s, { use: { hero: { 'trip-attack': {} } } });
    assert.deepEqual(names(options), ['hero:trip-attack', 'hero:menacing-attack'], 'offered once, one maneuver per attack');
    assert.match(options[0].cost, /bez reakcji/);
    assert.deepEqual(battle.pending.bonusDice.map(extra => [extra.id, extra.count, extra.sides]), [['trip-attack', 1, 8]]);
    assert.equal(spent(s), 1);
    const dealt = s.damage({ forms: { save: () => ({ action: { roll } }) } }, () => 3, s.player);
    assert.ok(kinds(dealt.asked).includes('save'));
    assert.equal(Boolean(s.fighter('ogre').prone), prone);
    assert.equal(s.fighter('hero').reaction, '', 'the reaction is not used');
  });
});

test('a maneuver that is not known is neither offered nor accepted, and costs nothing', () => on({ hero: master(['parry']) }, s => {
  assert.equal(s.call('act', { kind: 'maneuver', maneuver: 'rally', targetId: s.ids.friend }, s.player).status, 409);
  assert.equal(s.call('act', { kind: 'maneuver', maneuver: 'parry' }, s.player).status, 409, 'a reaction, not an action');
  const { options } = hit(s, {});
  assert.deepEqual(options, []);
  assert.equal(spent(s), 0);
}));

test('Commander’s Strike: the ally decides first, then one attack and one die are given away', () => {
  on({ hero: master(['commanders-strike']) }, s => {
    use(s, 'commanders-strike', { targetId: s.ids.friend }, {});
    assert.equal(s.fighter('hero').action, '', 'the ally has refused: nothing is spent');
    assert.equal(spent(s), 0);
    assert.match(s.call().battle.log.at(-1), /Nic nie zostało zużyte/);
  });
  on({ hero: master(['commanders-strike']) }, s => {
    const before = s.fighter('ogre').damageTaken ?? 0;
    const { asked } = use(s, 'commanders-strike', { targetId: s.ids.friend }, { use: { friend: { strike: { target: s.ids.ogre } } }, forms: { attack: q => ({ action: { attackId: q.attackIds[0], roll: 18, attackRange: 'melee' } }) } });
    assert.ok(kinds(asked).includes('damage'));
    assert.equal(s.fighter('friend').reaction, 'Commander’s Strike');
    assert.equal(s.fighter('hero').action, 'Atak');
    assert.equal(s.fighter('hero').attacksLeft, 1);
    assert.equal(spent(s), 1);
    assert.ok(s.fighter('ogre').damageTaken > before);
    assert.equal(s.call('act', { kind: 'maneuver', maneuver: 'commanders-strike', targetId: s.ids.friend }, s.player).status, 409, 'the ally has no reaction left');
  });
});

test('Maneuvering Attack: the ally moves with the reaction, and the target makes no Opportunity Attack', () => on({ hero: master(['maneuvering-attack']) }, s => {
  const { asked } = hit(s, { use: { hero: { 'maneuvering-attack': { ally: s.ids.friend } }, friend: { move: {} } }, forms: { move: q => ({ action: { feet: q.limits.walk, leaves: [s.ids.ogre] } }) } });
  assert.deepEqual(asked.find(q => q.kind === 'move').limits, { walk: 15 });
  assert.equal(s.fighter('friend').reaction, 'Maneuvering Attack');
  assert.equal(s.fighter('ogre').reaction, '');
  assert.equal(s.fighter('friend').moved, 0, 'the own turn keeps its whole movement');
}));

test('Riposte and Precision Attack: a miss is the trigger, the hit adds the die once', () => {
  on({ hero: master(['riposte']), first: 'ogre' }, s => {
    const { options, asked } = s.strike('hero', { use: { hero: { riposte: {} } }, forms: { attack: q => ({ action: { attackId: q.attackIds[0], roll: 18, attackRange: 'melee' } }) } }, { roll: 3 });
    assert.deepEqual(names(options), ['hero:riposte']);
    assert.ok(kinds(asked).includes('damage'));
    assert.equal(s.fighter('hero').reaction, 'Riposte');
    assert.equal(spent(s), 1);
  });
  on({ hero: master(['riposte']), first: 'ogre' }, s => {
    assert.deepEqual(s.strike('hero', {}, { roll: 3, ranged: true }).options, [], 'only after a melee miss');
  });
  on({ hero: master(['precision-attack']) }, s => {
    const needed = s.fighter('ogre').ac - s.fighter('hero').attacks[0].bonus;
    const { options, battle } = hit(s, { use: { hero: { 'precision-attack': {} } }, dice: all(2) }, needed - 2);
    assert.deepEqual(names(options), ['hero:precision-attack']);
    assert.equal(options[0].chance, undefined, 'the chance would reveal the AC of the monster');
    assert.equal(battle.pending?.kind, 'damage');
  });
});

test('Parry and Warding Maneuver answer the hit on oneself or on somebody near', () => {
  on({ hero: master(['parry']), first: 'ogre' }, s => {
    s.strike('hero', {}, { roll: 15 });
    const { options } = s.damage({ use: { hero: { parry: {} } }, dice: all(4) }, () => 5);
    assert.deepEqual(names(options), ['hero:parry']);
    // 2k8 with 5 on each die + 4 = 14; Parry takes 4 (die) + 3 (STR).
    assert.equal(s.fighter('hero').hp, 60 - 14 + 7);
  });
  on({ hero: master(['warding-maneuver']), first: 'ogre' }, s => {
    const { options, battle } = s.strike('friend', { use: { hero: { 'warding-maneuver': {} } }, dice: all(1) }, { roll: 15 });
    assert.deepEqual(names(options), ['hero:warding-maneuver']);
    assert.equal(battle.pending.kind, 'damage', '21 against 16 still hits');
    s.damage({}, () => 5);
    assert.equal(s.fighter('friend').hp, 60 - 7, 'resistance to this attack');
    assert.equal(s.fighter('hero').reaction, 'Warding Maneuver');
  });
});

test('Sweeping Attack: the same roll decides about the second creature', () => {
  on({ hero: master(['sweeping-attack']) }, s => assert.deepEqual(hit(s, {}).options, [], 'not suggested when only an ally stands near'));
  for (const [ac, taken] of [[15, 6], [30, 0]]) on({ hero: master(['sweeping-attack']), foes: 2 }, s => {
    s.edit((b, f) => { f('ogre2').ac = ac; });
    hit(s, { use: { hero: { 'sweeping-attack': { second: s.ids.ogre2 } } }, dice: all(6) });
    assert.equal(s.fighter('ogre2').damageTaken ?? 0, taken);
    assert.equal(spent(s), 1);
    assert.equal(s.raw().pending.kind, 'damage', 'the first target is still to be settled');
  });
});

test('Bonus Action maneuvers: footwork, feint, rally and both shouts', () => {
  on({ hero: master(['evasive-footwork']) }, s => {
    use(s, 'evasive-footwork', {}, { dice: all(5) });
    assert.equal(s.fighter('hero').disengaged, true);
    s.answer(s.call('next', {}, s.player));
    const { battle } = s.strike('hero', {}, { roll: 13 });
    assert.equal(battle.pending, null, '19 against 20');
    assert.equal(s.fighter('hero').bonus, 'Evasive Footwork');
  });
  on({ hero: master(['feinting-attack']) }, s => {
    use(s, 'feinting-attack', { targetId: s.ids.ogre }, {});
    const { battle } = hit(s, {}, 3, { roll2: 18 });
    assert.equal(battle.pending.maneuver, 'feinting-attack');
    assert.equal(s.fighter('hero').feint, undefined);
  });
  on({ hero: master(['rally']) }, s => {
    use(s, 'rally', { targetId: s.ids.friend }, { dice: all(5) });
    assert.equal(s.fighter('friend').tempHp, 5 + 3);
  });
  on({ hero: master(['demoralizing-shout', 'battle-shout'], { level: 10 }) }, s => {
    use(s, 'demoralizing-shout', { targetIds: [s.ids.ogre] }, { dice: all(3) });
    assert.equal(s.call('act', { kind: 'maneuver', maneuver: 'battle-shout', targetIds: [s.ids.friend] }, s.player).status, 409, 'one Bonus Action');
    s.answer(s.call('next', {}, s.player));
    s.strike('friend', {}, { roll: 15 });
    s.damage({}, () => 5);
    assert.equal(s.fighter('friend').hp, 60 - 11, '14 less the die');
  });
});

test('Bait and Switch and Heroic Leap: consent, facts and saves come before the cost', () => {
  on({ hero: master(['bait-and-switch']) }, s => {
    use(s, 'bait-and-switch', { targetId: s.ids.friend, shield: 'other' }, {});
    assert.deepEqual([s.fighter('hero').moved, spent(s)], [0, 0]);
    use(s, 'bait-and-switch', { targetId: s.ids.friend, shield: 'other' }, { use: { friend: { yes: {} } }, dice: all(4) });
    assert.deepEqual([s.fighter('hero').moved, spent(s)], [5, 1]);
    s.answer(s.call('next', {}, s.player));
    assert.equal(s.strike('friend', {}, { roll: 12 }).battle.pending, null, '18 against 19');
  });
  on({ hero: master(['heroic-leap']) }, s => {
    const hp = s.fighter('friend').hp;
    use(s, 'heroic-leap', {}, { dice: all(6), forms: { form: q => q.fields[0].id === 'near' && { values: { near: [s.ids.friend] } }, save: () => ({ action: { roll: 20 } }) } });
    assert.equal(s.fighter('friend').hp, hp - 3, 'half on a success');
  });
});

test('Relentless: a free d8 once a turn, and it works with no dice left', () => on({ hero: master(['rally', 'trip-attack', 'menacing-attack'], { level: 15 }) }, s => {
  s.set('hero', state => { state.pools = { superiority: 6 }; });
  use(s, 'rally', { targetId: s.ids.friend }, { dice: all(1) });
  assert.equal(spent(s), 6);
  assert.deepEqual(hit(s, {}).options, [], 'once a turn');
}));

test('Polearm Master: Pole Strike needs the Attack action with such a weapon and a free Bonus Action', () => on({ hero: { classId: 'fighter', values: { str: 16 }, feats: ['Polearm Master'], weapons: ['glaive'] } }, s => {
  const [glaive] = s.fighter('hero').attacks, pole = { kind: 'attack', slot: 'bonus', poleStrike: true, attackId: glaive.id, targetId: s.ids.ogre, roll: 15, attackRange: 'melee' };
  assert.equal(glaive.poleStrike, true);
  assert.equal(s.call('act', pole, s.player).status, 409, 'after the Attack action');
  hit(s, {});
  s.damage({}, () => 1, s.player);
  assert.equal(s.call('act', { ...pole, attackId: 'unarmed' }, s.player).status, 409);
  const { battle } = s.play(pole, {}, s.player);
  assert.deepEqual([battle.pending.attack.dice, battle.pending.attack.sides, battle.pending.attack.type, battle.pending.attack.damageBonus], [1, 4, 'obuchowe', glaive.damageBonus]);
  assert.equal(s.fighter('hero').bonus, 'Pole Strike');
  s.damage({}, () => 1, s.player);
  assert.equal(s.call('act', pole, s.player).status, 409, 'one Bonus Action');
}));

test('War Caster: advantage when concentration is saved', () => on({ hero: { classId: 'wizard', level: 9, values: { int: 18 }, spells: ['bless'], feats: ['War Caster'] }, first: 'ogre' }, s => {
  assert.equal(s.fighter('hero').concentrationAdvantage, true);
}));

test('known maneuvers are not exchanged during a battle', () => on({ hero: master(['parry', 'riposte', 'trip-attack', 'rally', 'ambush']) }, s => {
  const ask = (method, body = {}) => { let reply; handleStatistics(s.db, { ...s.player, role: 'player' }, '/api/characters/1/statistics', method, body, (status, data) => { reply = { status, ...data }; }); return reply; };
  const save = () => { const { statistics, revision } = ask('GET'); statistics.traits.maneuvers = ['parry', 'riposte', 'trip-attack', 'rally', 'feinting-attack']; return ask('POST', { ...statistics, expectedRevision: revision }); };
  const refused = save();
  assert.equal(refused.status, 409, refused.error);
  assert.match(refused.error, /manewrów/);
  assert.ok(JSON.parse(s.db.prepare('SELECT data FROM character_statistics WHERE character_id = 1').get().data).traits.maneuvers.includes('ambush'));
}));
