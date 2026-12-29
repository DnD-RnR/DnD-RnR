import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from './db.mjs';
import { handleBattles } from './battles.mjs';
import { emptyStatistics } from './statistics.mjs';

const gm = { id: 1, role: 'gm' }, player = { id: 2, role: 'player' }, other = { id: 3, role: 'player' }, stranger = { id: 4, role: 'gm' };

// Uses the application's default configuration, so reactions stay disabled.
function fixture() {
  const db = openDatabase(':memory:');
  db.exec(`INSERT INTO users (id, username, name, password, role) VALUES (1,'gm','GM','unused','gm'), (2,'hero','Hero','unused','player'), (3,'other','Other','unused','player'), (4,'gm2','GM2','unused','gm');
    INSERT INTO games (id,gm_id,name) VALUES (1,1,'Game');
    INSERT INTO game_sessions (id,game_id,started_at) VALUES (1,1,1);
    INSERT INTO characters (id,user_id,name,class,level) VALUES (1,2,'Bella','Czarodziej (Wizard)',5),(2,3,'Bruno','Barbarzyńca (Barbarian)',12);
    INSERT INTO game_members (id,game_id,character_id,status) VALUES (1,1,1,'accepted'), (2,1,2,'accepted');
    INSERT INTO session_participants VALUES (1,1,1),(1,2,1);
    INSERT INTO game_monster_entries VALUES (1,'ogre','Ogre',80,12,30,'', '{"str":2,"dex":0,"con":0,"int":0,"wis":0,"cha":0}');`);
  const stats = emptyStatistics();
  Object.assign(stats.values, { str: 16, dex: 12, con: 14, int: 16, wis: 10, cha: 10, hp: 30, maxHp: 30, ac: 15, speed: 30 });
  for (const id of [1, 2]) db.prepare('INSERT INTO character_statistics VALUES (?, ?)').run(id, JSON.stringify(stats));
  let version = 0;
  const call = (action = '', body = {}, user = gm) => {
    let result;
    handleBattles(db, user, `/api/games/1/battle${action ? '/' + action : ''}`, action ? 'POST' : 'GET', { sessionId: 1, version, ...body }, (status, data) => { result = { status, ...data }; });
    if (result.battle) version = result.battle.version;
    return result;
  };
  const change = edit => {
    const battle = JSON.parse(db.prepare('SELECT data FROM session_battles WHERE session_id = 1').get().data);
    edit(battle);
    db.prepare('UPDATE session_battles SET data = ? WHERE session_id = 1').run(JSON.stringify(battle));
  };
  const started = call('start', { fighters: [{ memberId: 1, initiative: 20 }, { memberId: 2, initiative: 15 }, { enemyId: 'ogre', initiative: 10 }] });
  assert.equal(started.status, 200, started.error);
  const [bella, bruno, ogre] = started.battle.fighters;
  const logged = (result, pattern) => assert.ok(result.battle.log.some(entry => pattern.test(entry)), `${pattern}\n${result.battle.log.join('\n')}`);
  const disconnect = memberId => db.prepare('DELETE FROM session_participants WHERE member_id = ?').run(memberId);
  return { db, call, change, logged, disconnect, bella, bruno, ogre };
}
const concentrating = b => Object.assign(b.fighters[0], { concentration: 'Haste', concentrationDC: 10, concentrationChecks: [10] });

test('GM rolls concentration for a player who left the session and the battle goes on', () => {
  const { db, call, change, logged, disconnect, bella } = fixture();
  try {
    change(concentrating); disconnect(1);
    assert.match(call('next').error, /koncentracji/);
    assert.equal(call('act', { kind: 'concentration', actorId: bella.id, roll: 15 }).status, 409);
    const rolled = call('act', { kind: 'concentration', actorId: bella.id, roll: 15, onBehalf: true });
    assert.equal(rolled.status, 200, rolled.error);
    assert.equal(rolled.battle.fighters[0].concentrationDC, null);
    logged(rolled, /^MG rozstrzyga za gracza: Bella — koncentracja\.$/);
    logged(rolled, /Bella: koncentracja — utrzymana\.$/);
    assert.equal(rolled.controlledIds.includes(bella.id), false);
    assert.deepEqual(rolled.absentIds, [bella.id]);
    const next = call('next');
    assert.equal(next.status, 200, next.error);
    assert.equal(next.battle.turn, 1);
  } finally { db.close(); }
});

