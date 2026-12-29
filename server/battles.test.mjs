import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from './db.mjs';
import { emptyStatistics } from './statistics.mjs';
import { handleBattles } from './battles.mjs';
import { handleStatistics } from './statistics.mjs';
import { handleGames } from './games.mjs';
import { exportRows, hydrate } from './firestore.mjs';
import { resourceState, saveResources, handleSpellResources, publicCaster } from './spell-resources.mjs';
import { restRequestWithRations } from './test-fixtures/rest.mjs';
import { rageProfile, barbarianResistance, frenzyDice, wolfAttackAdvantage } from '../shared/barbarian.mjs';

function barbarianFixture(level = 1) {
  const f = fixture();
  f.db.prepare('UPDATE characters SET class = ?, level = ? WHERE id = 1').run('Barbarzyńca (Barbarian)', level);
  return f;
}

test('Vengeance attack activates vow atomically, grants advantage and uses no bonus action', () => {
  const { db, call, start, player } = fixture();
  try {
    db.prepare('UPDATE characters SET class = ?, subclass = ?, level = ? WHERE id = 1').run('Paladyn (Paladin)', 'Oath of Vengeance', 3);
    const b = start().battle, targetId = b.fighters[1].id;
    const attack = { kind: 'attack', slot: 'action', attackId: '1', targetId, vowTargetId: targetId, roll: 1 };
    assert.equal(call('act', attack, player).status, 409);
    assert.equal(resourceState(db, 1).channelDivinitySpent, undefined);
    const result = call('act', { ...attack, roll2: 19 }, player);
    assert.equal(result.status, 200);
    assert.equal(result.battle.pending.kind, 'damage');
    assert.equal(result.battle.fighters[0].bonus, '');
    assert.equal(result.battle.fighters[0].vowOfEnmity.targetId, targetId);
    assert.equal(resourceState(db, 1).channelDivinitySpent, 1);
  } finally { db.close(); }
});

test('Danger Sense is level gated, works without Rage, cancels disadvantage and switches off during incapacitation', () => {
  for (const level of [1, 2]) {
    const { db, call, start, player } = barbarianFixture(level);
    try {
      const id = start().battle.fighters[0].id;
      assert.equal(call('act', { kind: 'saving-throw', ability: 'dex', roll: 7 }, player).status, level === 1 ? 200 : 409);
      if (level === 1) continue;
      const saved = call('act', { kind: 'saving-throw', ability: 'dex', roll: 2, roll2: 18 }, player);
      assert.match(saved.battle.log.at(-1), /19\./);
      assert.equal(call('act', { kind: 'saving-throw', ability: 'dex', roll: 7, disadvantage: true }, player).status, 200);
      call('act', { kind: 'condition', actorId: id, condition: 'incapacitated', enabled: true });
      const disabled = call('act', { kind: 'saving-throw', ability: 'dex', roll: 7 }, player);
      assert.equal(disabled.status, 200); assert.match(disabled.battle.log.at(-1), /8\./);
      call('act', { kind: 'condition', actorId: id, condition: 'incapacitated', enabled: false });
      assert.equal(call('act', { kind: 'saving-throw', ability: 'dex', roll: 7 }, player).status, 409);
    } finally { db.close(); }
  }
});

test('Reckless Attack grants Strength advantage and exposes the barbarian until the start of their next turn', () => {
  const { db, call, start, player } = barbarianFixture(5);
  try {
    const b = start().battle, id = b.fighters[0].id, targetId = b.fighters[1].id;
    assert.equal(call('act', { kind: 'attack', slot: 'action', attackId: '1', targetId, reckless: true, roll: 1 }, player).status, 409);
    assert.equal(call().battle.fighters[0].attackRollMade, false);
    const r = call('act', { kind: 'attack', slot: 'action', attackId: '1', targetId, reckless: true, roll: 1, roll2: 19 }, player);
    assert.equal(r.status, 200); assert.equal(r.battle.pending.kind, 'damage'); assert.equal(r.battle.fighters[0].recklessActive, true);
    assert.equal(r.battle.fighters[0].rage, undefined);
    call('act', { kind: 'damage', rolls: [1] }, player);
    assert.equal(call('act', { kind: 'attack', slot: 'action', attackId: 'unarmed', targetId, roll: 5 }, player).status, 409);
    assert.equal(call('act', { kind: 'attack', slot: 'action', attackId: 'unarmed', targetId, roll: 1, disadvantage: true }, player).status, 200);
    call('next', {}, player);
    const attack = { name: 'Club', bonus: 5, dice: 1, sides: 8, damageBonus: 4 };
    assert.equal(call('act', { kind: 'attack', slot: 'action', targetId: id, roll: 1, attack }).status, 409);
    const enemy = call('act', { kind: 'attack', slot: 'action', targetId: id, roll: 1, roll2: 19, attack });
    assert.equal(enemy.battle.pending.kind, 'damage');
    call('act', { kind: 'damage', rolls: [1] });
    call('next');
    assert.equal(call().battle.fighters[0].recklessActive, true);
    const next = call('next'); assert.equal(next.battle.fighters[0].recklessActive, false); assert.equal(next.battle.fighters[0].attackRollMade, false);
  } finally { db.close(); }
});

test('Reckless Attack cannot be chosen after the first roll or below level two', () => {
  for (const level of [1, 5]) {
    const { db, call, start, player } = barbarianFixture(level);
    try {
      const targetId = start().battle.fighters[1].id;
      const attack = { kind: 'attack', slot: 'action', attackId: '1', targetId, roll: 1 };
      if (level === 1) assert.equal(call('act', { ...attack, reckless: true, roll2: 2 }, player).status, 409);
      else {
        assert.equal(call('act', attack, player).status, 200);
        assert.equal(call('act', { ...attack, reckless: true, roll2: 2 }, player).status, 409);
        assert.equal(call().battle.fighters[0].recklessActive, false);
      }
    } finally { db.close(); }
  }
});

test('Reckless Attack may be declared on a Dexterity attack but only Strength attacks gain its advantage', () => {
  const { db, call, start, player } = barbarianFixture(5);
  try {
    db.exec("UPDATE character_items SET weapon_id = 'rapier' WHERE id = 1");
    const stats = JSON.parse(db.prepare('SELECT data FROM character_statistics WHERE character_id = 1').get().data);
    stats.values.dex = 18;
    db.prepare('UPDATE character_statistics SET data = ? WHERE character_id = 1').run(JSON.stringify(stats));
    const targetId = start().battle.fighters[1].id;
    assert.equal(call('act', { kind: 'attack', slot: 'action', attackId: '1', targetId, reckless: true, roll: 1 }, player).status, 200);
    assert.equal(call('act', { kind: 'attack', slot: 'action', attackId: '1', ability: 'str', targetId, roll: 1 }, player).status, 409);
    assert.equal(call('act', { kind: 'attack', slot: 'action', attackId: '1', ability: 'str', targetId, roll: 1, roll2: 2 }, player).status, 200);
  } finally { db.close(); }
});

test('Primal Knowledge uses its extra skill proficiency even without the original ability score', () => {
  const { db, call, start, player } = barbarianFixture(3);
  try {
    const stats = JSON.parse(db.prepare('SELECT data FROM character_statistics WHERE character_id = 1').get().data);
    stats.values.wis = null; stats.traits = { primalSkill: ['perception'] };
    db.prepare('UPDATE character_statistics SET data = ? WHERE character_id = 1').run(JSON.stringify(stats));
    start(); call('act', { kind: 'rage' }, player);
    const r = call('act', { kind: 'ability-check', skill: 'perception', primal: true, roll: 5, roll2: 15 }, player);
    assert.equal(r.status, 200); assert.match(r.battle.log.at(-1), /20\./);
  } finally { db.close(); }
});

test('finesse Strength selection, off-hand and unarmed strikes receive Rage damage but Dexterity does not', () => {
  const { db, call, start, player } = barbarianFixture(5);
  try {
    db.exec("UPDATE character_items SET weapon_id = 'scimitar' WHERE id = 1; INSERT INTO character_items (id,character_id,name,quantity,slot,equipped,weapon_id) VALUES (3,1,'Dagger',1,'off-hand',1,'dagger')");
    const stats = JSON.parse(db.prepare('SELECT data FROM character_statistics WHERE character_id = 1').get().data);
    stats.values.dex = 18;
    stats.choices.weaponMastery = ['dagger'];
    db.prepare('UPDATE character_statistics SET data = ? WHERE character_id = 1').run(JSON.stringify(stats));
    const b = start().battle, targetId = b.fighters[1].id;
    call('act', { kind: 'rage' }, player);
    let r = call('act', { kind: 'attack', slot: 'action', attackId: '1', targetId, roll: 20 }, player);
    assert.equal(r.battle.pending.attack.damageBonus, 4);
    call('act', { kind: 'damage', rolls: [1,1] }, player);
    r = call('act', { kind: 'attack', slot: 'action', attackId: '3', ability: 'str', targetId, roll: 20 }, player);
    assert.equal(r.battle.pending.attack.damageBonus, 2);
    call('act', { kind: 'damage', rolls: [1,1] }, player);
    r = call('act', { kind: 'attack', slot: 'action', attackId: 'unarmed', targetId, roll: 20 }, player);
    assert.equal(r.battle.pending.attack.damageBonus, 6);
  } finally { db.close(); }
});

test('typed monster attacks automatically apply Rage resistance and Incapacitated ends basic Rage', () => {
  const { db, call, start, player } = barbarianFixture();
  try {
    const id = start().battle.fighters[0].id;
    call('act', { kind: 'rage' }, player); call('next', {}, player);
    const attack = { name: 'Club', bonus: 5, dice: 1, sides: 8, damageBonus: 4, type: 'obuchowe' };
    assert.equal(call('act', { kind: 'attack', slot: 'action', targetId: id, roll: 15, attack }).status, 200);
    assert.equal(call('act', { kind: 'damage', rolls: [7] }).battle.fighters[0].hp, 28);
    assert.equal(call('act', { kind: 'condition', actorId: id, condition: 'incapacitated', enabled: true }, player).status, 409);
    assert.equal(call('act', { kind: 'condition', actorId: id, condition: 'incapacitated', enabled: true }).battle.fighters[0].rage, null);
  } finally { db.close(); }
});

test('Persistent Rage continues beyond 100 rounds and its initiative recovery does not reset next battle', () => {
  const { db, call, start, player } = barbarianFixture(15);
  try {
    const id = start().battle.fighters[0].id;
    call('act', { kind: 'rage-recover', actorId: id }, player);
    call('act', { kind: 'rage', feet: 15 }, player);
    assert.equal(call().battle.fighters[0].pounceMoved, 15);
    for (let round = 1; round <= 100; round++) {
      assert.ok(call().battle.fighters[0].rage);
      call('next', {}, player); call('next'); call('next');
    }
    assert.ok(call().battle.fighters[0].rage);
    assert.equal(call('end').battle.fighters[0].rage, null);
    const next = start();
    assert.equal(next.battle.fighters[0].rageUses, 4);
    assert.equal(next.battle.fighters[0].rageRecoveryOffered, false);
  } finally { db.close(); }
});

test('an ongoing Rage can be extended past the limit in an older battle save', () => {
  const { db, call, start, player } = barbarianFixture();
  try {
    start();
    call('act', { kind: 'rage' }, player);
    const battle = JSON.parse(db.prepare('SELECT data FROM session_battles').get().data);
    battle.round = 101;
    Object.assign(battle.fighters[0].rage, { maxRound: 101, expiresRound: 101 });
    battle.fighters[0].bonus = '';
    db.prepare('UPDATE session_battles SET data = ?').run(JSON.stringify(battle));

    const extended = call('act', { kind: 'rage-extend' }, player);
    assert.equal(extended.status, 200, extended.error);
    assert.equal(extended.battle.fighters[0].rage.expiresRound, 102);
  } finally { db.close(); }
});

test('GM-confirmed enemy saving throw extends Rage and invalid Pounce activation rolls back resource consumption', () => {
  const { db, call, start, player } = barbarianFixture(7);
  try {
    const b = start().battle;
    assert.equal(call('act', { kind: 'rage', feet: 21 }, player).status, 409);
    assert.equal(publicCaster(db, 1).barbarian.uses, 4);
    call('act', { kind: 'rage', feet: 15 }, player);
    call('next', {}, player); call('next'); call('next');
    assert.equal(call('act', { kind: 'rage-force-save', actorId: b.fighters[0].id, targetId: b.fighters[2].id }).status, 409);
    const r = call('act', { kind: 'rage-force-save', actorId: b.fighters[0].id, targetId: b.fighters[1].id });
    assert.equal(r.status, 200); assert.equal(r.battle.fighters[0].rage.expiresRound, 3);
  } finally { db.close(); }
});

test('Rage scales at class level thresholds and is absent for other classes', () => {
  for (const [level, max, damage] of [[1,2,2],[3,3,2],[6,4,2],[9,4,3],[12,5,3],[16,5,4],[17,6,4],[20,6,4]]) {
    assert.deepEqual([rageProfile({ class: 'Barbarzyńca (Barbarian)', level }).max, rageProfile({ class: 'Barbarian', level }).damage], [max, damage]);
  }
  assert.equal(rageProfile({ class: 'Fighter', level: 20 }).max, 0);
});

test('manual Strength hits apply the Rage bonus and enemy rolls extend Rage without spending a use', () => {
  const { db, call, start, player } = barbarianFixture(9);
  try {
    const [hero, enemy] = start().battle.fighters;
    const active = call('act', { kind: 'rage' }, player);
    const uses = active.battle.fighters[0].rageUses;
    const advanceRound = () => { call('next', {}, player); call('next'); call('next'); };
    advanceRound();
    assert.equal(call('act', { kind: 'request', slot: 'action', description: 'Atak toporem poza formularzem' }, player).status, 200);
    const resolved = call('act', { kind: 'resolve', note: 'Trafienie', targetId: enemy.id, effect: 'damage',
      amount: 9, damageType: 'cięte', rageTrigger: 'strength-attack' });
    assert.equal(resolved.status, 200, resolved.error);
    assert.equal(resolved.battle.fighters[1].lastDamage.amount, 12);
    assert.match(resolved.battle.log.at(-1), /obrażenia: 12, premia Szału \+3/);
    assert.equal(resolved.battle.fighters[0].rage.expiresRound, 3);

    const received = call('act', { kind: 'resolve', note: 'Cios wroga', targetId: hero.id, effect: 'damage',
      sourceId: enemy.id, amount: 11, damageType: 'Slashing' });
    assert.equal(received.battle.fighters[0].lastDamage.amount, 5);
    assert.match(received.battle.log.at(-1), /obrażenia: 5/);
    advanceRound();

    const miss = call('act', { kind: 'resolve', note: 'Pudło', targetId: enemy.id, effect: 'none',
      sourceId: hero.id, rageTrigger: 'attack' });
    assert.equal(miss.status, 200, miss.error);
    assert.equal(miss.battle.fighters[1].damageTaken, 12);
    assert.equal(miss.battle.fighters[0].rage.expiresRound, 4);
    assert.equal(miss.battle.fighters[0].rageUses, uses);
  } finally { db.close(); }
});

