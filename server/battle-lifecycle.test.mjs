import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { openDatabase } from './db.mjs';
import { createApp } from './index.mjs';
import { emptyStatistics } from './statistics.mjs';
import { resourceState } from './spell-resources.mjs';
import { activeBattleInGame, inActiveCombat } from './active-battle.mjs';

// Users: 1 GM, 2 and 3 players, 4 administrator. Characters 1 and 2 play in game 1.
async function table(run) {
  const db = openDatabase(':memory:');
  for (const [id, role] of [[1, 'gm'], [2, 'player'], [3, 'player'], [4, 'admin']]) {
    db.prepare('INSERT INTO users (id, username, name, password, role) VALUES (?, ?, ?, ?, ?)').run(id, `user${id}`, `User ${id}`, 'unused', role);
    db.prepare('INSERT INTO sessions (token, user_id, expires) VALUES (?, ?, ?)').run(createHash('sha256').update(`test-${id}`).digest('hex'), id, Date.now() + 60000);
  }
  db.exec(`INSERT INTO games (id, gm_id, name) VALUES (1, 1, 'Game');
    INSERT INTO characters (id, user_id, name, class, level, species, background, subclass) VALUES
      (1, 2, 'Hero', 'Wojownik (Fighter)', 5, 'Człowiek (Human)', 'Żołnierz (Soldier)', 'Champion'), (2, 3, 'Other', 'Bard', 1, 'Elf', 'Mędrzec (Sage)', '');
    INSERT INTO game_members (id, game_id, character_id, status) VALUES (1, 1, 1, 'accepted'), (2, 1, 2, 'accepted');
    INSERT INTO game_sessions (id, game_id, started_at) VALUES (1, 1, 1);
    INSERT INTO session_participants VALUES (1, 1, 1), (1, 2, 1);
    INSERT INTO game_monster_entries VALUES (1, 'ogre', 'Ogre', 80, 12, 30, '', '{"str":2,"dex":0,"con":0,"int":0,"wis":0,"cha":0}');`);
  const stats = emptyStatistics();
  Object.assign(stats.values, { str: 16, dex: 12, con: 14, int: 10, wis: 10, cha: 10, hp: 30, maxHp: 30, ac: 15, speed: 30 });
  for (const id of [1, 2]) db.prepare('INSERT INTO character_statistics VALUES (?, ?)').run(id, JSON.stringify(stats));
  const app = createApp(db);
  await new Promise(resolve => app.listen(0, '127.0.0.1', resolve));
  const request = async (path, user, body) => {
    const response = await fetch(`http://127.0.0.1:${app.address().port}/api${path}`, {
      headers: { Cookie: `session=test-${user}`, Origin: 'http://127.0.0.1:5173', ...(body && { 'Content-Type': 'application/json' }) },
      ...(body && { method: 'POST', body: JSON.stringify(body) }),
    });
    return { status: response.status, data: await response.json() };
  };
  const start = async (sessionId = 1) => {
    const result = await request('/games/1/battle/start', 1, { sessionId, version: 0, fighters: [
      { memberId: 1, initiative: 20 }, { enemyId: 'ogre', initiative: 10 }, { memberId: 2, initiative: 5 }] });
    assert.equal(result.status, 200, result.data.error);
    return result.data.battle;
  };
  const saved = (sessionId = 1) => JSON.parse(db.prepare('SELECT data FROM session_battles WHERE session_id = ?').get(sessionId).data);
  const change = (edit, sessionId = 1) => {
    const battle = saved(sessionId); edit(battle);
    db.prepare('UPDATE session_battles SET data = ? WHERE session_id = ?').run(JSON.stringify(battle), sessionId);
  };
  try { await run({ db, request, start, saved, change }); }
  finally { await new Promise(resolve => app.close(resolve)); db.close(); }
}
// A resource action that is allowed only outside of combat.
const outside = (db, request) => request('/characters/2/spell-resources', 3, { kind: 'end-concentration', version: resourceState(db, 2).version });
const endedAt = db => db.prepare('SELECT ended_at FROM game_sessions WHERE id = 1').get().ended_at;
const hero = { userId: 2, name: 'Hero', characterClass: 'Wojownik (Fighter)', level: 5, species: 'Człowiek (Human)', background: 'Żołnierz (Soldier)', subclass: 'Champion' };

test('ending a session also ends its battle and frees the characters', () => table(async ({ db, request, start, saved }) => {
  await start();
  assert.equal(inActiveCombat(db, 1), true);
  assert.match((await outside(db, request)).data.error, /W trakcie walki/);
  const ended = await request('/games/1/sessions/end', 1, { sessionId: 1 });
  assert.equal(ended.status, 200, ended.data.error);
  assert.ok(endedAt(db));
  assert.equal(saved().active, false);
  assert.equal(inActiveCombat(db, 1), false);
  const freed = await outside(db, request);
  assert.equal(freed.status, 200, freed.data.error);
  assert.equal((await request('/games/1', 1)).data.activeBattle, null);
}));

test('a battle left active by an already finished session blocks nothing', () => table(async ({ db, request, start, saved }) => {
  await start();
  db.prepare('UPDATE game_sessions SET ended_at = 2 WHERE id = 1').run();
  assert.equal(saved().active, true);
  assert.equal(inActiveCombat(db, 1), false);
  assert.equal(activeBattleInGame(db, 1), null);
  const freed = await outside(db, request);
  assert.equal(freed.status, 200, freed.data.error);
  assert.equal((await request('/admin/characters/1/delete', 4, {})).status, 200);
}));

