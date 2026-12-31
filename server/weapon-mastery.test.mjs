import { test } from 'node:test';
import assert from 'node:assert/strict';
import { battleFixture } from './test-fixtures/battle.mjs';
import { answerFlow } from './test-fixtures/reactions.mjs';
import { handleStatistics } from './statistics.mjs';
import { resourceState, saveResources } from './spell-resources.mjs';
import { weaponMasteryChoicesValid, weaponMasteryCount, weaponMasteryEligible, weapons } from '../shared/weapon-mastery.mjs';
import options from '../shared/character-options.json' with { type: 'json' };

const paladin = 'Paladyn (Paladin)', ranger = 'Łowca (Ranger)', rogue = 'Łotrzyk (Rogue)';
const barbarian = 'Barbarzyńca (Barbarian)', fighter = 'Wojownik (Fighter)';

function character(name, choices) {
  const fixture = battleFixture({});
  const { db, player } = fixture;
  db.prepare('UPDATE characters SET class = ? WHERE id = 1').run(name);
  const data = () => JSON.parse(db.prepare('SELECT data FROM character_statistics WHERE character_id = 1').get().data);
  const store = weaponMastery => { const stats = data(); stats.choices = { ...stats.choices, weaponMastery }; db.prepare('UPDATE character_statistics SET data = ? WHERE character_id = 1').run(JSON.stringify(stats)); };
  if (choices) store(choices);
  const choose = weaponMastery => {
    let result;
    handleStatistics(db, player, '/api/characters/1/choices', 'POST', { weaponMastery, fightingStyle: '' }, (status, body) => { result = { status, ...body }; });
    return result;
  };
  let rests = 0;
  const longRest = () => saveResources(db, 1, { ...resourceState(db, 1), lastLongRest: ++rests });
  return { ...fixture, choose, longRest, saved: () => data().choices.weaponMastery };
}

test('the number of known masteries follows the class table for all twelve classes', () => {
  const expected = { [barbarian]: [2, 3, 4, 4], [fighter]: [3, 4, 5, 6], [paladin]: [2, 2, 2, 2], [ranger]: [2, 2, 2, 2], [rogue]: [2, 2, 2, 2] };
  assert.equal(options.classes.length, 12);
  for (const { name } of options.classes) {
    assert.deepEqual([1, 4, 10, 16].map(level => weaponMasteryCount({ class: name, level })), expected[name] ?? [0, 0, 0, 0], name);
  }
});

test('only weapons the class is proficient with can be chosen', () => {
  const eligible = name => weapons.filter(weapon => weaponMasteryEligible({ class: name }, weapon)).map(weapon => weapon.id);
  for (const name of [fighter, paladin, ranger]) assert.equal(eligible(name).length, weapons.length);
  assert.ok(eligible(barbarian).every(id => weapons.find(weapon => weapon.id === id).type !== 'dystansowa'));
  assert.ok(eligible(barbarian).includes('longsword'));
  for (const id of ['dagger', 'shortbow', 'rapier', 'shortsword', 'scimitar', 'whip', 'hand-crossbow']) assert.ok(eligible(rogue).includes(id), id);
  for (const id of ['longsword', 'greatsword', 'longbow', 'heavy-crossbow']) assert.ok(!eligible(rogue).includes(id), id);
  const valid = values => weaponMasteryChoicesValid({ class: rogue, level: 5 }, values);
  assert.ok(valid([]));
  assert.ok(valid(['dagger', 'rapier']));
  for (const values of [['longsword'], ['dagger', 'dagger'], ['dagger', 'rapier', 'whip'], ['unknown'], [null], null, 'dagger']) assert.ok(!valid(values), JSON.stringify(values));
  assert.ok(!weaponMasteryChoicesValid({ class: 'Bard', level: 20 }, ['dagger']));
});

