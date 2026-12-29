import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { openDatabase } from './db.mjs';
import { createApp } from './index.mjs';
import { assertCommitSize } from './firestore.mjs';
import { logError } from './log.mjs';
import { emptyStatistics } from './statistics.mjs';
import { RuleError } from '../shared/errors.mjs';

async function table(run) {
  const db = openDatabase(':memory:');
  for (const [id, role] of [[1, 'gm'], [2, 'player']]) {
    db.prepare('INSERT INTO users (id, username, name, password, role) VALUES (?, ?, ?, ?, ?)').run(id, `user${id}`, `User ${id}`, 'unused', role);
    db.prepare('INSERT INTO sessions (token, user_id, expires) VALUES (?, ?, ?)').run(createHash('sha256').update(`test-${id}`).digest('hex'), id, Date.now() + 60000);
  }
  db.exec(`INSERT INTO games (id, gm_id, name) VALUES (1, 1, 'Game');
    INSERT INTO characters (id, user_id, name, class, level, species, background) VALUES (1, 2, 'Hero', 'Wojownik (Fighter)', 1, 'Człowiek (Human)', 'Żołnierz (Soldier)');
    INSERT INTO game_members (id, game_id, character_id, status) VALUES (1, 1, 1, 'accepted');
    INSERT INTO game_sessions (id, game_id, started_at) VALUES (1, 1, 1);
    INSERT INTO session_participants VALUES (1, 1, 1);
    INSERT INTO game_monster_entries VALUES (1, 'ogre', 'Ogre', 80, 12, 30, '', '{"str":2,"dex":0,"con":0,"int":0,"wis":0,"cha":0}');`);
  const stats = emptyStatistics();
  Object.assign(stats.values, { str: 16, dex: 12, con: 14, int: 10, wis: 10, cha: 10, hp: 30, maxHp: 30, ac: 15, speed: 30 });
  db.prepare('INSERT INTO character_statistics VALUES (1, ?)').run(JSON.stringify(stats));
  const app = createApp(db);
  await new Promise(resolve => app.listen(0, '127.0.0.1', resolve));
  const request = async (path, user, body) => {
    const response = await fetch(`http://127.0.0.1:${app.address().port}/api${path}`, {
      headers: { Cookie: `session=test-${user}`, Origin: 'http://127.0.0.1:5173', ...(body && { 'Content-Type': 'application/json' }) },
      ...(body && { method: 'POST', body: JSON.stringify(body) }),
    });
    return { status: response.status, data: await response.json() };
  };
  try { await run({ db, request }); }
  finally { app.closeAllConnections(); await new Promise(resolve => app.close(resolve)); db.close(); }
}

test('malformed battle data is refused in Polish and never as a program error', t => table(async ({ request }) => {
  const logged = t.mock.method(console, 'error', () => {});
  const refused = async (path, user, body) => {
    const result = await request(path, user, body);
    assert.ok([400, 409].includes(result.status), `${JSON.stringify(body).slice(0, 120)}: ${result.status}`);
    assert.match(result.data.error, /[ąćęłńóśźż]|Wybierz|Niepoprawn/i);
    assert.doesNotMatch(result.data.error, /undefined|not a function|not iterable|SQLite|bound/);
  };
  const base = { sessionId: 1, version: 0 };
  for (const fighters of [null, 'x', [null, null], [{}, {}], [{ memberId: [] }, { memberId: {} }], [{ memberId: 1, initiative: 'x' }, { enemyId: 'ogre', initiative: 1 }]])
    await refused('/games/1/battle/start', 1, { ...base, fighters });
  const started = await request('/games/1/battle/start', 1, { ...base, fighters: [{ memberId: 1, initiative: 20 }, { enemyId: 'ogre', initiative: 10 }] });
  assert.equal(started.status, 200, started.data.error);
  const { version, fighters: [hero, ogre] } = started.data.battle, act = { sessionId: 1, version };
  for (const body of [{}, { kind: 7 }, { kind: {} }, { kind: 'unknown' }, { kind: 'attack', actorId: 'nobody', targetId: ogre.id, attackId: 'unarmed', roll: 10 },
    { kind: 'cast', spellId: 'counterspell', actorId: 'nobody' }, { kind: 'cast', spellId: 'shield', excludedIds: 5 }, { kind: 'resolve', damageType: 5, targetId: hero.id, effect: 'damage', amount: 1, note: 'x' }])
    await refused('/games/1/battle/act', 1, { ...act, ...body });
  assert.equal((await request('/games/1/battle', 1)).data.battle.version, version);
  const { statistics, revision } = (await request('/characters/1/statistics', 2)).data;
  for (const languages of [5, {}, true, [null]]) await refused('/characters/1/statistics', 2, { ...statistics, traits: { ...statistics.traits, languages }, expectedRevision: revision });
  assert.equal(logged.mock.callCount(), 0);
}));