test('Rage extends when a creature is forced to save against Breath Weapon, after the GM selects targets', () => {
  const { db, call, start, player } = barbarianFixture(5);
  try {
    db.prepare('UPDATE characters SET species = ? WHERE id = 1').run('Smokowiec (Dragonborn)');
    const stats = JSON.parse(db.prepare('SELECT data FROM character_statistics WHERE character_id = 1').get().data);
    stats.traits.dragonbornAncestry = ['red'];
    db.prepare('UPDATE character_statistics SET data = ? WHERE character_id = 1').run(JSON.stringify(stats));
    const [hero, enemy] = start().battle.fighters;
    call('act', { kind: 'rage' }, player);
    call('next', {}, player); call('next'); call('next');
    const declared = call('act', { kind: 'breath-weapon', slot: 'action' }, player);
    assert.equal(declared.status, 200, declared.error);
    assert.equal(declared.battle.fighters[0].rage.expiresRound, 2);
    const forced = call('act', { kind: 'species-breath-targets', actorId: hero.id, targetIds: [enemy.id], confirmed: true });
    assert.equal(forced.status, 200, forced.error);
    assert.equal(forced.battle.fighters[0].rage.expiresRound, 3);
  } finally { db.close(); }
});

test('Rage consumes the bonus action, breaks concentration, persists uses and adds damage once on a critical', () => {
  const { db, call, start, player } = barbarianFixture(9);
  try {
    const state = resourceState(db, 1); state.concentration = 'Light'; saveResources(db, 1, state);
    const b = start().battle;
    const r = call('act', { kind: 'rage' }, player); assert.equal(r.status, 200);
    assert.equal(r.battle.fighters[0].rageUses, 3); assert.equal(r.battle.fighters[0].concentration, null);
    assert.equal(resourceState(db, 1).concentration, null);
    assert.equal(call('act', { kind: 'rage' }, player).status, 409);
    assert.equal(resourceState(db, 1).rageUses, 3);
    assert.equal(call('act', { kind: 'cast', actorId: b.fighters[0].id, slot: 'action' }, player).status, 409);
    const hit = call('act', { kind: 'attack', slot: 'action', attackId: '1', targetId: b.fighters[1].id, roll: 20 }, player);
    assert.equal(hit.battle.pending.attack.damageBonus, 6);
    assert.equal(call('act', { kind: 'damage', rolls: [4,4] }, player).status, 200);
    assert.equal(call().battle.fighters[1].hp, 66);
    assert.equal(publicCaster(db, 1).barbarian.uses, 3);
  } finally { db.close(); }
});

test('Rage resistance halves physical damage once and does not affect fire', () => {
  const { db, call, start, player } = barbarianFixture();
  try {
    const id = start().battle.fighters[0].id;
    call('act', { kind: 'rage' }, player);
    let r = call('act', { kind: 'resolve', note: 'hit', targetId: id, effect: 'damage', amount: 11, damageType: 'cięte' });
    assert.equal(r.battle.fighters[0].hp, 28);
    r = call('act', { kind: 'resolve', note: 'fire', targetId: id, effect: 'damage', amount: 7, damageType: 'ogień' });
    assert.equal(r.battle.fighters[0].hp, 21);
  } finally { db.close(); }
});

test('catalog defenses apply to individual weapon damage types and manual damage in an existing fight', () => {
  const { db, call, player } = fixture({});
  try {
    db.exec("UPDATE character_items SET weapon_id = 'dagger', source_id = 'dagger-of-gleaming' WHERE id = 1");
    const { battle } = call('start', { fighters: [
      { memberId: 1, initiative: 20 },
      { enemyId: 'srd521-fire-elemental', enemySource: 'srd', initiative: 10 },
    ] });
    const [, elemental] = battle.fighters;
    const stored = JSON.parse(db.prepare('SELECT data FROM session_battles').get().data);
    const oldFighter = stored.fighters[1];
    delete oldFighter.damageResistances;
    delete oldFighter.damageImmunities;
    delete oldFighter.damageVulnerabilities;
    db.prepare('UPDATE session_battles SET data = ?').run(JSON.stringify(stored));

    const attack = call('act', { kind: 'attack', slot: 'action', attackId: '1', targetId: elemental.id, roll: 15 }, player);
    assert.equal(attack.status, 200, attack.error);
    const hit = call('act', { kind: 'damage', rolls: [2], extraDamageRolls: [2, 4] }, player);
    assert.equal(hit.status, 200, hit.error);
    assert.equal(call().battle.fighters[1].lastDamage.amount, 8);
    assert.match(hit.battle.log.at(-1), /2 kłute \+ 6 promieniste/);

    const fire = call('act', { kind: 'resolve', note: 'Ogień', targetId: elemental.id, effect: 'damage',
      amount: 9, damageType: ' FIRE ', multiplier: 2 });
    assert.equal(fire.battle.fighters[1].lastDamage.amount, 0);
    assert.equal(fire.battle.fighters[1].hp, elemental.hp - 8);
    assert.equal(call('', {}, player).battle.fighters[1].damageImmunities, undefined);
  } finally { db.close(); }
});

test('existing player resistance and manual resistance do not stack, and falling applies catalog vulnerability', () => {
  const { db, call } = fixture({});
  try {
    db.exec("UPDATE characters SET species = 'Aasimar' WHERE id = 1");
    const { battle } = call('start', { fighters: [
      { memberId: 1, initiative: 20 }, { enemyId: 'srd521-skeleton', enemySource: 'srd', initiative: 10 },
    ] });
    const [hero, skeleton] = battle.fighters;
    const damage = call('act', { kind: 'resolve', note: 'Światło', targetId: hero.id, effect: 'damage',
      amount: 9, damageType: 'RADIANT', multiplier: 0.5 });
    assert.equal(damage.battle.fighters[0].lastDamage.amount, 4);
    assert.equal(call('act', { kind: 'fall-start', targetIds: [skeleton.id] }).status, 200);
    const fall = call('act', { kind: 'fall-land', actorId: skeleton.id, feet: 10, rolls: [5], vulnerable: true });
    assert.equal(fall.status, 200, fall.error);
    assert.equal(fall.battle.fighters[1].lastDamage.amount, 10);
  } finally { db.close(); }
});

test('GM can set an individual Half-Dragon resistance in an active fight', () => {
  const { db, call, player } = fixture({});
  try {
    const { battle } = call('start', { fighters: [
      { memberId: 1, initiative: 20 },
      { enemyId: 'srd521-half-dragon', enemySource: 'srd', initiative: 10 },
      { enemyId: 'srd521-half-dragon', enemySource: 'srd', initiative: 5 },
    ] });
    const [, dragon, other] = battle.fighters;
    const choice = { kind: 'monster-damage-origin', actorId: dragon.id, damageType: 'Fire' };
    assert.equal(call('act', choice, player).status, 409);
    assert.equal(call('act', { ...choice, damageType: 'Radiant' }).status, 409);
    assert.equal(call('act', choice).status, 200);
    const fire = { kind: 'resolve', note: 'Ogień', effect: 'damage', damageType: 'ogień', amount: 9 };
    assert.equal(call('act', { ...fire, targetId: dragon.id }).battle.fighters[1].lastDamage.amount, 4);
    assert.equal(call('act', { ...fire, targetId: other.id }).battle.fighters[2].lastDamage.amount, 9);
  } finally { db.close(); }
});

test('ignoring physical resistance still respects catalog immunity and vulnerability', () => {
  const { db, call, player } = barbarianFixture(19);
  try {
    db.exec(`UPDATE character_statistics SET data = json_set(data, '$.levelFeats',
      json('[{"name":"Boon of Irresistible Offense","level":19,"ability":"str"}]')) WHERE character_id = 1`);
    const { battle } = call('start', { fighters: [
      { memberId: 1, initiative: 20 },
      { enemyId: 'srd521-black-pudding', enemySource: 'srd', initiative: 10 },
      { enemyId: 'srd521-skeleton', enemySource: 'srd', initiative: 5 },
    ] });
    const [hero, pudding, skeleton] = battle.fighters;
    assert.equal(hero.epicOffense, true);
    const attack = { kind: 'attack', slot: 'action', roll: 15 };
    assert.equal(call('act', { ...attack, attackId: '1', targetId: pudding.id }, player).status, 200);
    assert.equal(call('act', { kind: 'damage', rolls: [5] }, player).status, 200);
    assert.equal(call().battle.fighters[1].lastDamage.amount, 0);
    assert.equal(call('act', { ...attack, attackId: 'unarmed', targetId: skeleton.id }, player).status, 200);
    assert.equal(call('act', { kind: 'damage', rolls: [] }, player).status, 200);
    assert.equal(call().battle.fighters[2].lastDamage.amount, 8);
  } finally { db.close(); }
});

test('Rage expires at the end of the next turn; a missed attack and bonus action extend it', () => {
  const { db, call, start, player } = barbarianFixture();
  try {
    const b = start().battle;
    call('act', { kind: 'rage' }, player);
    call('next', {}, player); call('next'); call('next');
    assert.equal(call().battle.round, 2);
    let r = call('act', { kind: 'attack', slot: 'action', attackId: '1', targetId: b.fighters[1].id, roll: 1 }, player);
    assert.equal(r.battle.fighters[0].rage.expiresRound, 3);
    call('next', {}, player); call('next'); call('next');
    r = call('act', { kind: 'rage-extend' }, player); assert.equal(r.battle.fighters[0].rage.expiresRound, 4);
    call('next', {}, player); call('next'); call('next');
    assert.equal(call('next', {}, player).battle.fighters[0].rage, null);
  } finally { db.close(); }
});

test('heavy armor blocks Rage and equipping it ends an active Rage', () => {
  const { db, call, start, player } = barbarianFixture();
  try {
    db.exec("INSERT INTO character_items (id,character_id,name,quantity,slot,equipped,armor_id) VALUES (3,1,'Plate',1,'body',1,'plate')");
    start(); assert.equal(call('act', { kind: 'rage' }, player).status, 409);
    db.exec('UPDATE character_items SET equipped = 0 WHERE id = 3');
    assert.equal(call('act', { kind: 'rage' }, player).status, 200);
    db.exec('UPDATE character_items SET equipped = 1 WHERE id = 3');
    assert.equal(call('act', { kind: 'move', feet: 1 }, player).battle.fighters[0].rage, null);
  } finally { db.close(); }
});

test('Primal Knowledge uses Strength and proficiency and Rage forces advantage on Strength saves', () => {
  const { db, call, start, player } = barbarianFixture(3);
  try {
    const stats = JSON.parse(db.prepare('SELECT data FROM character_statistics WHERE character_id = 1').get().data);
    stats.skills.perception = 2;
    db.prepare('UPDATE character_statistics SET data = ? WHERE character_id = 1').run(JSON.stringify(stats));
    start(); call('act', { kind: 'rage' }, player);
    assert.equal(call('act', { kind: 'ability-check', skill: 'perception', primal: true, roll: 4 }, player).status, 409);
    const r = call('act', { kind: 'ability-check', skill: 'perception', primal: true, roll: 4, roll2: 15 }, player);
    assert.equal(r.status, 200); assert.match(r.battle.log.at(-1), /22\./);
    assert.equal(call('act', { kind: 'saving-throw', ability: 'str', roll: 10 }, player).status, 409);
    assert.equal(call('act', { kind: 'saving-throw', ability: 'str', roll: 10, disadvantage: true }, player).status, 200);
    assert.equal(call('act', { kind: 'ability-check', skill: 'arcana', primal: true, roll: 10, roll2: 15 }, player).status, 409);
  } finally { db.close(); }
});

test('Relentless Rage gates progress, restores twice class level and increases DC; instant death bypasses it', () => {
  for (const instant of [false, true]) {
    const { db, call, start, player } = barbarianFixture(11);
    try {
      const id = start().battle.fighters[0].id; call('act', { kind: 'rage' }, player);
      const r = call('act', { kind: 'resolve', note: 'hit', targetId: id, effect: 'damage', amount: instant ? 100 : 34, damageType: 'ogień' });
      if (instant) { assert.equal(r.battle.fighters[0].deathFailures, 3); assert.equal(r.battle.fighters[0].rage, null); continue; }
      assert.equal(r.battle.fighters[0].relentlessRagePending.dc, 10);
      assert.equal(call('next').status, 409);
      const saved = call('act', { kind: 'relentless-rage', actorId: id, roll: 10 }, player);
      assert.equal(saved.status, 200); assert.equal(saved.battle.fighters[0].hp, 22); assert.ok(saved.battle.fighters[0].rage);
      assert.equal(resourceState(db, 1).relentlessRageDC, 15);
      assert.equal(call('act', { kind: 'resolve', note: 'hit', targetId: id, effect: 'damage', amount: 22 }).battle.fighters[0].relentlessRagePending.dc, 15);
      assert.equal(call('act', { kind: 'relentless-rage', actorId: id, roll: 1 }, player).battle.fighters[0].rage, null);
    } finally { db.close(); }
  }
});

test('Persistent Rage recovers on initiative once per long rest, survives incapacitation and ends on unconsciousness', () => {
  const { db, call, start, player } = barbarianFixture(15);
  try {
    const state = resourceState(db, 1); state.rageUses = 0; saveResources(db, 1, state);
    const id = start().battle.fighters[0].id;
    assert.equal(call('act', { kind: 'rage-recover', actorId: id }, player).battle.fighters[0].rageUses, 5);
    assert.equal(call('act', { kind: 'rage-recover', actorId: id }, player).status, 409);
    call('act', { kind: 'rage' }, player);
    assert.ok(call('act', { kind: 'condition', actorId: id, condition: 'incapacitated', enabled: true }).battle.fighters[0].rage);
    assert.equal(call('act', { kind: 'move', feet: 1 }, player).status, 200); // SRD: Incapacitated alone does not prevent movement.
    assert.equal(call('act', { kind: 'condition', actorId: id, condition: 'unconscious', enabled: true }).battle.fighters[0].rage, null);
  } finally { db.close(); }
});

test('short and long rests restore Rage resources and reset Relentless Rage DC', () => {
  const { db, gm } = barbarianFixture(15);
  try {
    const state = resourceState(db, 1); state.rageUses = 1; state.relentlessRageDC = 20; state.persistentRageAvailable = false; saveResources(db, 1, state);
    const rest = type => handleSpellResources(db, gm, '/api/games/1/spell-rest', 'POST', restRequestWithRations(db, type, [1, 2]), status => assert.equal(status, 200));
    rest('short'); assert.equal(resourceState(db, 1).rageUses, 2); assert.equal(resourceState(db, 1).relentlessRageDC, 10); assert.equal(resourceState(db, 1).persistentRageAvailable, false);
    rest('long'); assert.equal(resourceState(db, 1).rageUses, 5); assert.equal(resourceState(db, 1).persistentRageAvailable, true);
  } finally { db.close(); }
});

function druidFixture(level = 2) {
  const f = fixture();
  f.db.prepare('UPDATE characters SET class = ?, level = ? WHERE id = 1').run('Druid', level);
  const stats = JSON.parse(f.db.prepare('SELECT data FROM character_statistics WHERE character_id = 1').get().data);
  stats.traits.druidForms = ['rat', 'riding-horse', 'spider', 'wolf'];
  stats.spells = { choices: { order: 'martial' }, selections: { cantrips: ['druidcraft', 'produce-flame'], prepared: ['cure-wounds', 'faerie-fire', 'thunderwave', 'entangle', 'healing-word'].slice(0, level + 3) } };
  f.db.prepare('UPDATE character_statistics SET data = ? WHERE character_id = 1').run(JSON.stringify(stats));
  return f;
}