test('an existing Paladin, Ranger or Rogue may fill empty choices and later change both, once per Long Rest', () => {
  for (const name of [paladin, ranger, rogue]) {
    const f = character(name);
    try {
      assert.equal(f.choose(['dagger']).status, 200, name);
      assert.equal(f.choose(['dagger', 'shortsword']).status, 200);
      assert.match(f.choose(['rapier', 'shortbow']).error, /raz po każdym długim odpoczynku/);
      f.longRest();
      assert.equal(f.choose(['rapier', 'shortbow']).status, 200);
      assert.equal(f.choose(['dagger', 'shortbow']).status, 400);
      assert.deepEqual(f.saved(), ['rapier', 'shortbow']);
      f.longRest();
      assert.equal(f.choose(['dagger', 'shortbow']).status, 200);
    } finally { f.db.close(); }
  }
});

test('Barbarian and Fighter change one mastery per Long Rest', () => {
  for (const name of [barbarian, fighter]) {
    const f = character(name, ['dagger', 'longsword']);
    try {
      assert.equal(f.choose(['dagger', 'mace']).status, 400, name);
      f.longRest();
      assert.equal(f.choose(['spear', 'mace']).status, 400);
      assert.equal(f.choose(['dagger', 'mace']).status, 200);
      assert.match(f.choose(['dagger', 'spear']).error, /jedną broń/);
    } finally { f.db.close(); }
  }
});

test('a chosen mastery works in combat for the added classes and an unchosen one does not', () => {
  for (const name of [paladin, ranger, rogue]) for (const chosen of [false, true]) {
    const f = character(name, chosen ? ['dagger'] : []);
    try {
      f.db.exec(`UPDATE characters SET level = 1 WHERE id = 1; UPDATE character_items SET weapon_id = 'shortsword' WHERE id = 1;
        INSERT INTO character_items (id,character_id,name,quantity,slot,equipped,weapon_id) VALUES (3,1,'Dagger',1,'off-hand',1,'dagger')`);
      const targetId = f.start().battle.fighters[1].id;
      const attack = { kind: 'attack', slot: 'action', targetId, roll: 1 };
      assert.equal(f.call('act', { ...attack, attackId: '1' }, f.player).status, 200);
      assert.equal(f.call('act', { ...attack, attackId: '3' }, f.player).status, chosen ? 200 : 409, name);
    } finally { f.db.close(); }
  }
});

// The effects of all eight properties, in a real battle. Hero (Strength +3,
// proficiency +3) acts first, then the ogre (80 HP, speed 30), then the ally.
const HERO = 0, OGRE = 1, ALLY = 2;
const byProperty = { Cleave: 'greataxe', Graze: 'glaive', Push: 'warhammer', Sap: 'longsword', Slow: 'club', Topple: 'quarterstaff', Vex: 'handaxe' };
function duel(weapon, check, { level = 5, chosen = [weapon], sql = '' } = {}) {
  const f = battleFixture({});
  try {
    f.db.prepare('UPDATE character_items SET weapon_id = ?').run(weapon);
    f.db.prepare('UPDATE characters SET level = ? WHERE id = 1').run(level);
    f.db.prepare("UPDATE character_statistics SET data = json_set(data, '$.choices.weaponMastery', json(?)) WHERE character_id = 1").run(JSON.stringify(chosen));
    if (sql) f.db.exec(sql);
    const ids = f.start().battle.fighters.map(fighter => fighter.id);
    const act = (kind, body = {}, user = f.player) => f.call('act', { kind, ...body }, user);
    const swing = (roll, extra = {}) => act('attack', { slot: 'action', attackId: '1', targetId: ids[OGRE], roll, ...extra });
    const strike = (extra = {}, attack = {}) => {
      const hit = swing(15, attack);
      assert.equal(hit.status, 200, hit.error);
      return act('damage', { rolls: Array(hit.battle.pending.attack.dice).fill(1), ...extra });
    };
    // Ends turns up to the next turn of the given creature.
    const until = index => { let last; do { last = f.call('next'); assert.equal(last.status, 200, last.error); } while (last.battle.fighters[last.battle.turn].id !== ids[index]); return last; };
    const ogreHits = () => act('attack', { slot: 'action', targetId: ids[HERO], attack: { name: 'Pałka', bonus: 1, dice: 0, sides: 0, damageBonus: 1, type: 'obuchowe' }, attackRange: 'melee', roll: 2 }, f.gm);
    check({ ...f, ids, act, swing, strike, until, ogreHits, fighter: index => f.call().battle.fighters[index], seen: () => f.call('', {}, f.player).battle });
  } finally { f.db.close(); }
}