test('concentration is never settled without a roll', () => {
  const { db, call, change, disconnect, bella } = fixture();
  try {
    change(concentrating); disconnect(1);
    for (const decision of ['keep', 'break']) {
      assert.equal(call('act', { kind: 'concentration', actorId: bella.id, decision, onBehalf: true }).status, 409);
      const { battle } = call();
      assert.equal(battle.fighters[0].concentrationDC, 10);
      assert.equal(battle.fighters[0].concentration, 'Haste');
    }
    // A supplied decision has no influence on the dice.
    const failed = call('act', { kind: 'concentration', actorId: bella.id, decision: 'keep', roll: 1, onBehalf: true });
    assert.equal(failed.status, 200, failed.error);
    assert.equal(failed.battle.fighters[0].concentration ?? null, null);
  } finally { db.close(); }
});

test('GM must confirm rolling for a player who is still in the session', () => {
  const { db, call, change, logged, bella } = fixture();
  try {
    change(concentrating);
    assert.deepEqual(call().absentIds, []);
    assert.equal(call('', {}, player).absentIds, undefined);
    const roll = { kind: 'concentration', actorId: bella.id, roll: 15, onBehalf: true };
    for (const confirmedTakeover of [undefined, false, 'true', 1]) {
      const refused = call('act', { ...roll, confirmedTakeover });
      assert.equal(refused.status, 409);
      assert.match(refused.error, /Bella: gracz jest w sesji/);
    }
    assert.equal(call().battle.fighters[0].concentrationDC, 10);
    const taken = call('act', { ...roll, confirmedTakeover: true });
    assert.equal(taken.status, 200, taken.error);
    logged(taken, /^MG rozstrzyga za gracza obecnego w sesji: Bella — koncentracja\.$/);
  } finally { db.close(); }
});

test('GM cannot overwrite a roll the player has just made', () => {
  const { db, call, change, bella } = fixture();
  try {
    change(concentrating);
    const { version } = call().battle;
    assert.equal(call('act', { kind: 'concentration', actorId: bella.id, roll: 15 }, player).status, 200);
    const late = call('act', { kind: 'concentration', actorId: bella.id, roll: 1, onBehalf: true, confirmedTakeover: true, version });
    assert.equal(late.status, 409);
    const { battle } = call();
    assert.equal(battle.fighters[0].concentration, 'Haste');
    assert.equal(battle.log.some(entry => /MG rozstrzyga/.test(entry)), false);
  } finally { db.close(); }
});

test('optional abilities with limited uses stay with the player', () => {
  const { db, call, change, disconnect, bella, bruno } = fixture();
  try {
    change(concentrating); disconnect(1); disconnect(2);
    for (const extra of [{ luckRoll: 5 }, { indomitableRoll: 15 }, { fanaticalRoll: 15 }, { psiRoll: 4 }, { giantStrike: true }, { reckless: true }])
      assert.match(call('act', { kind: 'concentration', actorId: bella.id, roll: 15, onBehalf: true, ...extra }).error, /decyduje tylko gracz/);
    assert.match(call('act', { kind: 'barb-fanatical', actorId: bruno.id, roll: 15, onBehalf: true }).error, /decyduje tylko gracz/);
    assert.equal(call().battle.fighters[0].concentrationDC, 10);
  } finally { db.close(); }
});

test('players cannot resolve rolls for others or act as the GM', () => {
  const { db, call, change, bella } = fixture();
  try {
    change(concentrating);
    for (const body of [{ roll: 20 }, { roll: 20, onBehalf: true, confirmedTakeover: true }]) {
      assert.equal(call('act', { kind: 'concentration', actorId: bella.id, ...body }, other).status, 409);
      assert.notEqual(call('act', { kind: 'concentration', actorId: bella.id, ...body }, stranger).status, 200);
    }
    assert.equal(call('act', { kind: 'concentration', actorId: bella.id, roll: 20, onBehalf: true, confirmedTakeover: true }, player).status, 409);
    assert.equal(call().battle.fighters[0].concentrationDC, 10);
    assert.equal(call('act', { kind: 'concentration', actorId: bella.id, roll: 20 }, player).status, 200);
  } finally { db.close(); }
});