test('Druid Wild Shape enforces level, ownership, known forms, bonus actions and blocks casting', () => {
  for (const level of [1, 2]) {
    const { db, call, start, player, other } = druidFixture(level);
    try {
      const initial = start().battle.fighters[0];
      const body = { kind: 'wild-shape', formId: 'wolf', equipment: 'merge', actorId: initial.id };
      assert.equal(call('act', body, other).status, 409);
      assert.equal(call('act', { ...body, formId: 'cat' }, player).status, 409);
      const result = call('act', body, player);
      assert.equal(result.status, level === 2 ? 200 : 409);
      if (level === 1) continue;
      const f = result.battle.fighters[0];
      assert.equal(f.ac, 12); assert.equal(f.hp, initial.hp); assert.equal(f.tempHp, 3); assert.equal(f.wildShapeUses, 1);
      assert.equal(resourceState(db, 1).wildShapeUses, 1);
      assert.equal(call('act', { kind: 'wild-shape-end' }, player).status, 409);
      assert.equal(call('act', { kind: 'cast', spellId: 'druidcraft', level: 0, slot: 'action' }, player).status, 409);
      assert.equal(call('act', { kind: 'condition', actorId: f.id, condition: 'incapacitated', enabled: true }).status, 200);
      assert.equal(call().battle.fighters[0].wildShape, null);
      assert.equal(call().battle.fighters[0].ac, initial.ac);
    } finally { db.close(); }
  }
});

test('Druid form persists across battles, expires, and short rest restores only one use', () => {
  const { db, call, start, player, gm } = druidFixture();
  try {
    start();
    assert.equal(call('act', { kind: 'wild-shape', formId: 'wolf', equipment: 'merge' }, player).status, 200);
    call('end');
    assert.equal(start().battle.fighters[0].wildShape.formId, 'wolf');
    const state = resourceState(db, 1); state.wildShape.expiresAt = 1; state.wildShapeUses = 0; saveResources(db, 1, state);
    call('end');
    assert.equal(start().battle.fighters[0].wildShape ?? null, null);
    call('end');
    handleSpellResources(db, gm, '/api/games/1/spell-rest', 'POST', { rest: 'short' }, status => assert.equal(status, 200));
    assert.equal(resourceState(db, 1).wildShapeUses, 1);
  } finally { db.close(); }
});

test('Wild Companion spends a shared Wild Shape use or spell slot and expires on long rest', () => {
  for (const source of ['wild-shape', 'slot']) {
    const { db, call, start, player, gm } = druidFixture();
    try {
      start();
      const summoned = call('act', { kind: 'wild-companion', source, level: 1, form: 'owl' }, player);
      assert.equal(summoned.status, 200, summoned.error);
      const state = resourceState(db, 1);
      assert.equal(state.wildCompanion.creatureType, 'fey');
      assert.equal(source === 'slot' ? state.spent[0] : state.wildShapeUses, 1);
      assert.equal(call('act', { kind: 'wild-companion', source, level: 1, form: 'rat' }, player).status, 409);
      call('end');
      handleSpellResources(db, gm, '/api/games/1/spell-rest', 'POST', { rest: 'short' }, status => assert.equal(status, 200));
      assert.equal(resourceState(db, 1).wildShapeUses, 2);
      assert.ok(resourceState(db, 1).wildCompanion);
      handleSpellResources(db, gm, '/api/games/1/spell-rest', 'POST', restRequestWithRations(db, 'long', [1, 2]), status => assert.equal(status, 200));
      assert.equal(resourceState(db, 1).wildCompanion, null);
      assert.equal(resourceState(db, 1).spent[0], 0);
    } finally { db.close(); }
  }
});

function fiendFixture(level = 3, subclass = 'Fiend Patron') {
  const f = fixture();
  f.db.prepare('UPDATE characters SET class = ?, subclass = ?, level = ? WHERE id = 1').run('Czarnoksiężnik (Warlock)', subclass, level);
  f.db.prepare('UPDATE game_monster_entries SET hp = 1 WHERE game_id = 1').run();
  const stats = JSON.parse(f.db.prepare('SELECT data FROM character_statistics WHERE character_id = 1').get().data);
  stats.values.cha = 16;
  stats.spells = { choices: {}, selections: { cantrips: ['eldritch-blast', 'prestidigitation'], prepared: ['hex', 'witch-bolt', 'hellish-rebuke', 'invisibility'] } };
  f.db.prepare('UPDATE character_statistics SET data = ? WHERE character_id = 1').run(JSON.stringify(stats));
  return f;
}

test('Fiend blessing automatically grants persistent, non-stacking temporary HP on weapon and spell defeats', () => {
  for (const spell of [false, true]) {
    const { db, call, start, player } = fiendFixture();
    try {
      const b = start().battle, actor = b.fighters[0], target = b.fighters[1];
      assert.equal(actor.spellcasting.warlock.fiend.temporaryHitPoints, 6);
      const hit = spell
        ? call('act', { kind: 'cast', spellId: 'burning-hands', level: 2, source: 'pact', slot: 'action', targetIds: [target.id] }, player)
        : call('act', { kind: 'attack', attackId: actor.attacks.find(a => a.id !== 'unarmed').id, slot: 'action', targetId: target.id, roll: 19 }, player);
      assert.equal(hit.status, 200, hit.error);
      if (spell) {
        const attack = call('act', { kind: 'spell-save', targetId: target.id, roll: 1 });
        assert.equal(attack.status, 200, attack.error);
        assert.equal(call('act', { kind: 'spell-defense', targetId: target.id, multiplier: 1 }).status, 200);
      }
      const result = call('act', { kind: spell ? 'spell-effect' : 'damage', rolls: spell ? [1, 1, 1, 1] : [1] }, player);
      assert.equal(result.status, 200, result.error);
      assert.equal(result.battle.fighters[0].tempHp, 6);
      assert.deepEqual(result.battle.fiendDefeats[0].granted, [actor.id]);
      assert.equal(result.battle.defeatedMonsters.length, 1);
      const stats = JSON.parse(db.prepare('SELECT data FROM character_statistics WHERE character_id = 1').get().data);
      assert.equal(stats.values.tempHp, 6);
      assert.equal(call('act', { kind: 'dark-ones-blessing', eventId: result.battle.fiendDefeats[0].id, actorId: actor.id, enemy: true }).status, 409);
    } finally { db.close(); }
  }
});

test('nearby Fiend blessing needs a real defeat and GM confirmation, works outside own turn and cannot replay', () => {
  const { db, call, start, player } = fiendFixture();
  try {
    const b = start().battle, actor = b.fighters[0], target = b.fighters[1];
    const request = { kind: 'dark-ones-blessing', actorId: actor.id, enemy: true, within10Feet: true };
    assert.equal(call('act', { ...request, eventId: 'invented' }).status, 409);
    assert.equal(call('act', { kind: 'resolve', targetId: target.id, effect: 'damage', amount: 1, note: 'Enemy defeated by another creature' }).status, 200);
    const event = call().battle.fiendDefeats[0];
    assert.deepEqual(event.granted, []);
    assert.equal(call('act', { ...request, eventId: event.id }, player).status, 409);
    assert.equal(call('act', { ...request, eventId: event.id, enemy: false }).status, 409);
    assert.equal(call('act', { ...request, eventId: event.id, within10Feet: false }).status, 409);
    call('next');
    const granted = call('act', { ...request, eventId: event.id });
    assert.equal(granted.status, 200, granted.error);
    assert.equal(granted.battle.fighters[0].tempHp, 6);
    assert.equal(granted.battle.fighters[0].reaction, '');
    assert.equal(call('act', { ...request, eventId: event.id }).status, 409);
  } finally { db.close(); }
});

test('Fiend blessing preserves higher temporary HP and is unavailable below level three or for another patron', () => {
  for (const [level, patron, enabled] of [[3, 'Fiend Patron', true], [2, 'Fiend Patron', false], [3, 'Archfey Patron', false]]) {
    const { db, call, start } = fiendFixture(level, patron);
    try {
      const stats = JSON.parse(db.prepare('SELECT data FROM character_statistics WHERE character_id = 1').get().data);
      stats.values.tempHp = 12;
      db.prepare('UPDATE character_statistics SET data = ? WHERE character_id = 1').run(JSON.stringify(stats));
      const b = start().battle;
      const result = call('act', { kind: 'resolve', targetId: b.fighters[1].id, effect: 'damage', amount: 1, note: 'Enemy defeated' });
      assert.equal(result.status, 200, result.error);
      assert.equal(Boolean(result.battle.fiendDefeats?.length), enabled);
      if (enabled) assert.equal(call('act', { kind: 'dark-ones-blessing', actorId: b.fighters[0].id, eventId: result.battle.fiendDefeats[0].id, enemy: true, within10Feet: true }).status, 200);
      assert.equal(call().battle.fighters[0].tempHp, 12);
    } finally { db.close(); }
  }
});

function fixture(options = { reactionsEnabled: true }) {
  const db = openDatabase(':memory:');
  db.exec(`INSERT INTO users (id, username, name, password, role) VALUES (1,'gm','GM','unused','gm'), (2,'hero','Hero','unused','player'), (3,'other','Other','unused','player'), (4,'gm2','GM2','unused','gm');
    INSERT INTO games (id,gm_id,name) VALUES (1,1,'Game'), (2,4,'Other game');
    INSERT INTO game_sessions (id,game_id,started_at) VALUES (1,1,1);
    INSERT INTO characters (id,user_id,name,class,level) VALUES (1,2,'Hero','Fighter',5),(2,3,'Other','Bard',1);
    INSERT INTO game_members (id,game_id,character_id,status) VALUES (1,1,1,'accepted'), (2,1,2,'accepted');
    INSERT INTO session_participants VALUES (1,1,1),(1,2,1);
    INSERT INTO game_monster_entries VALUES (1,'ogre','Ogre',80,12,30,'', '{"str":2,"dex":0,"con":0,"int":0,"wis":0,"cha":0}');
    INSERT INTO character_items (id,character_id,name,quantity,slot,equipped,weapon_id) VALUES (1,1,'Sword',1,'main-hand',1,'longsword');`);
  const stats = emptyStatistics();
  db.prepare('UPDATE characters SET class = ? WHERE id = 1').run('Wojownik (Fighter)');
  Object.assign(stats.values, { str: 16, dex: 12, con: 14, int: 10, wis: 10, cha: 10, hp: 30, maxHp: 30, tempHp: 3, ac: 15, speed: 30 });
  for (const id of [1, 2]) db.prepare('INSERT INTO character_statistics VALUES (?, ?)').run(id, JSON.stringify(stats));
  const gm = { id: 1, role: 'gm' }, player = { id: 2, role: 'player' }, other = { id: 3, role: 'player' };
  let version = 0;
  const call = (action = '', body = {}, user = gm) => {
    let result;
    assert.equal(handleBattles(db, user, `/api/games/1/battle${action ? '/' + action : ''}`, action ? 'POST' : 'GET', { sessionId: 1, version, ...body }, (status, data) => { result = { status, ...data }; }, options), true);
    if (result.battle) version = result.battle.version;
    return result;
  };
  const start = () => call('start', { fighters: [{ memberId: 1, initiative: 20 }, { enemyId: 'ogre', initiative: 10 }, { memberId: 2, initiative: 5 }] });
  return { db, call, start, gm, player, other };
}

test('the battle default rejects player and monster reactions and still advances normal turns', () => {
  const { db, call, player } = fixture({});
  try {
    const started = call('start', { fighters: [
      { memberId: 1, initiative: 20 },
      { enemyId: 'srd521-goblin-boss', enemySource: 'srd', initiative: 10 },
    ] });
    assert.equal(started.status, 200, started.error);
    const [hero, monster] = started.battle.fighters;
    assert.equal(started.battle.reactionsEnabled, false);
    const reaction = call('act', { kind: 'request', slot: 'reaction', actorId: hero.id, description: 'Ochrona' }, player);
    assert.match(reaction.error, /wyłączone/);
    const feature = call('act', { kind: 'monster-feature', featureId: 'reaction:0', actorId: monster.id, confirmedTrigger: true });
    assert.match(feature.error, /wyłączone/);
    assert.equal(call('act', { kind: 'dodge' }, player).status, 200);
    assert.equal(call('next', {}, player).battle.turn, 1);
    const opportunity = call('act', { kind: 'attack', slot: 'reaction', actorId: hero.id,
      targetId: monster.id, roll: 20, attackId: '1', opportunityAttack: true, confirmedOpportunity: true }, player);
    assert.match(opportunity.error, /wyłączone/);
    assert.equal(call().battle.pending, null);
  } finally { db.close(); }
});

test('catalog Multiattack enforces one bite and one claw, including after a miss', () => {
  const { db, call } = fixture({});
  try {
    const { battle } = call('start', { fighters: [
      { enemyId: 'srd521-brown-bear', enemySource: 'srd', initiative: 20 },
      { memberId: 1, initiative: 10 },
    ] });
    const [bear, target] = battle.fighters;
    const [bite, claw] = bear.attacks;
    assert.equal(call('act', { kind: 'monster-multiattack' }).battle.fighters[0].attacksLeft, 2);
    const attack = { kind: 'attack', slot: 'action', targetId: target.id, roll: 1 };
    assert.equal(call('act', { ...attack, attackId: bite.id }).battle.fighters[0].attacksLeft, 1);
    assert.equal(call('act', { ...attack, attackId: bite.id }).status, 409);
    assert.equal(call('act', { ...attack, attackId: claw.id }).battle.fighters[0].attacksLeft, 0);
    assert.equal(call('act', { ...attack, attackId: claw.id }).status, 409);
  } finally { db.close(); }
});

test('variable Multiattack uses the GM count and resolves manual effects one component at a time', () => {
  const { db, call } = fixture({});
  try {
    const { battle } = call('start', { fighters: [
      { enemyId: 'srd521-hydra', enemySource: 'srd', initiative: 20 }, { memberId: 1, initiative: 10 },
    ] });
    const [hydra, target] = battle.fighters;
    assert.equal(call('act', { kind: 'monster-multiattack' }).status, 409);
    assert.equal(call('act', { kind: 'monster-multiattack', count: 5 }).battle.fighters[0].attacksLeft, 5);
    const component = call('act', { kind: 'monster-multiattack-step', description: 'Ręczne rozliczenie ugryzienia.' });
    assert.equal(component.battle.pending.kind, 'request');
    assert.equal(component.battle.fighters[0].attacksLeft, 4);
    assert.equal(call('act', { kind: 'resolve', note: 'Rozliczone', targetId: target.id, effect: 'none' }).status, 200);
    const hit = call('act', { kind: 'attack', slot: 'action', attackId: hydra.attacks[0].id, targetId: target.id, roll: 1 });
    assert.equal(hit.battle.fighters[0].attacksLeft, 3);
    assert.equal(call('next').status, 200);
    assert.equal(call('next', {}, { id: 2, role: 'player' }).battle.fighters[0].multiattack, undefined);
  } finally { db.close(); }
});

test('a dragon can replace one Rend in Multiattack and still resolve the other two', () => {
  const { db, call } = fixture({});
  try {
    const { battle } = call('start', { fighters: [
      { enemyId: 'srd521-adult-brass-dragon', enemySource: 'srd', initiative: 20 }, { memberId: 1, initiative: 10 },
    ] });
    const [dragon, target] = battle.fighters;
    assert.equal(call('act', { kind: 'monster-multiattack' }).battle.fighters[0].attacksLeft, 3);
    const breath = { kind: 'monster-multiattack-step', description: 'Sleep Breath' };
    assert.equal(call('act', breath).battle.fighters[0].attacksLeft, 2);
    assert.equal(call('act', { kind: 'resolve', note: 'Sleep Breath resolved' }).status, 200);
    assert.equal(call('act', breath).status, 409);
    const rend = { kind: 'attack', slot: 'action', attackId: dragon.attacks[0].id, targetId: target.id, roll: 1 };
    assert.equal(call('act', rend).battle.fighters[0].attacksLeft, 1);
    assert.equal(call('act', rend).battle.fighters[0].attacksLeft, 0);
    assert.equal(call('act', rend).status, 409);
  } finally { db.close(); }
});