test('every weapon of the catalogue has one of the eight properties and a Polish description', async () => {
  const { masteryProperties } = await import('../shared/weapon-mastery.mjs');
  assert.deepEqual([...new Set(weapons.map(weapon => weapon.mastery))].sort(), [...Object.keys(byProperty), 'Nick'].sort());
  for (const [property, id] of Object.entries(byProperty)) assert.equal(weapons.find(weapon => weapon.id === id).mastery, property, id);
  assert.ok(Object.values(masteryProperties).every(text => text.length > 20));
});

test('no property works for a weapon whose mastery was not chosen', () => {
  for (const id of Object.values(byProperty)) duel(id, ({ strike, swing, fighter, seen }) => {
    const { battle, error } = strike({ topple: true, pushFeet: 10, confirmedSize: true });
    assert.ok(battle, error);
    assert.deepEqual([battle.pending, battle.cleave ?? null, battle.fighters[OGRE].masteryEffects], [null, null, undefined], id);
    assert.deepEqual([fighter(OGRE).speed, fighter(HERO).vexTargets], [30, undefined]);
    assert.ok(!battle.log.some(entry => /Push|Topple|Sap|Slow|Vex/.test(entry)));
    assert.equal(swing(1).status, 200);
    assert.equal(seen().grazeOffer, null);
  }, { chosen: [] });
});

test('Graze: a miss offers damage equal to the ability modifier, once, until the next action', () => duel('glaive', f => {
  assert.equal(f.act('graze').status, 409);
  const missed = f.swing(1).battle;
  assert.deepEqual(missed.grazeOffer, { actorId: f.ids[HERO], targetId: f.ids[OGRE], amount: 3, melee: true });
  assert.equal(f.act('graze', {}, f.other).status, 409);
  const grazed = f.act('graze');
  assert.equal(grazed.status, 200, grazed.error);
  assert.deepEqual([grazed.battle.fighters[OGRE].damageTaken, grazed.battle.grazeOffer, grazed.battle.fighters[HERO].attacksLeft], [3, null, 1]);
  assert.equal(f.act('graze').status, 409);
  // The second attack misses again and a move closes the offer. A hit gives none.
  assert.ok(f.swing(1).battle.grazeOffer);
  assert.equal(f.act('move', { feet: 5, terrainFeet: 0, movementMode: 'walk' }).battle.grazeOffer, null);
  assert.equal(f.act('graze').status, 409);
  f.until(HERO);
  assert.equal(f.swing(15).battle.grazeOffer, null);
}));

test('Graze ends when another feature turns the miss into a hit', () => duel('glaive', f => {
  saveResources(f.db, 1, { ...resourceState(f.db, 1), bardicInspiration: { die: 6, expiresAt: Date.now() + 60000 } });
  const missed = f.swing(4);
  const { result } = answerFlow(f.call, missed, { 1: f.player, 2: f.other, gm: f.gm }, { use: { [f.ids[HERO]]: { 'bardic-inspiration': {} } }, dice: () => [6] });
  assert.deepEqual([result.battle.pending.kind, result.battle.grazeOffer], ['damage', null]);
  assert.equal(f.act('graze').status, 409);
}));

test('Push moves a creature of a confirmed size by at most 10 feet, and only when chosen', () => duel('warhammer', f => {
  assert.equal(f.swing(15).status, 200);
  for (const extra of [{ pushFeet: 10 }, { pushFeet: 15, confirmedSize: true }, { pushFeet: -5, confirmedSize: true }, { pushFeet: 2.5, confirmedSize: true }])
    assert.match(f.act('damage', { rolls: [1], ...extra }).error, /Push działa/);
  assert.ok(f.act('damage', { rolls: [1], pushFeet: 10, confirmedSize: true }).battle.log.some(entry => /Push 10 stóp/.test(entry)));
  assert.equal(f.strike().battle.log.filter(entry => /Push/.test(entry)).length, 1);
}));