test('a defect returns a report code and its log holds no private data', t => table(async ({ db, request }) => {
  const logged = t.mock.method(console, 'error', () => {});
  const secret = 'Tajna notatka gracza';
  const prepare = db.prepare.bind(db);
  db.prepare = sql => { if (sql.includes('INSERT INTO games ')) throw new TypeError(`Cannot read ${secret}`); return prepare(sql); };
  const failed = await request('/games', 1, { name: secret, description: secret });
  assert.equal(failed.status, 500);
  assert.match(failed.data.requestId, /^[0-9a-f]{8}$/);
  assert.equal(failed.data.error, `Błąd serwera. Sprawdź, czy zmiana została zapisana, zanim spróbujesz ponownie. Kod zgłoszenia: ${failed.data.requestId}.`);
  assert.equal(logged.mock.callCount(), 1);
  const line = logged.mock.calls[0].arguments[0], entry = JSON.parse(line);
  assert.equal(line.includes(secret), false);
  assert.equal(line.includes('session='), false);
  assert.deepEqual([entry.event, entry.requestId, entry.method, entry.route, entry.error.name], ['api_error', failed.data.requestId, 'POST', '/api/games', 'TypeError']);
  assert.ok(entry.error.frames.some(frame => /server[\\/]games\.mjs/.test(frame)));
}));

test('a rule refused outside a handled action is an ordinary answer, not a failure', t => table(async ({ db, request }) => {
  const logged = t.mock.method(console, 'error', () => {});
  const prepare = db.prepare.bind(db);
  db.prepare = sql => { if (sql.includes('INSERT INTO games ')) throw new RuleError('Tak nie można.'); return prepare(sql); };
  assert.deepEqual(await request('/games', 1, { name: 'Gra' }), { status: 409, data: { error: 'Tak nie można.' } });
  assert.equal(logged.mock.callCount(), 0);
}));

test('log entries keep causes and codes but drop messages and local folders', t => {
  const logged = t.mock.method(console, 'error', () => {});
  let cause;
  try { JSON.parse('{"private_key":"abc'); } catch (error) { cause = error; }
  logError('api_unavailable', Object.assign(new Error('private_key abc', { cause }), { code: 14 }));
  const line = logged.mock.calls[0].arguments[0], { error } = JSON.parse(line);
  assert.equal(line.includes('private_key'), false);
  assert.equal(error.code, '14');
  assert.equal(error.cause.name, 'SyntaxError');
  assert.equal(error.frames.join().includes(process.cwd()), false);
  const paths = Object.assign(new Error('x'), { stack: ['Error', 'at run (file:///home/jan/app/server/a.mjs:1:2)', 'at C:\\Users\\Jan Nowak\\app\\server\\b.mjs:3:4', 'at Test.run (node:internal/test_runner/test:1:1)'].join('\n    ') });
  logError('api_error', paths);
  assert.deepEqual(JSON.parse(logged.mock.calls[1].arguments[0]).error.frames, ['at run (server/a.mjs:1:2)', 'at server\\b.mjs:3:4', 'at Test.run (node:internal/test_runner/test:1:1)']);
});

test('one change is limited by its size, not by the number of records', () => {
  const rows = (count, size) => Array.from({ length: count }, (_, id) => ({ table: 'items', id: String(id), row: { id, text: 'x'.repeat(size) } }));
  assert.doesNotThrow(() => assertCommitSize(rows(5000, 100)));
  assert.doesNotThrow(() => assertCommitSize(Array.from({ length: 5000 }, (_, id) => ({ table: 'items', id: String(id) }))));
  assert.throws(() => assertCommitSize(rows(1, 1000 * 1000)), RuleError);
  assert.throws(() => assertCommitSize(rows(100, 90 * 1000)), /Niczego nie zapisano/);
});