test('Devouring Blade adds two attacks with the same bonded weapon and no other weapon', () => {
  const { db, call, start, player } = fixture({});
  try {
    db.exec(`UPDATE characters SET class = 'Warlock', level = 12 WHERE id = 1;
      UPDATE character_statistics SET data = json_set(data, '$.traits.invocations', json('["pact-of-the-blade","thirsting-blade","devouring-blade"]')) WHERE character_id = 1;`);
    const [actor, target] = start().battle.fighters;
    assert.equal(actor.pactAttackLimit, 3);
    assert.equal(call('act', { kind: 'pact-weapon', slot: 'bonus', attackId: '1', confirmedPact: true }, player).status, 200);
    const attack = { kind: 'attack', slot: 'action', attackId: '1', targetId: target.id, roll: 1 };
    assert.equal(call('act', attack, player).battle.fighters[0].attacksLeft, 2);
    assert.equal(call('act', { ...attack, attackId: 'unarmed' }, player).status, 409);
    assert.equal(call('act', attack, player).battle.fighters[0].attacksLeft, 1);
    assert.equal(call('act', attack, player).battle.fighters[0].attacksLeft, 0);
    assert.equal(call('act', attack, player).status, 409);
    assert.equal(resourceState(db, 1).pactWeaponId, '1');
  } finally { db.close(); }
});

test('Monk Flurry spends one Focus Point on three unarmed attacks without using the Attack action', () => {
  const { db, call, start, player } = fixture({});
  try {
    db.exec(`UPDATE characters SET class = 'Monk', level = 10 WHERE id = 1;
      UPDATE character_items SET weapon_id = 'dagger' WHERE id = 1;
      UPDATE character_statistics SET data = json_set(data, '$.values.dex', 18) WHERE character_id = 1;`);
    const [actor, target] = start().battle.fighters;
    const unarmed = actor.attacks.find(a => a.id === 'unarmed');
    assert.deepEqual([unarmed.ability, unarmed.sides, unarmed.damageBonus], ['dex', 8, 4]);
    const bonus = call('act', { kind: 'monk-bonus-attacks', slot: 'bonus', mode: 'flurry' }, player);
    assert.equal(bonus.battle.fighters[0].monkBonusAttacksLeft, 3);
    const attack = { kind: 'attack', slot: 'bonus', attackId: 'unarmed', targetId: target.id, roll: 1 };
    assert.equal(call('act', { ...attack, attackId: '1' }, player).status, 409);
    for (let left = 2; left >= 0; left--) assert.equal(call('act', attack, player).battle.fighters[0].monkBonusAttacksLeft, left);
    assert.equal(call('act', attack, player).status, 409);
    const regular = call('act', { ...attack, slot: 'action' }, player);
    assert.equal(regular.battle.fighters[0].attacksLeft, 1);
    assert.equal(resourceState(db, 1).monkFocusSpent, 1);
  } finally { db.close(); }
});

test('GM can use saved monster attacks and resolve each damage type on a critical hit', () => {
  const { db, call, player } = barbarianFixture();
  try {
    const { battle } = call('start', { fighters: [
      { memberId: 1, initiative: 20 },
      { enemyId: 'srd521-adult-brass-dragon', enemySource: 'srd', initiative: 10 },
    ] });
    const [hero, dragon] = battle.fighters;
    const rend = dragon.attacks.find(attack => attack.name === 'Rend');
    assert.deepEqual([rend.bonus, rend.dice, rend.sides, rend.damageBonus, rend.type, rend.reach], [11, 2, 10, 6, 'cięte', 10]);
    assert.deepEqual(rend.extraDamage, { dice: 1, sides: 8, modifier: 0, type: 'ogień' });
    assert.equal(call('', {}, player).battle.fighters[1].attacks, undefined);
    assert.equal(call('act', { kind: 'rage' }, player).status, 200);
    assert.ok(call('next', {}, player).battle.legendaryWindow);
    assert.equal(call('next').battle.fighters[1].id, dragon.id);

    const attack = { kind: 'attack', slot: 'action', targetId: hero.id, roll: 20 };
    assert.equal(call('act', { ...attack, attackId: 'monster:900' }).status, 409);
    const result = call('act', { ...attack, attackId: rend.id, attackRange: 'ranged', attack: { bonus: 99, type: 'kwas' } });
    assert.equal(result.status, 200, result.error);
    assert.equal(result.battle.pending.attack.type, 'cięte');
    assert.equal(result.battle.pending.attackTotal, 31);
    assert.equal(result.battle.pending.hit.melee, true);
    assert.equal(result.battle.log.some(entry => entry.includes('trafienie')), false);
    assert.equal(call('', {}, player).battle.pending.kind, 'waiting');

    const damage = { kind: 'damage', rolls: [2, 2, 2, 2] };
    assert.equal(call('act', { ...damage, extraDamageRolls: [8] }).status, 409);
    const hit = call('act', { ...damage, extraDamageRolls: [8, 8] });
    assert.equal(hit.status, 200);
    assert.equal(hit.battle.fighters[0].lastDamage.amount, 23); // Rage halves the 14 slashing, fire still deals 16.
    assert.deepEqual(hit.battle.log.filter(entry => entry.includes(' → ')), [
      `${dragon.name} → ${hero.name}: trafienie krytyczne, 23 obrażeń (7 cięte + 16 ogień) · wynik ataku 31.`,
    ]);
    assert.equal(call('', {}, player).battle.log.at(-1), `${dragon.name} → ${hero.name}: trafienie krytyczne, 23 obrażeń (7 cięte + 16 ogień).`);
  } finally { db.close(); }
});

test('a monster attack that can be thrown requires choosing the range mode', () => {
  const { db, call } = fixture();
  try {
    const { battle } = call('start', { fighters: [
      { enemyId: 'srd521-bugbear-warrior', enemySource: 'srd', initiative: 20 },
      { memberId: 1, initiative: 10 },
    ] });
    const [bugbear, target] = battle.fighters;
    const hammer = bugbear.attacks.find(attack => attack.name === 'Light Hammer');
    assert.deepEqual([hammer.reach, hammer.range, hammer.longRange], [10, 20, 60]);
    const attack = { kind: 'attack', slot: 'action', attackId: hammer.id, targetId: target.id, roll: 20 };
    assert.equal(call('act', attack).status, 409);
    const thrown = call('act', { ...attack, attackRange: 'ranged' });
    assert.equal(thrown.status, 200);
    assert.equal(thrown.battle.pending.hit.melee, false);
  } finally { db.close(); }
});

test('initiative rolls add character sheet modifiers before sorting the turn order', () => {
  const { db, call } = fixture();
  try {
    const read = db.prepare('SELECT data FROM character_statistics WHERE character_id = ?');
    const save = db.prepare('UPDATE character_statistics SET data = ? WHERE character_id = ?');
    const hero = JSON.parse(read.get(1).data);
    hero.values.dex = 18;
    hero.levelFeats = [{ name: 'Alert', level: 4 }];
    save.run(JSON.stringify(hero), 1);
    saveResources(db, 1, { ...resourceState(db, 1), exhaustion: 1 });
    const other = JSON.parse(read.get(2).data);
    other.values.dex = 4;
    save.run(JSON.stringify(other), 2);

    const fighters = [{ memberId: 1, initiativeRoll: 10 }, { memberId: 2, initiativeRoll: 16 }, { enemyId: 'ogre', initiative: 14 }];
    assert.equal(call('start', { fighters: [{ ...fighters[0], initiativeRoll: 21 }, ...fighters.slice(1)] }).status, 409);
    const result = call('start', { fighters });
    assert.equal(result.status, 200, result.error);
    assert.deepEqual(result.battle.fighters.map(f => [f.name, f.initiative]), [['Hero', 15], ['Ogre', 14], ['Other', 13]]);
  } finally { db.close(); }
});

test('a fighter can use a bonus action and move between attacks without losing the remaining attack', () => {
  const { db, call, start, player } = fixture();
  try {
    const { battle } = start();
    const [hero, enemy] = battle.fighters;
    assert.equal(call('act', { kind: 'resolve', targetId: hero.id, effect: 'damage', amount: 10, note: 'Test damage' }).status, 200);
    const attack = { kind: 'attack', slot: 'action', attackId: '1', targetId: enemy.id, roll: 1 };
    assert.equal(call('act', attack, player).battle.fighters[0].attacksLeft, 1);
    const wind = call('act', { kind: 'second-wind', slot: 'bonus', roll: 2 }, player);
    assert.equal(wind.status, 200, wind.error);
    assert.equal(wind.battle.fighters[0].attacksLeft, 1);
    assert.equal(call('act', { kind: 'move', feet: 5 }, player).status, 200);
    assert.equal(call('act', attack, player).battle.fighters[0].attacksLeft, 0);
    assert.equal(call('act', attack, player).status, 409);
    assert.equal(call('act', { kind: 'move', feet: 5 }, player).battle.fighters[0].moved, 10);
  } finally { db.close(); }
});

test('battle equipment spends the correct turn resource and refreshes attacks and AC atomically', () => {
  const { db, call, start, player, other } = fixture();
  try {
    db.exec(`INSERT INTO character_items (id,character_id,name,quantity,slot,weapon_id,armor_id) VALUES
      (2,1,'Dagger',1,'backpack','dagger',NULL), (3,1,'Shield',1,'backpack',NULL,'shield'), (4,1,'Plate',1,'backpack',NULL,'plate')`);
    const b = start().battle, [hero, enemy] = b.fighters;
    const shield = { kind: 'equipment', mode: 'interact', itemId: 3, change: 'equip' };
    const dagger = { itemId: 2, change: 'equip', slot: 'off-hand' };
    const equipped = id => db.prepare('SELECT equipped FROM character_items WHERE id = ?').get(id).equipped;
    assert.equal(call('act', shield, player).status, 409);
    assert.equal(call('act', { ...shield, mode: 'utilize', itemId: 4 }, player).status, 409);
    assert.equal(call('act', { kind: 'equipment', mode: 'interact', ...dagger, slot: 'main-hand' }, player).status, 409);
    assert.equal(call('act', { kind: 'equipment', mode: 'interact', ...dagger }, other).status, 409);
    assert.ok(call('equipment-preview', dagger, player).attacks.some(attack => attack.id === '2'));
    assert.equal(equipped(2), 0);
    const first = { kind: 'attack', slot: 'action', attackId: '2', targetId: enemy.id, weaponChange: { ...dagger, timing: 'before' } };
    assert.equal(call('act', { ...first, roll: 21 }, player).status, 409);
    assert.equal(equipped(2), 0);
    assert.equal(call('act', { ...first, roll: 15 }, player).battle.pending.attack.id, '2');
    assert.equal(call('act', { kind: 'damage', rolls: [1] }, player).status, 200);
    const second = { ...first, attackId: '1', roll: 15, weaponChange: { itemId: 1, change: 'unequip', timing: 'after' } };
    assert.equal(call('act', second, player).status, 200);
    assert.equal(equipped(1), 1);
    const damage = call('act', { kind: 'damage', rolls: [1] }, player);
    assert.equal(equipped(1), 0);
    assert.equal(damage.battle.fighters[0].attacks.some(attack => attack.id === '1'), false);
    assert.equal(damage.battle.fighters[0].objectInteractionUsed, false);
    assert.equal(call('act', { kind: 'equipment', mode: 'interact', itemId: 2, change: 'unequip' }, player).status, 200);
    assert.equal(call('act', { kind: 'equipment', mode: 'interact', itemId: 1, change: 'equip' }, player).status, 409);
    assert.equal(call('act', { ...shield, mode: 'utilize' }, player).status, 409);
    for (let i = 0; i < b.fighters.length; i++) assert.equal(call('next').status, 200);
    const ready = call('act', { ...shield, mode: 'utilize' }, player).battle.fighters[0];
    assert.equal(ready.ac, hero.ac + 2);
    assert.equal(ready.action, 'Użycie (Utilize)');
    assert.equal(ready.objectInteractionUsed, false);
    assert.equal(call('act', { ...shield, mode: 'utilize', change: 'unequip' }, player).status, 409);
  } finally { db.close(); }
});

test('Fast Hands can equip a shield using the Thief’s bonus action', () => {
  const { db, call, start, player } = fixture();
  try {
    db.prepare('UPDATE characters SET class = ?, subclass = ?, level = 3 WHERE id = 1').run('Łotrzyk (Rogue)', 'Thief');
    db.exec("INSERT INTO character_items (id,character_id,name,quantity,slot,armor_id) VALUES (2,1,'Shield',1,'backpack','shield')");
    start();
    const equip = { kind: 'equipment', mode: 'fast-hands', itemId: 2, change: 'equip' };
    const actor = call('act', equip, player).battle.fighters[0];
    assert.equal(actor.bonus, 'Fast Hands: Użycie');
    assert.equal(actor.action, '');
    assert.equal(call('act', { ...equip, change: 'unequip' }, player).status, 409);
  } finally { db.close(); }
});

test('shared battle enforces ownership, initiative, versions and action economy', () => {
  const { db, call, start, player, other } = fixture();
  try {
    assert.equal(call().battle, null);
    assert.equal(call('start', { fighters: [] }, player).status, 409);
    const started = start(); assert.equal(started.status, 200);
    assert.equal(started.battle.fighters[0].name, 'Hero');
    assert.deepEqual(started.controlledIds, [started.battle.fighters[1].id]);
    assert.deepEqual(call('', {}, player).controlledIds, [started.battle.fighters[0].id]);
    assert.equal(call('act', { kind: 'dash' }).status, 409);
    assert.equal(call('act', { kind: 'dash' }, other).status, 409);
    assert.equal(call('act', { kind: 'dash', version: 0 }, player).status, 409);
    assert.equal(call('act', { kind: 'dash' }, player).battle.fighters[0].extraMove, 30);
    assert.equal(call('act', { kind: 'dodge' }, player).status, 409);
    assert.equal(call('act', { kind: 'move', feet: 50 }, player).status, 200);
    assert.equal(call('act', { kind: 'move', feet: 11 }, player).status, 409);
    assert.equal(call('next', {}, other).status, 409);
    assert.equal(call('next', {}, player).battle.turn, 1);
    assert.equal(call('act', { kind: 'dodge' }, player).status, 409);
    assert.equal(call('end', {}, player).status, 409);
    const saved = hydrate(exportRows(db));
    try { assert.equal(JSON.parse(saved.prepare('SELECT data FROM session_battles').get().data).turn, 1); }
    finally { saved.close(); }
    call('next');
    const round = call('next'); assert.equal(round.battle.round, 2); assert.equal(round.battle.fighters[0].action, '');
  } finally { db.close(); }
});

test('GM can discover and reopen the same persisted battle after navigating away', () => {
  const { db, call, start, gm } = fixture({});
  let restored;
  const gameView = (connection, path) => {
    let result;
    handleGames(connection, gm, path, 'GET', {}, (status, data) => { assert.equal(status, 200); result = data; });
    return result;
  };
  try {
    assert.equal(gameView(db, '/api/games').games.find(g => g.id === 1).activeBattleSessionId, null);
    start(); call('next');
    const expected = call().battle;
    restored = hydrate(exportRows(db));
    assert.equal(gameView(restored, '/api/games').games.find(g => g.id === 1).activeBattleSessionId, 1);
    assert.equal(gameView(restored, '/api/games/1').activeBattle.sessionId, 1);
    handleBattles(restored, gm, '/api/games/1/battle', 'GET', {}, (status, data) => {
      assert.equal(status, 200); assert.deepEqual(data.battle, expected);
    });
    call('end');
    assert.equal(gameView(db, '/api/games/1').activeBattle, null);
  } finally { restored?.close(); db.close(); }
});