test('a session with outstanding rolls ends only when the GM decides to discard them', () => table(async ({ db, request, start, saved, change }) => {
  await start();
  change(b => { b.fighters[2].concentrationDC = 10; b.fighters[2].concentrationChecks = [10]; });
  const refused = await request('/games/1/sessions/end', 1, { sessionId: 1 });
  assert.equal(refused.status, 409);
  assert.equal(refused.data.unresolved, true);
  assert.match(refused.data.error, /Sesja nadal trwa/);
  assert.equal(endedAt(db), null);
  assert.equal(saved().active, true);
  const ended = await request('/games/1/sessions/end', 1, { sessionId: 1, discardUnresolved: true });
  assert.equal(ended.status, 200, ended.data.error);
  assert.ok(endedAt(db));
  assert.equal(saved().active, false);
  assert.ok(db.prepare('SELECT 1 FROM session_battle_logs').all().length || saved().log.length);
}));

test('discarding works for every state that blocks the end of a battle', () => table(async ({ request, start, saved, change }) => {
  const blockers = {
    falling: b => { b.fighters[1].falling = true; },
    concentration: b => { b.fighters[2].concentrationDC = 12; },
    rage: b => { b.fighters[0].relentlessRagePending = { dc: 10 }; },
    reaction: b => { b.flow = { id: 'f', unit: { type: 'request', action: 'act', body: { kind: 'dodge' }, userId: 2, gm: false }, answers: {}, skip: false, log: [], questions: [{ key: '1:choice', kind: 'choice', to: b.fighters[2].id, title: 'Test', pass: true, options: [] }] }; },
    retaliation: b => { b.retaliationSuspended = { kind: 'damage', actorId: b.fighters[0].id }; },
  };
  for (const [name, block] of Object.entries(blockers)) {
    const version = (await request('/games/1/battle', 1)).data.battle?.version ?? 0;
    const started = await request('/games/1/battle/start', 1, { sessionId: 1, version, fighters: [
      { memberId: 1, initiative: 20 }, { enemyId: 'ogre', initiative: 10 }, { memberId: 2, initiative: 5 }] });
    assert.equal(started.status, 200, `${name}: ${started.data.error}`);
    change(block);
    const at = { sessionId: 1, version: saved().version };
    const refused = await request('/games/1/battle/end', 1, at);
    assert.equal(refused.status, 409, name);
    assert.equal(refused.data.unresolved, true, name);
    const player = await request('/games/1/battle/end', 2, { ...at, discardUnresolved: true });
    assert.notEqual(player.status, 200, name);
    assert.equal(saved().active, true, name);
    const ended = await request('/games/1/battle/end', 1, { ...at, discardUnresolved: true });
    assert.equal(ended.status, 200, `${name}: ${ended.data.error}`);
    assert.equal(ended.data.battle.active, false, name);
    assert.equal(saved().flow, undefined, name);
    assert.ok(ended.data.battle.log.some(entry => /mimo nierozliczonych/.test(entry.text ?? entry)), name);
  }
}));

test('characters, players and the GM of a running battle cannot be deleted', () => table(async ({ db, request, start }) => {
  await start();
  for (const path of ['/admin/characters/1/delete', '/admin/players/2/delete', '/admin/players/1/delete']) {
    const refused = await request(path, 4, {});
    assert.equal(refused.status, 409, path);
    assert.match(refused.data.error, /walk/);
  }
  assert.equal((await request('/games/1/members/1/remove', 1, {})).status, 409);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM characters').get().n, 2);
  assert.equal((await request('/games/1/battle', 1)).status, 200);
  assert.equal((await request('/games/1/sessions/end', 1, { sessionId: 1 })).status, 200);
  assert.equal((await request('/admin/characters/1/delete', 4, {})).status, 200);
}));

test('only the name of a fighting character can be changed by an administrator', () => table(async ({ db, request, start }) => {
  await start();
  for (const edit of [{ level: 6 }, { userId: 3 }, { background: 'Mędrzec (Sage)' }]) {
    const refused = await request('/admin/characters/1/update', 4, { ...hero, ...edit });
    assert.equal(refused.status, 409, JSON.stringify(edit) + JSON.stringify(refused.data));
  }
  const renamed = await request('/admin/characters/1/update', 4, { ...hero, name: 'Renamed' });
  assert.equal(renamed.status, 200, renamed.data.error);
  assert.equal(db.prepare('SELECT name FROM characters WHERE id = 1').get().name, 'Renamed');
}));

test('a battle that already lost a character stays readable and can continue', () => table(async ({ db, request, start }) => {
  const battle = await start();
  db.prepare('DELETE FROM characters WHERE id = 1').run();
  const seen = await request('/games/1/battle', 1);
  assert.equal(seen.status, 200, seen.data.error);
  assert.deepEqual(seen.data.battle.fighters.map(f => f.name), ['Ogre', 'Other']);
  assert.equal(seen.data.battle.turn, 0);
  const next = await request('/games/1/battle/next', 1, { sessionId: 1, version: battle.version });
  assert.equal(next.status, 200, next.data.error);
  assert.equal(next.data.battle.fighters[next.data.battle.turn].name, 'Other');
  const ended = await request('/games/1/battle/end', 1, { sessionId: 1, version: next.data.battle.version });
  assert.equal(ended.status, 200, ended.data.error);
  db.prepare('DELETE FROM characters WHERE id = 2').run();
  assert.equal((await request('/games/1/battle', 1)).status, 200);
}));