test('acting for a player never starts a new action and changes no other character', () => {
  const { db, call, change, bella, bruno, ogre } = fixture();
  try {
    for (const body of [{ kind: 'attack', targetId: ogre.id, attackId: 'unarmed', roll: 20 }, { kind: 'dodge' }, { kind: 'move', feet: 5 }, { kind: 'cast', spellId: 'shield' }])
      assert.match(call('act', { ...body, actorId: bella.id, onBehalf: true }).error, /tylko oczekujące/);
    assert.match(call('act', { kind: 'concentration', actorId: ogre.id, roll: 10, onBehalf: true }).error, /Wybierz postać/);
    change(concentrating);
    assert.equal(call('act', { kind: 'concentration', actorId: bruno.id, roll: 10, onBehalf: true, confirmedTakeover: true }).status, 409);
    assert.equal(call().battle.log.some(entry => /MG rozstrzyga/.test(entry)), false);
  } finally { db.close(); }
});

test('GM rolls Relentless Rage for an absent player, also during legendary actions', () => {
  for (const legendary of [false, true]) {
    const { db, call, change, logged, disconnect, bruno } = fixture();
    try {
      change(b => {
        Object.assign(b.fighters[1], { hp: 0, relentlessRagePending: { dc: 10 } });
        if (legendary) b.legendaryWindow = { endedId: b.fighters[0].id };
      });
      disconnect(2);
      assert.match(call('next').error, /Relentless Rage/);
      assert.match(call('act', { kind: 'relentless-rage', actorId: bruno.id, decline: true, onBehalf: true }).error, /wymaga rzutu/);
      const rolled = call('act', { kind: 'relentless-rage', actorId: bruno.id, roll: 15, onBehalf: true });
      assert.equal(rolled.status, 200, rolled.error);
      assert.equal(rolled.battle.fighters[1].relentlessRagePending ?? null, null);
      assert.equal(rolled.battle.fighters[1].hp, 24);
      logged(rolled, /MG rozstrzyga za gracza: Bruno — Relentless Rage/);
      const next = call('next');
      assert.equal(next.status, 200, next.error);
    } finally { db.close(); }
  }
});

test('GM makes a saving throw and a repeated save for an absent player', () => {
  const { db, call, change, logged, disconnect, bella, ogre } = fixture();
  try {
    disconnect(1);
    change(b => {
      b.fighters[0].spellConditions = [{ kind: 'paralyzed', sourceId: b.fighters[2].id, concentrationKey: 'hold', expiresRound: 11, save: 'wis', dc: 12 }];
      b.fighters[2].concentration = 'Hold Person'; b.fighters[2].concentrationKey = 'hold';
    });
    assert.match(call('next').error, /Powtórz rzuty/);
    const repeated = call('act', { kind: 'condition-save', actorId: bella.id, sourceId: ogre.id, condition: 'paralyzed', roll: 19, onBehalf: true });
    assert.equal(repeated.status, 200, repeated.error);
    logged(repeated, /MG rozstrzyga za gracza: Bella — powtórny rzut obronny/);
    change(b => {
      b.pending = { kind: 'spell', actorId: b.fighters[2].id, spellId: 'fireball', spellName: 'Fireball', stage: 'save', dc: 12,
        spec: { mode: 'save', save: 'dex', dice: 8, sides: 6, bonus: 0, type: 'ogień', half: false }, targets: [{ id: b.fighters[0].id }] };
    });
    const saved = call('act', { kind: 'spell-save', targetId: bella.id, roll: 20, onBehalf: true });
    assert.equal(saved.status, 200, saved.error);
    logged(saved, /MG rozstrzyga za gracza: Bella — rzut obronny/);
    assert.equal(saved.battle.pending, null);
  } finally { db.close(); }
});