test('Sap: disadvantage on one attack before the attacker’s next turn', () => duel('longsword', f => {
  assert.deepEqual(f.strike().battle.fighters[OGRE].masteryEffects, ['Sap']);
  f.strike();
  f.until(OGRE);
  assert.deepEqual(f.call().battle.attackHints[f.ids[HERO]], { advantage: false, disadvantage: true });
  assert.equal(f.seen().attackHints, undefined);
  assert.match(f.ogreHits().error, /dwie kości/);
  assert.equal(f.act('attack', { slot: 'action', targetId: f.ids[HERO], attack: { name: 'Pałka', bonus: 1, dice: 0, sides: 0, damageBonus: 1, type: 'obuchowe' }, attackRange: 'melee', roll: 19, roll2: 2 }, f.gm).battle.pending, null);
  // One attack used up both hits.
  assert.equal(f.seen().fighters[OGRE].masteryEffects, undefined);
}));

test('Sap and Slow that were not used end at the start of the attacker’s next turn', () => {
  for (const weapon of ['longsword', 'club']) duel(weapon, f => {
    f.strike();
    f.until(ALLY);
    assert.equal(f.seen().fighters[OGRE].masteryEffects.length, 1);
    f.until(HERO);
    assert.equal(f.seen().fighters[OGRE].masteryEffects, undefined);
    assert.equal(f.fighter(OGRE).speed, 30);
  });
});

test('Slow takes 10 feet once, however many hits, and only after damage', () => {
  duel('club', f => {
    f.strike(); f.strike();
    assert.equal(f.fighter(OGRE).speed, 20);
  });
  const immune = "UPDATE game_monster_entries SET id = id";
  duel('club', f => {
    const { battle } = f.call();
    battle.fighters[OGRE].damageImmunities = ['obuchowe'];
    const row = JSON.parse(f.db.prepare('SELECT data FROM session_battles').get().data);
    row.fighters[OGRE].damageImmunities = ['Bludgeoning'];
    f.db.prepare('UPDATE session_battles SET data = ?').run(JSON.stringify(row));
    const struck = f.strike().battle;
    assert.deepEqual([struck.fighters[OGRE].damageTaken, struck.fighters[OGRE].masteryEffects], [0, undefined]);
  }, { sql: immune });
});

test('Vex: advantage on the next attack against that creature, until the end of the next own turn', () => duel('handaxe', f => {
  f.strike();
  assert.deepEqual(f.seen().attackHints, { [f.ids[OGRE]]: { advantage: true, disadvantage: false } });
  assert.equal(f.swing(15, { targetId: f.ids[ALLY] }).status, 200);
  assert.equal(f.act('damage', { rolls: [1] }).status, 200);
  f.until(HERO);
  assert.match(f.swing(15).error, /dwie kości/);
  const missed = f.swing(1, { roll2: 2 });
  assert.equal(missed.status, 200, missed.error);
  assert.equal(f.swing(15).status, 200);
  assert.equal(f.act('damage', { rolls: [1] }).status, 200);
  // Unused, it lasts through the whole next turn and no longer.
  f.until(HERO);
  assert.equal(f.seen().attackHints[f.ids[OGRE]].advantage, true);
  f.until(OGRE); f.until(HERO);
  assert.deepEqual(f.seen().attackHints, {});
}));