test('GM ending a cleared or unfinished battle persists a shared summary without revealing monster stats', () => {
  const { db, call, start, player } = fixture();
  let restored;
  try {
    const b = start().battle;
    call('act', { kind: 'resolve', note: 'Lethal effect', effect: 'damage', targetId: b.fighters[1].id, amount: 100 });
    const cleared = call().battle;
    assert.equal(cleared.active, true); // Ending remains the GM's decision.
    assert.equal(cleared.fighters.filter(f => !f.characterId).length, 0);
    assert.equal(call('end', {}, player).status, 409);
    const ended = call('end').battle;
    assert.equal(ended.active, false);
    assert.equal(ended.summary.defeatedMonsterCount, 1);
    assert.equal(ended.summary.remainingMonsterCount, 0);
    assert.equal(ended.summary.rounds, cleared.round);
    assert.ok(ended.summary.endedAt > 0);
    assert.deepEqual(call('', {}, player).battle.summary, ended.summary);
    assert.deepEqual(Object.keys(call('', {}, player).battle.defeatedMonsters[0]).sort(), ['damageTaken', 'id', 'name']);
    restored = hydrate(exportRows(db));
    assert.deepEqual(JSON.parse(restored.prepare('SELECT data FROM session_battles').get().data).summary, ended.summary);
    start();
    const manual = call('end').battle;
    assert.equal(manual.summary.remainingMonsterCount, 1);
    assert.equal(manual.summary.defeatedMonsterCount, 0);
    assert.equal(manual.pending, null);
  } finally { restored?.close(); db.close(); }
});

test('attacks use server weapon bonuses, critical dice and do not apply damage twice', () => {
  const { db, call, start, player } = fixture();
  try {
    const started = start(); const target = started.battle.fighters[1].id;
    assert.equal(started.battle.fighters[0].attacks.find(a => a.id === '1').bonus, 6);
    const hit = call('act', { kind: 'attack', slot: 'action', attackId: '1', targetId: target, roll: 20, attack: { bonus: 999 } }, player);
    assert.equal(hit.battle.pending.critical, true);
    assert.equal(call('act', { kind: 'damage', rolls: [8, 7] }).status, 409);
    assert.equal(call('next', {}, player).status, 409);
    assert.equal(call('act', { kind: 'damage', rolls: [9, 8] }, player).status, 409);
    const dealt = call('act', { kind: 'damage', rolls: [8, 7] }, player);
    assert.equal(dealt.battle.fighters[1].damageTaken, 18); // 8+7+3, not twice the modifier.
    assert.equal(call().battle.fighters[1].hp, 62);
    assert.equal(call('act', { kind: 'damage', rolls: [8, 7] }, player).status, 409);
    const miss = call('act', { kind: 'attack', slot: 'action', attackId: '1', targetId: target, roll: 1 }, player);
    assert.equal(miss.battle.pending, null);
    assert.equal(call('act', { kind: 'attack', slot: 'action', attackId: '1', targetId: target, roll: 20 }, player).status, 409);
  } finally { db.close(); }
});

test('Dagger of Gleaming doubles its radiant dice on a critical and applies resistance only to the radiant damage', () => {
  const { db, call, start, player } = fixture();
  try {
    db.prepare("UPDATE characters SET species = 'Aasimar' WHERE id = 2").run();
    db.prepare("UPDATE character_items SET weapon_id = 'dagger', source_id = 'dagger-of-gleaming', name = 'Dagger of Gleaming' WHERE id = 1").run();
    const { battle } = start();
    const targetId = battle.fighters.find(f => f.characterId === 2).id;
    const hit = call('act', { kind: 'attack', slot: 'action', attackId: '1', targetId, roll: 20 }, player);
    assert.equal(hit.battle.pending.critical, true);
    const damage = { kind: 'damage', rolls: [3, 4], extraDamageRolls: [4, 4, 4, 4] };
    assert.equal(call('act', { ...damage, extraDamageRolls: [4, 4] }, player).status, 409);
    const result = call('act', damage, player);
    assert.equal(result.status, 200);
    const target = result.battle.fighters.find(f => f.id === targetId);
    assert.equal(target.lastDamage.amount, 18);
    assert.equal(target.hp, 15);
  } finally { db.close(); }
});

test('Tavern Brawler changes the server unarmed strike to 1d4 plus Strength', () => {
  const { db, start } = fixture();
  try {
    db.prepare('UPDATE characters SET background = ? WHERE id = 1').run('Żeglarz (Sailor)');
    const started = start();
    const unarmed = started.battle.fighters[0].attacks.find(attack => attack.id === 'unarmed');
    assert.deepEqual({ dice: unarmed.dice, sides: unarmed.sides, damageBonus: unarmed.damageBonus }, { dice: 1, sides: 4, damageBonus: 3 });
  } finally { db.close(); }
});

test('Orc Adrenaline Rush uses a bonus action and Relentless Endurance prevents dropping to zero', () => {
  const { db, call, start, player } = fixture();
  try {
    db.prepare('UPDATE characters SET species = ? WHERE id = 1').run('Ork (Orc)');
    const started = start();
    const hero = started.battle.fighters.find(f => f.characterId === 1);
    assert.equal(hero.adrenalineRushUses, 3);
    const rushed = call('act', { kind: 'adrenaline-rush', slot: 'bonus' }, player);
    const rushedHero = rushed.battle.fighters.find(f => f.characterId === 1);
    assert.equal(rushedHero.bonus, 'Adrenaline Rush');
    assert.equal(rushedHero.adrenalineRushUses, 2);
    assert.equal(rushedHero.extraMove, rushedHero.speed);
    assert.equal(rushedHero.tempHp, 3);
    const result = call('act', { kind: 'resolve', note: 'Relentless Endurance', targetId: rushedHero.id, effect: 'damage', amount: 34 });
    const survived = result.battle.fighters.find(f => f.characterId === 1);
    assert.equal(survived.hp, 1);
    assert.equal(survived.relentlessEnduranceAvailable, false);
  } finally { db.close(); }
});

test('Dragonborn breath weapon and draconic flight are server-controlled resources', () => {
  const { db, call, start, player } = fixture();
  try {
    db.prepare('UPDATE characters SET species = ?, level = 5 WHERE id = 1').run('Smokowiec (Dragonborn)');
    const stats = JSON.parse(db.prepare('SELECT data FROM character_statistics WHERE character_id = 1').get().data);
    stats.traits = { dragonbornAncestry: ['fire'] };
    db.prepare('UPDATE character_statistics SET data = ? WHERE character_id = 1').run(JSON.stringify(stats));
    const started = start();
    const hero = started.battle.fighters.find(f => f.characterId === 1);
    assert.equal(hero.breathWeaponUses, 3);
    assert.equal(hero.breathWeaponDamage, 2);
    assert.equal(hero.breathWeaponType, 'ogień');
    assert.equal(hero.draconicFlightAvailable, true);
    const breath = call('act', { kind: 'breath-weapon', slot: 'action' }, player);
    assert.equal(breath.battle.pending.breathWeapon, true);
    assert.equal(breath.battle.fighters.find(f => f.characterId === 1).breathWeaponUses, 2);
  } finally { db.close(); }
});

test('fighter second wind heals from a d10, consumes a use and bonus action', () => {
  const { db, call, start, player } = fixture();
  try {
    const started = start();
    const fighter = started.battle.fighters[0];
    call('act', { kind: 'resolve', note: 'Damage', targetId: fighter.id, effect: 'damage', amount: 10 });
    const healed = call('act', { kind: 'second-wind', slot: 'bonus', roll: 10 }, player);
    const actor = healed.battle.fighters[0];
    assert.equal(actor.hp, 30);
    assert.equal(actor.bonus, 'Drugi oddech');
    assert.equal(actor.secondWindUses, 2);
    assert.equal(call('act', { kind: 'second-wind', slot: 'bonus', roll: 10 }, player).status, 409);
    const resources = JSON.parse(db.prepare('SELECT data FROM character_spell_resources WHERE character_id = 1').get().data);
    assert.equal(resources.secondWindUses, 2);
  } finally { db.close(); }
});

test('Archery adds two to attacks with ranged weapons only', () => {
  const { db, start } = fixture();
  try {
    db.prepare(`INSERT INTO character_items (id, character_id, name, quantity, slot, equipped, weapon_id)
      VALUES (2, 1, 'Shortbow', 1, 'backpack', 1, 'shortbow')`).run();
    db.prepare(`UPDATE character_statistics
      SET data = json_set(data, '$.choices.fightingStyle', 'archery') WHERE character_id = 1`).run();
    const attacks = start().battle.fighters[0].attacks;
    assert.equal(attacks.find(attack => attack.id === '1').bonus, 6);
    assert.equal(attacks.find(attack => attack.id === '2').bonus, 6);
  } finally { db.close(); }
});

test('Dueling adds two damage with a single one-handed melee weapon', () => {
  const { db, start } = fixture();
  try {
    db.prepare(`UPDATE character_statistics
      SET data = json_set(data, '$.choices.fightingStyle', 'dueling') WHERE character_id = 1`).run();
    assert.equal(start().battle.fighters[0].attacks.find(attack => attack.id === '1').damageBonus, 5);
  } finally { db.close(); }
});

test('Dueling does not apply when another weapon is equipped or the weapon uses two hands', () => {
  const { db, start } = fixture();
  try {
    db.prepare(`INSERT INTO character_items (id, character_id, name, quantity, slot, equipped, weapon_id)
      VALUES (2, 1, 'Dagger', 1, 'off-hand', 1, 'dagger')`).run();
    db.prepare(`UPDATE character_statistics
      SET data = json_set(data, '$.choices.fightingStyle', 'dueling') WHERE character_id = 1`).run();
    assert.equal(start().battle.fighters[0].attacks.find(attack => attack.id === '1').damageBonus, 3);
  } finally { db.close(); }

  const twoHanded = fixture();
  try {
    twoHanded.db.prepare(`UPDATE character_items SET weapon_id = 'greatsword' WHERE id = 1`).run();
    twoHanded.db.prepare(`UPDATE character_statistics
      SET data = json_set(data, '$.choices.fightingStyle', 'dueling') WHERE character_id = 1`).run();
    assert.equal(twoHanded.start().battle.fighters[0].attacks.find(attack => attack.id === '1').damageBonus, 3);
  } finally { twoHanded.db.close(); }
});

test('Two-Weapon Fighting adds the ability modifier to the off-hand light weapon', () => {
  const { db, start } = fixture();
  try {
    db.prepare(`INSERT INTO character_items (id, character_id, name, quantity, slot, equipped, weapon_id)
      VALUES (2, 1, 'Dagger', 1, 'off-hand', 1, 'dagger')`).run();
    db.prepare(`UPDATE character_statistics
      SET data = json_set(data, '$.choices.fightingStyle', 'two-weapon-fighting') WHERE character_id = 1`).run();
    const attacks = start().battle.fighters[0].attacks;
    assert.equal(attacks.find(attack => attack.id === '1').damageBonus, 3);
    assert.equal(attacks.find(attack => attack.id === '2').damageBonus, 3);
  } finally { db.close(); }
});

test('Thrown Weapon Fighting adds two damage to thrown weapons', () => {
  const { db, start } = fixture();
  try {
    db.prepare(`UPDATE character_items SET weapon_id = 'dagger' WHERE id = 1`).run();
    db.prepare(`UPDATE character_statistics
      SET data = json_set(data, '$.choices.fightingStyle', 'thrown-weapon-fighting') WHERE character_id = 1`).run();
    assert.equal(start().battle.fighters[0].attacks.find(attack => attack.id === '1').damageBonus, 5);
  } finally { db.close(); }
});

test('Unarmed Fighting changes unarmed strike damage dice based on held equipment', () => {
  const withWeapon = fixture();
  try {
    withWeapon.db.prepare(`UPDATE character_statistics
      SET data = json_set(data, '$.choices.fightingStyle', 'unarmed-fighting') WHERE character_id = 1`).run();
    const attack = withWeapon.start().battle.fighters[0].attacks.find(attack => attack.id === 'unarmed');
    assert.deepEqual({ dice: attack.dice, sides: attack.sides, damageBonus: attack.damageBonus }, { dice: 1, sides: 6, damageBonus: 3 });
  } finally { withWeapon.db.close(); }

  const emptyHands = fixture();
  try {
    emptyHands.db.prepare('UPDATE character_items SET equipped = 0 WHERE character_id = 1').run();
    emptyHands.db.prepare(`UPDATE character_statistics
      SET data = json_set(data, '$.choices.fightingStyle', 'unarmed-fighting') WHERE character_id = 1`).run();
    const attack = emptyHands.start().battle.fighters[0].attacks.find(attack => attack.id === 'unarmed');
    assert.deepEqual({ dice: attack.dice, sides: attack.sides, damageBonus: attack.damageBonus }, { dice: 1, sides: 8, damageBonus: 3 });
  } finally { emptyHands.db.close(); }

  const shield = fixture();
  try {
    shield.db.prepare('UPDATE character_items SET equipped = 0 WHERE character_id = 1').run();
    shield.db.prepare(`INSERT INTO character_items (id, character_id, name, quantity, slot, equipped, armor_id)
      VALUES (2, 1, 'Shield', 1, 'off-hand', 1, 'shield')`).run();
    shield.db.prepare(`UPDATE character_statistics
      SET data = json_set(data, '$.choices.fightingStyle', 'unarmed-fighting') WHERE character_id = 1`).run();
    const attack = shield.start().battle.fighters[0].attacks.find(attack => attack.id === 'unarmed');
    assert.deepEqual({ dice: attack.dice, sides: attack.sides, damageBonus: attack.damageBonus }, { dice: 1, sides: 6, damageBonus: 3 });
  } finally { shield.db.close(); }
});

test('Protection uses a reaction only while holding a shield and gives attacks disadvantage until the protector turns', () => {
  const { db, call, start, player } = fixture();
  try {
    db.prepare(`INSERT INTO character_items (id, character_id, name, quantity, slot, equipped, armor_id)
      VALUES (2, 1, 'Shield', 1, 'off-hand', 1, 'shield')`).run();
    db.prepare(`UPDATE character_statistics
      SET data = json_set(data, '$.choices.fightingStyle', 'protection') WHERE character_id = 1`).run();
    const battle = start().battle, protector = battle.fighters[0], target = battle.fighters[2], enemy = battle.fighters[1];
    assert.equal(protector.protectionAvailable, true);
    const protectedBattle = call('act', { kind: 'protection', actorId: protector.id, targetId: target.id }, player).battle;
    assert.deepEqual(protectedBattle.fighters.find(f => f.id === target.id).protectedBy, [protector.id]);
    assert.equal(protectedBattle.fighters.find(f => f.id === protector.id).reaction, 'Protection');
    call('next', {}, player);
    assert.equal(call().battle.fighters.find(f => f.id === target.id).attackDisadvantage, true);
    const attack = call('act', { kind: 'attack', slot: 'action', attackId: 'attack', targetId: target.id, roll: 20, roll2: 1, attack: { name: 'Claw', bonus: 4, dice: 1, sides: 6, damageBonus: 2 } });
    assert.equal(attack.status, 200);
    assert.equal(attack.battle.pending, null);
    call('next');
    call('next');
    const afterProtectorTurn = call().battle.fighters.find(f => f.id === target.id);
    assert.equal(afterProtectorTurn.attackDisadvantage, false);
  } finally { db.close(); }
});