test('Topple: Constitution save against 8 + ability + proficiency, one per hit', () => duel('quarterstaff', f => {
  for (const [roll, prone] of [[20, false], [2, true]]) {
    const { battle, error } = f.strike({ topple: true });
    assert.ok(battle, error);
    assert.deepEqual([battle.pending.dc, battle.pending.spec.save], [14, 'con']);
    assert.equal(f.swing(15).status, 409);
    assert.equal(f.act('spell-save', { targetId: f.ids[OGRE], roll }, f.player).status, 409);
    assert.equal(f.act('spell-save', { targetId: f.ids[OGRE], roll }, f.gm).status, 200);
    // A successful save ends it at once; a failed one is applied by the attacker.
    assert.equal(f.act('spell-effect', { rolls: [] }).status, prone ? 200 : 409);
    assert.equal(Boolean(f.fighter(OGRE).prone), prone);
  }
}));

test('Topple does not knock down a monster immune to Prone, nor one that has died', () => {
  duel('quarterstaff', f => {
    const row = JSON.parse(f.db.prepare('SELECT data FROM session_battles').get().data);
    row.monsterStatBlocks = { ooze: { conditionImmunities: ['Prone'] } }; row.fighters[OGRE].monsterStatBlockId = 'ooze';
    f.db.prepare('UPDATE session_battles SET data = ?').run(JSON.stringify(row));
    f.strike({ topple: true });
    assert.equal(f.act('spell-save', { targetId: f.ids[OGRE], roll: 1 }, f.gm).status, 200);
    assert.ok(f.act('spell-effect', { rolls: [] }).battle.log.some(entry => /odporność na Prone/.test(entry)));
    assert.ok(!f.fighter(OGRE).prone);
  });
  duel('quarterstaff', f => assert.equal(f.strike({ topple: true }).battle.pending, null), { sql: "UPDATE game_monster_entries SET hp = 1" });
});

test('Cleave: one extra attack a turn, on another creature, without the ability modifier', () => duel('greataxe', f => {
  const cleave = { cleave: true, confirmedCleave: true, targetId: f.ids[ALLY] };
  assert.equal(f.swing(15, cleave).status, 409);
  assert.equal(f.strike().battle.cleave.targetId, f.ids[OGRE]);
  assert.equal(f.swing(15, { ...cleave, targetId: f.ids[OGRE] }).status, 409);
  assert.equal(f.swing(15, { ...cleave, confirmedCleave: false }).status, 409);
  const { pending, fighters } = f.swing(15, cleave).battle;
  assert.deepEqual([pending.attack.damageBonus, fighters[HERO].attacksLeft], [0, 1]);
  assert.equal(f.act('damage', { rolls: [1] }).battle.cleave ?? null, null);
  // The second attack of the action hits, but this turn's extra attack is spent.
  assert.equal(f.strike().battle.cleave ?? null, null);
  f.until(HERO);
  assert.ok(f.strike().battle.cleave);
}));

test('Nick: the extra Light attack belongs to the Attack action, once per turn, and leaves the bonus action', () => duel('shortsword', f => {
  const nick = { attackId: '3' };
  assert.equal(f.swing(1).status, 200);
  assert.equal(f.swing(1).status, 200);
  assert.equal(f.fighter(HERO).attacksLeft, 0);
  assert.equal(f.swing(1, nick).status, 200);
  assert.equal(f.fighter(HERO).bonus, '');
  assert.equal(f.swing(1, nick).status, 409);
  assert.equal(f.swing(1, { ...nick, slot: 'bonus' }).status, 409);
}, { chosen: ['dagger'], sql: "INSERT INTO character_items (id,character_id,name,quantity,slot,equipped,weapon_id) VALUES (3,1,'Dagger',1,'off-hand',1,'dagger')" }));

test('Tactical Master from level 9 replaces the property of one attack', () => {
  duel('glaive', f => assert.equal(f.swing(15, { mastery: 'Push' }).status, 409));
  duel('glaive', f => {
    assert.equal(f.swing(1, { mastery: 'Push' }).battle.grazeOffer, null);
    assert.deepEqual(f.strike({}, { mastery: 'Sap' }).battle.fighters[OGRE].masteryEffects, ['Sap']);
    assert.equal(f.swing(15, { mastery: 'Topple' }).status, 409);
  }, { level: 9 });
});