test('turn steps can skip remaining Extra Attacks and persist skipped actions', () => {
  const { db, call, start, player } = fixture();
  try {
    const targetId = start().battle.fighters[1].id;
    call('act', { kind: 'attack', slot: 'action', attackId: '1', targetId, roll: 1 }, player);
    assert.equal(call().battle.fighters[0].attacksLeft, 1);
    assert.equal(call('act', { kind: 'skip', slot: 'action' }, player).battle.fighters[0].attacksLeft, 0);
    assert.equal(call('act', { kind: 'attack', slot: 'action', attackId: '1', targetId, roll: 20 }, player).status, 409);
    assert.equal(call('act', { kind: 'skip', slot: 'bonus' }, player).status, 200);
    const skipped = call('act', { kind: 'skip', slot: 'reaction' }, player);
    assert.equal(skipped.status, 200);
    assert.equal(skipped.battle.log.some(entry => entry.includes('Pominięto')), false);
    assert.match(skipped.battle.log.at(-1), /pudło\.$/);
    const fighter = JSON.parse(db.prepare('SELECT data FROM session_battles').get().data).fighters[0];
    assert.equal(fighter.action, 'Pominięto');
    assert.equal(fighter.bonus, 'Pominięto');
    assert.equal(fighter.reaction, '');
    assert.equal(fighter.reactionDeferred, true);
    assert.equal(call('next', {}, player).battle.turn, 1);
  } finally { db.close(); }
});

test('player responses hide monster armor class, including legacy combat logs', () => {
  const { db, call, start, player } = fixture();
  try {
    const started = start();
    assert.equal(started.battle.fighters[1].ac, 12);
    const playerView = call('', {}, player);
    assert.equal(playerView.battle.fighters[1].ac, undefined);
    assert.equal(playerView.battle.fighters[0].ac, 11);
    const stored = JSON.parse(db.prepare('SELECT data FROM session_battles').get().data);
    stored.log = [...started.battle.log, 'Hero → Ogre: 15 + 6 vs KP 12: trafienie.', 'Hero: Pominięto.'];
    db.prepare('UPDATE session_battles SET data = ?').run(JSON.stringify(stored));
    assert.deepEqual(call('', {}, player).battle.log.slice(started.battle.log.length), ['Hero → Ogre: 15 + 6: trafienie.']);
    const attack = call('act', { kind: 'attack', slot: 'action', attackId: '1', targetId: stored.fighters[1].id, roll: 15 }, player);
    assert.equal(attack.status, 200);
    assert.equal(attack.battle.pending.kind, 'damage');
    assert.equal(attack.battle.fighters[1].ac, undefined);
    assert.equal(attack.battle.log.some(entry => entry.includes('KP')), false);
    assert.equal(JSON.parse(db.prepare('SELECT data FROM session_battles').get().data).fighters[1].ac, 12);
  } finally { db.close(); }
});

test('players receive only monster identity and cumulative damage, never stat blocks or attack profiles', () => {
  const { db, call, start, player } = fixture();
  try {
    const initial = start().battle;
    const targetId = initial.fighters[1].id;
    const hidden = call('', {}, player).battle.fighters[1];
    assert.deepEqual(Object.keys(hidden).sort(), ['attackDisadvantage', 'damageTaken', 'hidden', 'id', 'name']);
    assert.equal(hidden.damageTaken, 0);
    call('act', { kind: 'resolve', note: 'Hit', targetId, effect: 'damage', amount: 10 });
    call('act', { kind: 'resolve', note: 'Heal', targetId, effect: 'heal', amount: 5 });
    assert.equal(call('', {}, player).battle.fighters[1].damageTaken, 10);
    assert.equal(call().battle.fighters[1].hp, 75);
    call('next');
    call('act', { kind: 'attack', slot: 'action', targetId: initial.fighters[0].id, roll: 20,
      attack: { id: 'club', name: 'Secret attack', bonus: 7, dice: 2, sides: 8, damageBonus: 5 } });
    const view = call('', {}, player).battle;
    assert.equal(view.pending.kind, 'waiting');
    assert.equal(view.pending.attack, undefined);
    assert.equal(view.log.at(-1).includes('20 + 7'), false);
    assert.equal(call().battle.pending.attack.bonus, 7);
  } finally { db.close(); }
});

test('dead monsters leave the battlefield once and do not shift or skip a surviving current turn', () => {
  const { db, call, start, player } = fixture();
  try {
    const b = start().battle, monster = b.fighters[1];
    call('act', { kind: 'attack', slot: 'action', attackId: '1', targetId: monster.id, roll: 20 }, player);
    // Lower only the test monster's remaining HP so the actual rolled attack is lethal.
    const saved = JSON.parse(db.prepare('SELECT data FROM session_battles').get().data);
    saved.fighters[1].hp = 1;
    db.prepare('UPDATE session_battles SET data = ?').run(JSON.stringify(saved));
    const result = call('act', { kind: 'damage', rolls: [1, 1] }, player);
    assert.equal(result.status, 200);
    assert.equal(result.battle.fighters.some(f => f.id === monster.id), false);
    assert.equal(result.battle.fighters[result.battle.turn].id, b.fighters[0].id);
    assert.equal(result.battle.log.filter(e => e.includes('umiera')).length, 1);
    assert.equal(result.battle.pending, null);
    assert.equal(call('next', {}, player).battle.fighters[1].id, b.fighters[2].id);
    assert.equal(call().battle.log.filter(e => e.includes('umiera')).length, 1);
    assert.equal(db.prepare('SELECT hp FROM game_monster_entries WHERE id = ?').get('ogre').hp, 80);
  } finally { db.close(); }
});

test('damage exceeding HP is fully retained with excess accounting and does not leak monster HP', () => {
  const { db, call, start, player } = fixture();
  try {
    const b = start().battle;
    const saved = JSON.parse(db.prepare('SELECT data FROM session_battles').get().data);
    saved.fighters[1].hp = 7; saved.fighters[1].tempHp = 2; saved.fighters[1].damageTaken = 0;
    db.prepare('UPDATE session_battles SET data = ?').run(JSON.stringify(saved));
    const result = call('act', { kind: 'resolve', note: 'Overkill test', targetId: b.fighters[1].id, effect: 'damage', amount: 25 });
    assert.equal(result.status, 200);
    const defeated = result.battle.defeatedMonsters[0];
    assert.equal(defeated.damageTaken, 25);
    assert.equal(defeated.overkillDamage, 16);
    assert.deepEqual(defeated.lastDamage, { amount: 25, hpBefore: 7, tempHpAbsorbed: 2, hpLost: 7, excess: 16 });
    const publicDefeated = call('', {}, player).battle.defeatedMonsters[0];
    assert.deepEqual(Object.keys(publicDefeated).sort(), ['damageTaken', 'id', 'name']);
    assert.equal(publicDefeated.damageTaken, 25);
    const pcDamage = call('act', { kind: 'resolve', note: 'Character overkill', targetId: b.fighters[0].id, effect: 'damage', amount: 100 });
    const pc = pcDamage.battle.fighters[0];
    assert.equal(pc.hp, 0); assert.equal(pc.damageTaken, 100); assert.equal(pc.overkillDamage, 67);
    const persisted = JSON.parse(db.prepare('SELECT data FROM session_battles').get().data);
    assert.equal(persisted.defeatedMonsters[0].overkillDamage, 16);
    assert.equal(persisted.fighters[0].overkillDamage, 67);
  } finally { db.close(); }
});

test('removing the current monster starts the next turn and removing a preceding monster preserves the current actor', () => {
  const { db, call, start } = fixture();
  try {
    const b = start().battle, monster = b.fighters[1];
    call('next');
    const killed = call('act', { kind: 'resolve', note: 'Lethal spell', effect: 'damage', targetId: monster.id, amount: 100 });
    assert.equal(killed.battle.fighters[killed.battle.turn].id, b.fighters[2].id);
    assert.equal(killed.battle.round, 1);
    assert.equal(killed.battle.fighters[killed.battle.turn].action, '');
    assert.equal(call('next').battle.round, 2);
  } finally { db.close(); }
});

test('GM monster attacks persist temporary HP absorption and actual character HP', () => {
  const { db, call, start, player } = fixture();
  try {
    const b = start().battle, targetId = b.fighters[0].id;
    call('next', {}, player);
    const attack = { id: 'club', name: 'Club', bonus: 5, dice: 1, sides: 8, damageBonus: 4 };
    assert.equal(call('act', { kind: 'attack', slot: 'bonus', targetId, roll: 15, attack }).status, 409);
    assert.equal(call('act', { kind: 'attack', slot: 'action', targetId, roll: 15, attack }).status, 200);
    assert.equal(call('act', { kind: 'damage', rolls: [8] }).status, 200);
    const values = JSON.parse(db.prepare('SELECT data FROM character_statistics WHERE character_id = 1').get().data).values;
    assert.equal(values.tempHp, 0); assert.equal(values.hp, 21);
    assert.equal(call().battle.fighters[0].hp, 21);
    const staleStats = JSON.parse(db.prepare('SELECT data FROM character_statistics WHERE character_id = 1').get().data);
    staleStats.values.hp = 30;
    handleStatistics(db, player, '/api/characters/1/statistics', 'GET', {}, (_status, data) => { staleStats.expectedRevision = data.revision; });
    let savedStatus;
    handleStatistics(db, player, '/api/characters/1/statistics', 'POST', staleStats, status => { savedStatus = status; });
    assert.equal(savedStatus, 409);
    assert.equal(JSON.parse(db.prepare('SELECT data FROM character_statistics WHERE character_id = 1').get().data).values.hp, 21);
  } finally { db.close(); }
});

test('GM resolves player spells and reactions, healing is capped and removed members cannot act', () => {
  const { db, call, start, player, other } = fixture();
  try {
    const b = start().battle;
    const requested = call('act', { kind: 'request', slot: 'bonus', description: 'Healing spell', roll: 15 }, player);
    assert.equal(requested.battle.pending.kind, 'request');
    assert.equal(call('act', { kind: 'resolve', note: 'heal' }, player).status, 409);
    const resolved = call('act', { kind: 'resolve', note: 'Heal 8', targetId: b.fighters[0].id, effect: 'heal', amount: 8 });
    assert.equal(resolved.battle.fighters[0].hp, 30); assert.equal(resolved.battle.pending, null);
    assert.equal(call('act', { kind: 'request', slot: 'bonus', description: 'Again' }, player).status, 409);
    const reaction = call('act', { kind: 'request', slot: 'reaction', actorId: b.fighters[2].id, description: 'Reaction' }, other);
    assert.equal(reaction.status, 200);
    call('act', { kind: 'resolve', note: 'Reaction resolved' });
    assert.equal(call('act', { kind: 'request', slot: 'reaction', actorId: b.fighters[2].id, description: 'Again' }, other).status, 409);
    db.prepare('DELETE FROM session_participants WHERE session_id = 1 AND member_id = 1').run();
    assert.equal(call('act', { kind: 'dodge' }, player).status, 404);
  } finally { db.close(); }
});

test('death saves, advantage cancellation and failed effects preserve persisted data', () => {
  const { db, call, start, player } = fixture();
  try {
    const b = start().battle;
    call('act', { kind: 'resolve', note: 'Damage', targetId: b.fighters[0].id, effect: 'damage', amount: 33 });
    assert.equal(call().battle.fighters[0].hp, 0);
    assert.equal(call('act', { kind: 'dodge' }, player).status, 409);
    assert.equal(call('act', { kind: 'death', roll: 20 }, player).battle.fighters[0].hp, 1);
    assert.equal(call('act', { kind: 'dodge' }, player).status, 200);
    const before = db.prepare('SELECT data FROM session_battles').get().data;
    assert.equal(call('act', { kind: 'resolve', note: 'Bad', targetId: 'missing', effect: 'damage', amount: 10 }).status, 409);
    assert.equal(db.prepare('SELECT data FROM session_battles').get().data, before);
    call('next');
    const attack = { id: 'club', name: 'Club', bonus: 5, dice: 1, sides: 8, damageBonus: 4 };
    const hit = call('act', { kind: 'attack', slot: 'action', targetId: b.fighters[0].id, roll: 15, advantage: true, attack });
    assert.equal(hit.status, 200); assert.equal(hit.battle.pending.kind, 'damage');
  } finally { db.close(); }
});


test('Fighter level two grants a separate non-Magic action, once per rest and turn', () => {
  const { db, call, start, player, other } = fixture();
  try {
    db.prepare('UPDATE characters SET level = 2 WHERE id = 1').run();
    start();
    assert.equal(call('act', { kind: 'action-surge' }, other).status, 409);
    assert.equal(call('act', { kind: 'action-surge' }, player).status, 200);
    assert.equal(call('act', { kind: 'cast', useActionSurge: true, slot: 'action' }, player).status, 409);
    assert.equal(call('act', { kind: 'dash', useActionSurge: true }, player).status, 200);
    const normal = call('act', { kind: 'dodge' }, player);
    assert.equal(normal.status, 200);
    assert.equal(normal.battle.fighters[0].action, 'Unik');
    assert.equal(call('act', { kind: 'help', useActionSurge: true }, player).status, 409);
    assert.equal(call('act', { kind: 'action-surge' }, player).status, 409);
    call('end');
    assert.equal(start().battle.fighters[0].actionSurgeUses, 0);
    call('end');
    let response;
    handleSpellResources(db, { id: 1, role: 'gm' }, '/api/games/1/spell-rest', 'POST', { rest: 'short' }, (status, data) => { response = { status, ...data }; });
    assert.equal(response.status, 200);
    assert.equal(start().battle.fighters[0].actionSurgeUses, 1);
  } finally { db.close(); }
});

test('Fighter level one cannot use level two features', () => {
  const { db, call, start, player } = fixture();
  try {
    db.prepare('UPDATE characters SET level = 1 WHERE id = 1').run();
    start();
    assert.equal(call('act', { kind: 'action-surge' }, player).status, 409);
    call('act', { kind: 'ability-check', ability: 'str', roll: 1, dc: 10 }, player);
    assert.equal(call('act', { kind: 'tactical-mind', roll: 10 }, player).status, 409);
  } finally { db.close(); }
});

test('Tactical Mind uses the server check total, preserves a failed use, and cannot repeat', () => {
  const { db, call, start, player } = fixture();
  try {
    db.prepare('UPDATE characters SET level = 2 WHERE id = 1').run();
    start();
    assert.equal(call('act', { kind: 'tactical-mind', roll: 10 }, player).status, 409);
    call('act', { kind: 'ability-check', ability: 'str', roll: 1, dc: 10 }, player);
    const failed = call('act', { kind: 'tactical-mind', roll: 1 }, player);
    assert.equal(failed.status, 200);
    assert.equal(failed.battle.fighters[0].secondWindUses, 2);
    assert.equal(call('act', { kind: 'tactical-mind', roll: 10 }, player).status, 409);
    call('act', { kind: 'ability-check', ability: 'str', roll: 1, dc: 10 }, player);
    const success = call('act', { kind: 'tactical-mind', roll: 6 }, player);
    assert.equal(success.battle.fighters[0].lastAbilityCheck.total, 10);
    assert.equal(success.battle.fighters[0].secondWindUses, 1);
    assert.equal(success.battle.fighters[0].bonus, '');
    assert.equal(resourceState(db, 1).secondWindUses, 1);
    call('act', { kind: 'saving-throw', ability: 'str', roll: 1 }, player);
    assert.equal(call('act', { kind: 'tactical-mind', roll: 10 }, player).status, 409);
  } finally { db.close(); }
});

test('Second Wind caps legacy level seventeen resources at four', () => {
  const { db, start } = fixture();
  try {
    db.prepare('UPDATE characters SET level = 17 WHERE id = 1').run();
    saveResources(db, 1, { ...resourceState(db, 1), secondWindUses: 5 });
    const f = start().battle.fighters[0];
    assert.equal(f.secondWindMax, 4);
    assert.equal(f.secondWindUses, 4);
  } finally { db.close(); }
});

test('Nick requires the chosen mastery and cannot grant an unrestricted extra attack', () => {
  for (const selected of [false, true]) {
    const { db, call, start, player } = fixture();
    try {
      db.prepare('UPDATE characters SET level = 1 WHERE id = 1').run();
      db.exec("UPDATE character_items SET weapon_id = 'shortsword' WHERE id = 1; INSERT INTO character_items (id,character_id,name,quantity,slot,equipped,weapon_id) VALUES (3,1,'Dagger',1,'off-hand',1,'dagger')");
      if (selected) db.prepare("UPDATE character_statistics SET data = json_set(data, '$.choices.weaponMastery', json(?)) WHERE character_id = 1").run(JSON.stringify(['dagger']));
      const b = start().battle, targetId = b.fighters[1].id;
      call('act', { kind: 'attack', slot: 'action', attackId: '1', targetId, roll: 1 }, player);
      assert.equal(call('act', { kind: 'attack', slot: 'action', attackId: 'unarmed', targetId, roll: 1 }, player).status, 409);
      assert.equal(call('act', { kind: 'attack', slot: 'action', attackId: '3', targetId, roll: 1 }, player).status, selected ? 200 : 409);
      if (selected) assert.equal(call('act', { kind: 'attack', slot: 'bonus', attackId: '3', targetId, roll: 1 }, player).status, 409);
    } finally { db.close(); }
  }
});

test('a Nick weapon can be used second from either hand without adding the ability modifier', () => {
  const { db, call, start, player } = fixture();
  try {
    db.exec("UPDATE characters SET level = 1 WHERE id = 1; UPDATE character_items SET weapon_id = 'dagger' WHERE id = 1; INSERT INTO character_items (id,character_id,name,quantity,slot,equipped,weapon_id) VALUES (3,1,'Shortsword',1,'off-hand',1,'shortsword')");
    db.prepare("UPDATE character_statistics SET data = json_set(data, '$.choices.weaponMastery', json(?)) WHERE character_id = 1").run(JSON.stringify(['dagger']));
    const targetId = start().battle.fighters[1].id;
    const attack = { kind: 'attack', slot: 'action', targetId, roll: 20 };
    assert.equal(call('act', { ...attack, attackId: '3' }, player).battle.pending.attack.damageBonus, 3);
    assert.equal(call('act', { kind: 'damage', rolls: [1, 1] }, player).status, 200);
    const nick = call('act', { ...attack, attackId: '1', useNick: true }, player);
    assert.equal(nick.battle.pending.attack.damageBonus, 0);
    assert.equal(nick.battle.fighters[0].attacksLeft, 0);
    assert.equal(nick.battle.fighters[0].bonus, '');
    assert.equal(call('act', { kind: 'damage', rolls: [1, 1] }, player).status, 200);
    assert.equal(call('act', { ...attack, slot: 'bonus', attackId: '1' }, player).status, 409);
  } finally { db.close(); }
});

test('Sneak Attack checks weapon and positioning, doubles dice on a critical and refreshes on another creature’s turn', () => {
  const { db, call, start, player } = fixture();
  try {
    db.prepare('UPDATE characters SET class = ?, level = 3 WHERE id = 1').run('Łotrzyk (Rogue)');
    db.exec("UPDATE character_items SET weapon_id = 'shortsword' WHERE id = 1; INSERT INTO character_items (id,character_id,name,quantity,slot,equipped,weapon_id) VALUES (3,1,'Dagger',1,'off-hand',1,'dagger')");
    const [rogue, enemy, ally] = start().battle.fighters;
    const hit = { kind: 'attack', slot: 'action', attackId: '1', targetId: enemy.id, roll: 20 };
    const pending = call('act', hit, player).battle.pending;
    assert.deepEqual(pending.sneakAttack, { dice: 2, withAdvantage: false, allyIds: [ally.id] });
    const damage = { kind: 'damage', rolls: [1, 1], sneakAttackAllyId: ally.id, sneakAttackRolls: [2, 2, 2, 2] };
    assert.equal(call('act', { ...damage, sneakAttackAllyId: enemy.id }, player).status, 409);
    assert.equal(call('act', { ...damage, sneakAttackRolls: [2, 2] }, player).status, 409);
    assert.equal(call('act', damage, player).battle.fighters[1].damageTaken, 13);
    assert.equal(call('act', { ...hit, slot: 'bonus', attackId: '3' }, player).battle.pending.sneakAttack, undefined);
    assert.equal(call('act', damage, player).status, 409);
    assert.equal(call('act', { kind: 'damage', rolls: [1, 1] }, player).status, 200);
    assert.equal(call('next', {}, player).status, 200);
    const reaction = { ...hit, slot: 'reaction', actorId: rogue.id, opportunityAttack: true, confirmedOpportunity: true, advantage: true, roll: 12, roll2: 16 };
    assert.equal(call('act', { ...reaction, confirmedOpportunity: false }, player).status, 409);
    assert.deepEqual(call('act', reaction, player).battle.pending.sneakAttack, { dice: 2, withAdvantage: true, allyIds: [] });
    assert.equal(call('act', { kind: 'damage', rolls: [1], sneakAttackRolls: [1, 1] }, player).status, 200);
    assert.equal(call('act', reaction, player).status, 409);
  } finally { db.close(); }
});

test('Fighter choice edits require a level gain or one unused long rest', () => {
  const { db, player } = fixture();
  try {
    db.prepare('UPDATE characters SET level = 1 WHERE id = 1').run();
    const edit = (body) => {
      let result;
      handleStatistics(db, player, '/api/characters/1/choices', 'POST', body,
        (status, data) => { result = { status, ...data }; });
      return result;
    };
    const first = { fightingStyle: 'defense', weaponMastery: ['dagger', 'longsword', 'shortsword'] };
    assert.equal(edit(first).status, 200);
    assert.equal(edit({ ...first, fightingStyle: 'archery' }).status, 400);
    const replaced = { ...first, weaponMastery: ['dagger', 'longsword', 'shortbow'] };
    assert.equal(edit(replaced).status, 400);
    saveResources(db, 1, { ...resourceState(db, 1), lastLongRest: 100 });
    assert.equal(edit(replaced).status, 200);
    assert.equal(edit(first).status, 400);
    saveResources(db, 1, { ...resourceState(db, 1), lastLongRest: 200 });
    assert.equal(edit({ ...first, weaponMastery: ['spear', 'longbow', 'shortbow'] }).status, 400);
    assert.equal(edit(first).status, 200);
    db.prepare('UPDATE characters SET level = 2 WHERE id = 1').run();
    assert.equal(edit({ ...first, fightingStyle: 'archery' }).status, 200);
    assert.equal(edit(first).status, 400);
    // Forged progression fields never replace server history.
    assert.equal(edit({ ...first, fighterChoices: { styleLevel: 0 } }).status, 400);
  } finally { db.close(); }
});

test('Two-Weapon Fighting retains its modifier when executing the bonus attack', () => {
  const { db, call, start, player } = fixture();
  try {
    db.exec("UPDATE character_items SET weapon_id = 'shortsword' WHERE id = 1; INSERT INTO character_items (id,character_id,name,quantity,slot,equipped,weapon_id) VALUES (3,1,'Dagger',1,'off-hand',1,'dagger')");
    db.prepare("UPDATE character_statistics SET data = json_set(data, '$.choices.fightingStyle', 'two-weapon-fighting') WHERE character_id = 1").run();
    const targetId = start().battle.fighters[1].id;
    call('act', { kind: 'attack', slot: 'action', attackId: '1', targetId, roll: 1 }, player);
    const hit = call('act', { kind: 'attack', slot: 'bonus', attackId: '3', targetId, roll: 20 }, player);
    assert.equal(hit.status, 200);
    assert.equal(hit.battle.pending.attack.damageBonus, 3);
  } finally { db.close(); }
});


test('Psi Warrior level three: weapon strike spends its own die and rejects invalid dice atomically', () => {
  const { db, call, start, player } = fixture();
  try {
    db.prepare("UPDATE characters SET subclass = 'Psi Warrior', level = 3 WHERE id = 1").run();
    const b = start().battle, targetId = b.fighters[1].id;
    assert.equal(b.fighters[0].psiUses, 4);
    assert.equal(b.fighters[0].psiSides, 6);
    call('act', { kind: 'attack', slot: 'action', attackId: '1', targetId, roll: 20 }, player);
    assert.equal(call('act', { kind: 'damage', rolls: [2, 2], psiRoll: 7, psiConfirmed: true }, player).status, 409);
    assert.equal(call().battle.fighters[0].psiUses, 4);
    const hit = call('act', { kind: 'damage', rolls: [2, 2], psiRoll: 6, psiConfirmed: true }, player);
    assert.equal(hit.status, 200);
    assert.equal(hit.battle.fighters[0].psiUses, 3);
    assert.equal(hit.battle.fighters[0].psiStrikeUsed, true);
    assert.equal(resourceState(db, 1).psiUses, 3);
  } finally { db.close(); }
});

test('Protective Field reduces incoming damage before temporary HP and consumes reaction', () => {
  const { db, call, start, player, other } = fixture();
  try {
    db.prepare("UPDATE characters SET subclass = 'Psi Warrior', level = 3 WHERE id = 1").run();
    const id = start().battle.fighters[0].id;
    call('next');
    const attack = { id: 'club', name: 'Club', bonus: 5, dice: 1, sides: 8, damageBonus: 4 };
    call('act', { kind: 'attack', slot: 'action', targetId: id, roll: 15, attack });
    const field = { kind: 'protective-field', actorId: id, targetId: id, roll: 6, psiConfirmed: true };
    assert.equal(call('act', field, other).status, 409);
    assert.equal(call('act', { ...field, roll: undefined }, player).status, 409);
    assert.equal(call('act', field, player).status, 200);
    assert.equal(call('act', field, player).status, 409);
    const result = call('act', { kind: 'damage', rolls: [8] });
    assert.equal(result.status, 200);
    assert.equal(result.battle.fighters.find(f => f.id === id).hp, 27);
    assert.equal(resourceState(db, 1).psiUses, 3);
  } finally { db.close(); }
});

test('Telekinetic Movement is a Magic action with separate rest recovery and die restoration', () => {
  const { db, call, start, player } = fixture();
  try {
    db.prepare("UPDATE characters SET subclass = 'Psi Warrior', level = 3 WHERE id = 1").run();
    start();
    const move = { kind: 'telekinetic-movement', description: 'Move a willing ally to an empty space within 30 feet', psiConfirmed: true };
    assert.equal(call('act', { ...move, useActionSurge: true }, player).status, 409);
    assert.equal(call('act', move, player).status, 200);
    assert.equal(resourceState(db, 1).telekineticMovementAvailable, false);
    call('act', { kind: 'resolve', note: 'Moved' });
    assert.equal(call('act', { kind: 'restore-telekinetic-movement' }, player).status, 200);
    assert.equal(resourceState(db, 1).psiUses, 3);
    assert.equal(call('act', move, player).status, 409);
    call('end');
    let response;
    handleSpellResources(db, { id: 1, role: 'gm' }, '/api/games/1/spell-rest', 'POST', { rest: 'short' }, (status, data) => { response = { status, ...data }; });
    assert.equal(response.status, 200);
    assert.equal(resourceState(db, 1).psiUses, 4);
    assert.equal(start().battle.fighters[0].telekineticMovementAvailable, true);
  } finally { db.close(); }
});

test('Psi Warrior powers are unavailable below level three or for another subclass', () => {
  for (const [level, subclass] of [[2, 'Psi Warrior'], [3, 'Champion']]) {
    const { db, call, start, player } = fixture();
    try {
      db.prepare('UPDATE characters SET subclass = ?, level = ? WHERE id = 1').run(subclass, level);
      assert.equal(start().battle.fighters[0].psiMax, 0);
      assert.equal(call('act', { kind: 'telekinetic-movement', description: 'Object', psiConfirmed: true }, player).status, 409);
    } finally { db.close(); }
  }
});


test('Protective Field reduces spell damage before resistance', () => {
  const { db, call, start, player } = fixture();
  try {
    db.prepare("UPDATE characters SET subclass = 'Psi Warrior', level = 3 WHERE id = 1").run();
    const b = start().battle, id = b.fighters[0].id;
    b.pending = { kind: 'spell', actorId: b.fighters[1].id, spellName: 'Test force spell', stage: 'effect',
      spec: { mode: 'save', dice: 2, sides: 6, bonus: 0, type: 'moc' },
      targets: [{ id, saved: false, defenseReady: true, multiplier: 0.5 }] };
    db.prepare('UPDATE session_battles SET data = ? WHERE session_id = 1').run(JSON.stringify(b));
    assert.equal(call('act', { kind: 'protective-field', actorId: id, targetId: id, roll: 6, psiConfirmed: true }, player).status, 200);
    const effect = call('act', { kind: 'spell-effect', rolls: [6, 6] });
    assert.equal(effect.status, 200);
    assert.equal(effect.battle.fighters[0].hp, 30);
    assert.equal(effect.battle.fighters[0].tempHp, 0);
    assert.equal(effect.battle.fighters[0].damageTaken, 3);
  } finally { db.close(); }
});

test('Moon Druid casts only circle spells in Wild Shape and retains resources across battles', () => {
  for (const spellId of ['cure-wounds', 'moonbeam', 'starry-wisp', 'druidcraft', 'healing-word']) {
    const { db, call, start, player } = druidFixture(3);
    try {
      db.prepare("UPDATE characters SET subclass = 'Circle of the Moon' WHERE id = 1").run();
      const stats = JSON.parse(db.prepare('SELECT data FROM character_statistics WHERE character_id = 1').get().data);
      stats.spells.selections.prepared = ['faerie-fire', 'thunderwave', 'entangle', 'healing-word', 'lesser-restoration', 'spike-growth'];
      db.prepare('UPDATE character_statistics SET data = ? WHERE character_id = 1').run(JSON.stringify(stats));
      const initial = start().battle.fighters[0];
      const result = call('act', { kind: 'wild-shape', formId: 'wolf', equipment: 'merge' }, player);
      assert.equal(result.status, 200, result.error);
      assert.equal(result.battle.fighters[0].tempHp, 9);
      assert.ok(result.battle.fighters[0].ac >= 12);
      call('end');
      const restored = start().battle.fighters[0];
      assert.equal(restored.wildShape.formId, 'wolf');
      assert.equal(restored.wildShapeUses, 1);
      const before = resourceState(db, 1).spent.slice();
      const allowed = ['cure-wounds', 'moonbeam', 'starry-wisp'].includes(spellId);
      const cast = call('act', { kind: 'cast', spellId, slot: spellId === 'healing-word' ? 'bonus' : 'action', level: spellId === 'starry-wisp' || spellId === 'druidcraft' ? 0 : spellId === 'moonbeam' ? 2 : 1, source: spellId === 'starry-wisp' || spellId === 'druidcraft' ? 'cantrip' : 'slot', targetIds: [restored.id] }, player);
      assert.equal(cast.status, allowed ? 200 : 409, cast.error);
      if (!allowed) assert.deepEqual(resourceState(db, 1).spent, before);
    } finally { db.close(); }
  }
});


test('Berserker Frenzy requires Rage and Reckless, validates dice and doubles on a critical', () => {
  const { db, call, start, player } = barbarianFixture(3);
  try {
    db.prepare('UPDATE characters SET subclass = ? WHERE id = 1').run('Path of the Berserker');
    const targetId = start().battle.fighters[1].id;
    assert.equal(call('act', { kind: 'rage' }, player).status, 200);
    const hit = call('act', { kind: 'attack', slot: 'action', attackId: '1', targetId, reckless: true, roll: 20, roll2: 10 }, player);
    assert.equal(hit.status, 200); assert.equal(hit.battle.pending.frenzyDice, 2);
    assert.equal(call('act', { kind: 'damage', rolls: [1, 1] }, player).status, 409);
    const dealt = call('act', { kind: 'damage', rolls: [1, 1], frenzyRolls: [6, 6, 6, 6] }, player);
    assert.equal(dealt.status, 200); assert.equal(dealt.battle.fighters[0].frenzyUsed, true);
    assert.equal(JSON.parse(db.prepare('SELECT data FROM session_battles WHERE session_id = 1').get().data).fighters[1].hp, 49);
  } finally { db.close(); }
});

test('Wild Heart chooses animal for each Rage, Eagle grants movement and conditions end effects', () => {
  const { db, call, start, player } = barbarianFixture(3);
  try {
    db.prepare('UPDATE characters SET subclass = ? WHERE id = 1').run('Path of the Wild Heart');
    const id = start().battle.fighters[0].id;
    assert.equal(call('act', { kind: 'rage' }, player).status, 409);
    assert.equal(call('act', { kind: 'rage', animal: 'invalid' }, player).status, 409);
    const eagle = call('act', { kind: 'rage', animal: 'eagle' }, player);
    assert.equal(eagle.status, 200); assert.equal(eagle.battle.fighters[0].extraMove, 30);
    assert.equal(eagle.battle.fighters[0].disengaged, true);
    assert.equal(call('act', { kind: 'eagle-flight' }, player).status, 409);
    call('next', {}, player); call('next'); call('next');
    assert.equal(call('act', { kind: 'eagle-flight' }, player).status, 200);
    const ended = call('act', { kind: 'condition', actorId: id, condition: 'incapacitated', enabled: true });
    assert.equal(ended.status, 200); assert.equal(ended.battle.fighters[0].rage, null);
  } finally { db.close(); }
});

test('Wolf range is GM-controlled and grants allies advantage, including ranged attacks', () => {
  const { db, call, start, player, other } = barbarianFixture(3);
  try {
    db.prepare('UPDATE characters SET subclass = ? WHERE id = 1').run('Path of the Wild Heart');
    const fighters = start().battle.fighters, actorId = fighters[0].id, targetId = fighters[1].id;
    call('act', { kind: 'rage', animal: 'wolf' }, player);
    assert.equal(call('act', { kind: 'wolf-aura', actorId, targetIds: [targetId] }, player).status, 409);
    assert.equal(call('act', { kind: 'wolf-aura', actorId, targetIds: [targetId] }).status, 200);
    call('next', {}, player); call('next');
    const hit = call('act', { kind: 'attack', slot: 'action', attackId: 'unarmed', targetId, roll: 15 }, other);
    assert.equal(hit.status, 409);
    assert.equal(call('act', { kind: 'attack', slot: 'action', attackId: 'unarmed', targetId, roll: 1, roll2: 20 }, other).status, 200);
  } finally { db.close(); }
});


test('Bear resistance covers precisely nine damage types and stops with Rage', () => {
  const bear = { rage: { animal: 'bear' } };
  for (const type of ['bludgeoning', 'piercing', 'slashing', 'acid', 'cold', 'fire', 'lightning', 'poison', 'thunder']) assert.equal(barbarianResistance(bear, type), true, type);
  for (const type of ['force', 'necrotic', 'psychic', 'radiant', 'unknown']) assert.equal(barbarianResistance(bear, type), false, type);
  assert.equal(barbarianResistance({ rage: null }, 'fire'), false);
  assert.equal(barbarianResistance({ rage: { animal: 'wolf' } }, 'fire'), false);
});

test('Frenzy gates subclass, level, ability, own turn, Rage and once per turn', () => {
  const c = { class: 'Barbarian', level: 3, subclass: 'Path of the Berserker' };
  const f = { id: 'hero', rageProfile: rageProfile(c), rage: {}, recklessActive: true };
  const b = { fighters: [f, { id: 'enemy' }], turn: 0 };
  assert.equal(frenzyDice(b, f, 'str'), 2);
  for (const changes of [{ rage: null }, { recklessActive: false }, { frenzyUsed: true }, { rageProfile: rageProfile({ ...c, level: 2 }) }, { rageProfile: rageProfile({ ...c, subclass: 'Path of the Wild Heart' }) }]) assert.equal(frenzyDice(b, { ...f, ...changes }, 'str'), 0);
  assert.equal(frenzyDice(b, f, 'dex'), 0);
  b.turn = 1; assert.equal(frenzyDice(b, f, 'str'), 0);
});

test('Animal Speaker exposes Wisdom rituals, rejects combat casting and uses no slots', () => {
  const { db, call, start, player } = barbarianFixture(3);
  try {
    db.prepare('UPDATE characters SET subclass = ? WHERE id = 1').run('Path of the Wild Heart');
    const spells = publicCaster(db, 1).spells;
    for (const id of ['beast-sense', 'speak-with-animals']) assert.equal(spells.find(s => s.id === id).ritualOnly, true);
    const ritual = (user = player) => {
      let result;
      handleSpellResources(db, user, '/api/characters/1/spell-resources', 'POST', { kind: 'ritual', spellId: 'beast-sense' }, (status, data) => { result = { status, ...data }; });
      return result;
    };
    assert.equal(ritual({ id: 3, role: 'player' }).status, 404);
    assert.equal(ritual().ritual.ability, 'wis');
    assert.equal(resourceState(db, 1).concentration, 'Beast Sense');
    assert.deepEqual(publicCaster(db, 1).slots, []);
    start();
    assert.equal(ritual().status, 409);
    assert.equal(call('act', { kind: 'cast', slot: 'action', spellId: 'speak-with-animals', level: 1, source: 'slot' }, player).status, 409);
  } finally { db.close(); }
});

test('Fighter 17 has two Action Surges, with one activation per turn', () => {
  const { db, call, start, player } = fixture();
  try {
    db.exec('UPDATE characters SET level = 17 WHERE id = 1');
    const [fighter, target] = start().battle.fighters;
    assert.equal(fighter.actionSurgeUses, 2);
    assert.equal(call('act', { kind: 'action-surge' }, player).battle.fighters[0].actionSurgeUses, 1);
    assert.equal(call('act', { kind: 'action-surge' }, player).status, 409);
    const attack = { kind: 'attack', slot: 'action', attackId: 'unarmed', targetId: target.id, roll: 1, roll2: 1 };
    assert.equal(call('act', attack, player).battle.fighters[0].attacksLeft, 2);
    for (let left = 2; left >= 0; left--) {
      const result = call('act', { ...attack, useActionSurge: true }, player);
      assert.equal(result.battle.fighters[0].surgeAttacksLeft, left);
      assert.equal(result.battle.fighters[0].attacksLeft, 2);
    }
    assert.equal(call('act', { ...attack, useActionSurge: true }, player).status, 409);
    for (let i = 0; i < 3; i++) assert.equal(call('next').status, 200);
    assert.equal(call('act', { kind: 'action-surge' }, player).battle.fighters[0].actionSurgeUses, 0);
  } finally { db.close(); }
});

test('Tactical Shift moves with Second Wind at full HP and does not consume normal movement', () => {
  const { db, call, start, player } = fixture();
  try {
    start();
    const wind = { kind: 'second-wind', slot: 'bonus', roll: 5, confirmedMovement: true };
    assert.equal(call('act', { ...wind, shiftFeet: 16 }, player).status, 409);
    const result = call('act', { ...wind, shiftFeet: 15 }, player);
    assert.equal(result.status, 200, result.error);
    const fighter = result.battle.fighters[0];
    assert.deepEqual(fighter.lastFreeMovement, { feet: 15, opportunityAttacks: false, source: 'Tactical Shift' });
    assert.equal(fighter.moved, 0);
    assert.equal(fighter.secondWindUses, 2);
  } finally { db.close(); }
});

test('Indomitable rerolls only a failed save, adds Fighter level and recovers only on a long rest', () => {
  const { db, call, start, gm, player } = fixture();
  try {
    db.exec('UPDATE characters SET level = 9 WHERE id = 1');
    const [fighter] = start().battle.fighters;
    const save = { kind: 'saving-throw', actorId: fighter.id, ability: 'wis', dc: 15, indomitableRoll: 6 };
    assert.equal(call('act', { ...save, roll: 20 }, player).status, 409);
    const result = call('act', { ...save, roll: 1 }, player);
    assert.equal(result.status, 200, result.error);
    assert.equal(result.battle.fighters[0].lastSavingThrow.total, 15);
    assert.equal(call('act', { ...save, roll: 1 }, player).status, 409);
    assert.equal(call('end').status, 200);
    const rest = kind => handleSpellResources(db, gm, '/api/games/1/spell-rest', 'POST', restRequestWithRations(db, kind, [1, 2]), status => assert.equal(status, 200));
    rest('short');
    assert.equal(resourceState(db, 1).fighterIndomitableSpent, 1);
    rest('long');
    assert.equal(resourceState(db, 1).fighterIndomitableSpent, 0);
  } finally { db.close(); }
});

test('Tactical Master replaces a mastered weapon property and Studied Attacks applies on the next roll only', () => {
  const { db, call, start, player } = fixture();
  try {
    db.exec(`UPDATE characters SET level = 13 WHERE id = 1;
      UPDATE character_statistics SET data = json_set(data, '$.choices.weaponMastery', json('["longsword"]')) WHERE character_id = 1;`);
    const [, enemy] = start().battle.fighters;
    const attack = { kind: 'attack', slot: 'action', attackId: '1', targetId: enemy.id };
    assert.equal(call('act', { ...attack, roll: 20, mastery: 'Vex' }, player).status, 409);
    assert.equal(call('act', { ...attack, roll: 1 }, player).status, 200);
    assert.equal(call('act', { ...attack, roll: 12, mastery: 'Slow' }, player).status, 409);
    const hit = call('act', { ...attack, roll: 1, roll2: 12, mastery: 'Slow' }, player);
    assert.equal(hit.status, 200, hit.error);
    assert.equal(hit.battle.pending.attack.mastery, 'Slow');
    assert.equal(call('act', { kind: 'damage', rolls: [4] }, player).status, 200);
    assert.equal(call().battle.fighters[1].speed, 20);
    assert.equal(call('act', { ...attack, roll: 12 }, player).status, 200);
  } finally { db.close(); }
});

test('Champion critical, Remarkable Athlete, Heroic Warrior and Survivor work through battle turns', () => {
  const { db, call, player } = fixture();
  try {
    db.exec(`UPDATE characters SET level = 18, subclass = 'Champion' WHERE id = 1;
      UPDATE character_statistics SET data = json_set(data, '$.values.hp', 12, '$.values.tempHp', 0) WHERE character_id = 1;
      UPDATE game_monster_entries SET ac = 40 WHERE id = 'ogre';`);
    const involved = [{ memberId: 1, initiative: 20, initiativeRoll: 2 }, { enemyId: 'ogre', initiative: 10 }];
    assert.equal(call('start', { fighters: involved }).status, 409);
    const start = call('start', { fighters: [{ ...involved[0], initiativeRoll2: 17 }, involved[1]] });
    assert.equal(start.status, 200, start.error);
    const [fighter, enemy] = start.battle.fighters;
    assert.equal(fighter.hp, 19);
    assert.equal(resourceState(db, 1).heroicInspirationAvailable, true);
    assert.equal(call('act', { kind: 'ability-check', skill: 'athletics', roll: 3 }, player).status, 409);
    assert.equal(call('act', { kind: 'ability-check', skill: 'athletics', roll: 3, roll2: 10 }, player).status, 200);
    const hit = call('act', { kind: 'attack', slot: 'action', attackId: '1', targetId: enemy.id, roll: 18 }, player);
    assert.equal(hit.battle.pending.critical, true);
    assert.equal(call('act', { kind: 'damage', rolls: [1, 1], criticalMoveFeet: 15, confirmedMovement: true }, player).status, 200);
    assert.equal(call('act', { kind: 'resolve', targetId: fighter.id, effect: 'damage', amount: 19, note: 'Knocked down' }).status, 200);
    assert.equal(call('next').status, 200);
    assert.equal(call('next').status, 200);
    assert.equal(call('act', { kind: 'death', roll: 18 }, player).status, 409);
    const death = call('act', { kind: 'death', roll: 2, roll2: 18 }, player);
    assert.equal(death.status, 200, death.error);
    assert.equal(death.battle.fighters[0].hp, 1);
  } finally { db.close(); }
});

test('Champion can choose a distinct second Fighting Style at level 7', () => {
  const { db, start, player } = fixture();
  try {
    db.exec("UPDATE characters SET level = 7, subclass = 'Champion' WHERE id = 1");
    const save = additionalFightingStyle => {
      let response;
      handleStatistics(db, player, '/api/characters/1/choices', 'POST', {
        fightingStyle: 'archery', additionalFightingStyle, weaponMastery: [],
      }, (status, data) => { response = { status, ...data }; });
      return response;
    };
    assert.equal(save('archery').status, 400);
    assert.equal(save('dueling').status, 200);
    assert.equal(start().battle.fighters[0].attacks.find(attack => attack.id === '1').damageBonus, 5);
  } finally { db.close(); }
});

test('Topple reuses CON saves and Cleave attacks another target without spending an Attack action attack', () => {
  for (const [weapon, property] of [['quarterstaff', 'Topple'], ['greataxe', 'Cleave']]) {
    const { db, call, start, gm, player, other } = fixture();
    try {
      db.prepare('UPDATE character_items SET weapon_id = ? WHERE id = 1').run(weapon);
      db.prepare("UPDATE character_statistics SET data = json_set(data, '$.choices.weaponMastery', json(?)) WHERE character_id = 1").run(JSON.stringify([weapon]));
      const [fighter, enemy, alternate] = start().battle.fighters;
      const attack = { kind: 'attack', slot: 'action', attackId: '1', targetId: enemy.id, roll: 15 };
      assert.equal(call('act', attack, player).status, 200);
      const damage = call('act', { kind: 'damage', rolls: [4], topple: property === 'Topple' }, player);
      assert.equal(damage.status, 200, damage.error);
      if (property === 'Topple') {
        assert.equal(damage.battle.pending.spellName, 'Topple');
        assert.equal(call('act', { kind: 'spell-save', targetId: enemy.id, roll: 1 }, gm).status, 200);
        assert.equal(call('act', { kind: 'spell-effect', rolls: [] }, player).status, 200);
        assert.equal(call().battle.fighters[1].prone, true);
      } else {
        const followup = { ...attack, targetId: alternate.id, cleave: true, confirmedCleave: true };
        assert.equal(call('act', followup, other).status, 409);
        const cleave = call('act', followup, player);
        assert.equal(cleave.status, 200, cleave.error);
        assert.equal(cleave.battle.fighters.find(f => f.id === fighter.id).attacksLeft, 1);
        assert.equal(cleave.battle.pending.attack.damageBonus, 0);
        assert.equal(call('act', { kind: 'damage', rolls: [4] }, player).status, 200);
        assert.equal(call('act', followup, player).status, 409);
      }
    } finally { db.close(); }
  }
});
