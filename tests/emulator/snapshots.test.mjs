import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

process.env.FIREBASE_PROJECT_ID = 'demo-dnd-rnr';
delete process.env.GOOGLE_APPLICATION_CREDENTIALS;
delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
const { connectFirestore, firestoreLayout, openFirestoreDatabase } = await import('../../server/firestore.mjs');
const { requireEmulator } = await import('../../server/firestore-target.mjs');
const { createApp } = await import('../../server/index.mjs');
const { hashPassword } = await import('../../server/db.mjs');
const { emptyStatistics } = await import('../../server/statistics.mjs');
const { createBackup, rehearseRestore, validateBackup } = await import('../../server/backup-format.mjs');
const { createSnapshots, snapshotStore } = await import('../../server/snapshots.mjs');
const { decryptBackup, readKey } = await import('../../scripts/ops/backup-vault.mjs');
const { seedEmulator } = await import('../../scripts/local/seed.mjs');

requireEmulator();
const firestore = connectFirestore();
const folder = mkdtempSync(join(tmpdir(), 'dnd-snapshots-'));
after(async () => { rmSync(folder, { recursive: true, force: true }); await firestore.terminate(); });
const day = 24 * 60 * 60 * 1000, origin = 'http://127.0.0.1:5173', password = 'haslo-testowe-1';
const hashed = await hashPassword(password);

async function application(t, name) {
  const rootId = `preview-${name}-${Date.now()}`, { root, collection } = firestoreLayout(firestore, rootId);
  await root.create({ revision: 1, schemaVersion: 1 });
  const db = await openFirestoreDatabase(firestore, rootId);
  await db.run(() => {
    db.prepare("INSERT INTO users (username, name, password, role) VALUES ('mg', 'MG', ?, 'gm'), ('ania', 'Ania', ?, 'player')").run(hashed, hashed);
    db.exec(`INSERT INTO games (id, gm_id, name) VALUES (1, 1, 'Gra'), (2, 1, 'Druga');
      INSERT INTO characters (id, user_id, name, class, level) VALUES (1, 2, 'Ania', 'Wojownik (Fighter)', 1);
      INSERT INTO game_members (id, game_id, character_id, status) VALUES (1, 1, 1, 'accepted');`);
  });
  const clock = { offset: 0 }, now = () => Date.now() + clock.offset;
  const app = createApp(db, origin, { snapshots: createSnapshots(firestore, { rootId, now }) });
  await new Promise(resolve => app.listen(0, '127.0.0.1', resolve));
  t.after(async () => { app.closeAllConnections(); await new Promise(resolve => app.close(resolve)); db.close(); });
  const request = async (path, cookie = '', body) => {
    const response = await fetch(`http://127.0.0.1:${app.address().port}/api${path}`, { headers: { Cookie: cookie, Origin: origin, ...(body && { 'Content-Type': 'application/json' }) }, ...(body && { method: 'POST', body: JSON.stringify(body) }) });
    return { status: response.status, data: await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0] };
  };
  const gm = (await request('/login', '', { username: 'mg', password })).cookie;
  const store = snapshotStore(firestore, rootId);
  return { db, clock, rootId, root, collection, store, request, gm, award: gold => request('/games/1/equipment/batch', gm, { characterIds: [1], items: [], gold }),
    reasons: async () => (await store.list()).map(copy => copy.reason) };
}

test('a session is followed by a verified copy, and so are changes between sessions', async t => {
  const { clock, rootId, store, request, gm, award, reasons, collection } = await application(t, 'copies');
  const { data, status } = await request('/games/1/sessions/start', gm, {});
  assert.deepEqual([status, data.backupFailed], [201, undefined]);
  assert.deepEqual(await reasons(), ['session-start']);
  // Changes right after a copy wait for the end of the session.
  assert.equal((await award(10)).status, 201);
  assert.equal((await store.list()).length, 1);
  const ended = await request('/games/1/sessions/end', gm, { sessionId: data.sessionId });
  assert.deepEqual([ended.status, ended.data], [200, { ok: true }]);
  assert.deepEqual(await reasons(), ['session-end', 'session-start']);
  const [last] = await store.list(), backup = await store.read(last);
  assert.ok(validateBackup(backup).game_sessions[0].ended_at);
  assert.equal(backup.complete, true);
  assert.deepEqual(backup.rows.sessions, []);
  // A refused request leaves no copy.
  assert.equal((await request('/games/1/sessions/end', gm, { sessionId: data.sessionId })).status, 409);
  assert.equal((await store.list()).length, 2);

  // Several days of preparing characters share one place.
  for (let i = 1; i <= 3; i++) {
    clock.offset += day + 1000;
    assert.equal((await award(i)).status, 201);
    assert.deepEqual(await reasons(), ['changes', 'session-end', 'session-start']);
    const [changes] = await store.list();
    assert.equal(changes.sha256, (await createBackup(firestore, { projectId: 'demo-dnd-rnr', rootId })).sha256);
  }
  // Copies that are no longer listed leave no data behind.
  assert.equal((await collection('snapshots').get()).size, 3);
  assert.equal((await collection('snapshot_parts').get()).size, 3);
});

test('five verified copies stay and unchanged data makes no new one', async t => {
  const { db, rootId, store, collection } = await application(t, 'five');
  const change = i => db.run(() => db.prepare('UPDATE games SET name = ? WHERE id = 1').run(`Gra ${i}`));
  const release = name => createSnapshots(firestore, { rootId, release: name }).beforeRelease();
  for (let i = 1; i <= 7; i++) { await change(i); await release(`v${i}`); }
  assert.deepEqual((await store.list()).map(copy => copy.release), ['v7', 'v6', 'v5', 'v4', 'v3']);
  assert.equal((await collection('snapshot_parts').get()).size, 5);
  // A new version with the same data confirms the last copy instead of pushing out an old one.
  await release('v8');
  assert.deepEqual((await store.list()).map(copy => copy.release), ['v8', 'v6', 'v5', 'v4', 'v3']);
  // The same version starts many servers; one copy is enough.
  await change(9);
  await Promise.all([release('v9'), release('v9'), release('v9')]);
  assert.deepEqual((await store.list()).map(copy => copy.release), ['v9', 'v8', 'v6', 'v5', 'v4']);
  assert.equal((await collection('snapshot_parts').get()).size, 5);
  const [newest] = await store.list();
  await change(10); await release('v9');
  assert.equal((await store.list())[0].id, newest.id);
});

test('servers started at the same moment make one copy, and none opens the database before it', async t => {
  const { db, rootId, store, collection, root } = await application(t, 'together');
  const before = (await root.get()).get('revision'), servers = 6, seen = [];
  await Promise.all(Array.from({ length: servers }, async (_, i) => {
    await createSnapshots(firestore, { rootId, release: 'v1' }).beforeRelease();
    seen.push((await store.list()).length);
    // What a server does next: opens the database and serves requests.
    await db.run(() => db.prepare('UPDATE games SET name = ? WHERE id = 1').run(`Serwer ${i}`));
  }));
  assert.deepEqual(seen, Array(servers).fill(1));
  const [copy, ...others] = await store.list();
  assert.deepEqual([others.length, copy.reason, (await store.read(copy)).meta.revision], [0, 'release', before]);
  // Neither the lock nor abandoned parts stay.
  assert.deepEqual([(await collection('snapshots').get()).size, (await collection('snapshot_parts').get()).size], [1, 1]);
});

test('two sessions ending at once on two servers are both covered', async t => {
  const { db, rootId, store } = await application(t, 'both');
  const end = async game => {
    const { changes } = await db.run(() => db.prepare('UPDATE games SET description = ? WHERE id = ?').run('koniec', game));
    assert.equal(changes, 1);
    const revision = db.prepare('SELECT count(*) AS n FROM games WHERE description = ?').get('koniec').n;
    assert.equal(await createSnapshots(firestore, { rootId }).session('end'), true);
    // A verified copy with this change exists before the GM gets the answer.
    const [newest] = await store.list();
    assert.ok((await store.read(newest)).rows.games.filter(row => row.description === 'koniec').length >= revision);
  };
  await Promise.all([end(1), end(2)]);
  assert.equal((await store.list()).length <= 2, true);
});

test('a lock left by a stopped server ends by itself and changes do not wait for one', async t => {
  const logged = t.mock.method(console, 'error', () => {});
  const { store, clock, rootId, award, reasons, collection } = await application(t, 'lock');
  assert.ok(await store.lock(Date.now()));
  assert.equal(await store.lock(Date.now()), undefined);
  const started = performance.now();
  assert.equal((await award(1)).status, 201);
  assert.ok(performance.now() - started < 5000);
  assert.deepEqual(await reasons(), []);
  clock.offset += 60 * 60 * 1000 + 1000;
  await award(1);
  assert.deepEqual(await reasons(), ['changes']);
  // A server whose lock was taken over does not remove the new one.
  const old = await store.lock(Date.now() - 60_000), current = await store.lock(Date.now());
  assert.ok(old && current);
  await store.unlock(old);
  assert.equal((await collection('snapshots').doc('~lock').get()).get('holder'), current);
  await store.unlock(current);
  assert.equal(await createSnapshots(firestore, { rootId }).session('end'), true);
  assert.equal(logged.mock.callCount(), 0);
});

test('a battle is never held up by a copy, also a day after the last one', async t => {
  const { db, clock, request, gm, award, reasons, collection } = await application(t, 'battle');
  const { data: { sessionId } } = await request('/games/1/sessions/start', gm, {});
  await db.run(() => {
    db.prepare("INSERT INTO session_participants VALUES (?, 1, 1)").run(sessionId);
    const stats = emptyStatistics(); Object.assign(stats.values, { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10, hp: 10, maxHp: 10, ac: 12, speed: 30 });
    db.prepare('INSERT INTO character_statistics VALUES (1, ?)').run(JSON.stringify(stats));
  });
  let { battle } = (await request('/games/1/battle/start', gm, { sessionId, version: 0, fighters: [{ memberId: 1, initiative: 20 }, { enemyId: 'srd521-goblin-boss', enemySource: 'srd', initiative: 1 }] })).data;
  clock.offset += day + 1000;
  const next = async () => { const { status, data } = await request('/games/1/battle/next', gm, { sessionId, version: battle.version }); assert.equal(status, 200, data.error); battle = data.battle; };
  await next();
  // Equipment handed out in the middle of the battle does not start a copy either.
  assert.equal((await award(1)).status, 201);
  assert.deepEqual(await reasons(), ['session-start']);
  // In a battle left open since yesterday other changes are copied, turns still are not.
  await db.run(() => db.exec("UPDATE session_battles SET data = json_set(data, '$.startedAt', 1)"));
  clock.offset += 60 * 60 * 1000 + 1000;
  await next();
  assert.deepEqual(await reasons(), ['session-start']);
  await award(1);
  assert.deepEqual(await reasons(), ['changes', 'session-start']);
  assert.equal((await collection('snapshots').get()).size, 2);
  assert.equal((await request('/games/1/sessions/end', gm, { sessionId, discardUnresolved: true })).status, 200);
  assert.equal((await reasons())[0], 'session-end');
});

test('a copy that cannot be made or verified never blocks the game and never replaces a good one', async t => {
  const logged = t.mock.method(console, 'error', () => {});
  const { store, request, gm, collection, db, rootId, award, clock } = await application(t, 'failure');
  const { data } = await request('/games/1/sessions/start', gm, {});
  await collection('future_table').doc('1').set({ id: 1 });
  const ended = await request('/games/1/sessions/end', gm, { sessionId: data.sessionId });
  assert.deepEqual([ended.status, ended.data], [200, { ok: true, backupFailed: true }]);
  assert.equal(db.prepare('SELECT ended_at FROM game_sessions').get().ended_at > 0, true);
  assert.deepEqual((await store.list()).map(copy => copy.reason), ['session-start']);
  assert.match(logged.mock.calls[0].arguments[0], /snapshot_failed/);
  // After a failure a change does not try again at once, but does after an hour.
  await award(1);
  assert.equal(logged.mock.callCount(), 1);
  clock.offset += day + 1000;
  await award(1);
  assert.equal(logged.mock.callCount(), 2);
  clock.offset += 60 * 60 * 1000 + 1000;
  await award(1);
  assert.equal(logged.mock.callCount(), 3);
  assert.equal((await collection('snapshots').get()).size, 2, 'only the newest unverified copy stays');
  await collection('future_table').doc('1').delete();
  clock.offset += 60 * 60 * 1000 + 1000;
  await award(1);
  assert.deepEqual((await store.list()).map(copy => copy.reason), ['changes', 'session-start']);

  // A damaged part is noticed.
  const [copy] = await store.list();
  await collection('snapshot_parts').doc(`${copy.id}~0`).delete();
  await assert.rejects(store.read(copy), /brakuje części/);
  // A missing database is reported and the application opens anyway.
  await firestoreLayout(firestore, `${rootId}-x`).root.set({ schemaVersion: 7 });
  await createSnapshots(firestore, { rootId: `${rootId}-x`, release: 'a' }).beforeRelease();
});

test('large data is split into parts and read back unchanged', async t => {
  const { db, rootId, store } = await application(t, 'parts');
  // Random text does not compress, unlike real data.
  const { randomBytes } = await import('node:crypto');
  await db.run(() => { for (let i = 0; i < 4; i++) db.prepare('INSERT INTO characters (user_id, name, class, level) VALUES (2, ?, ?, 1)').run(randomBytes(450_000).toString('base64'), 'Bard'); });
  await createSnapshots(firestore, { rootId, release: 'big' }).beforeRelease();
  const [copy] = await store.list();
  assert.ok(copy.parts > 1);
  const fresh = await createBackup(firestore, { projectId: 'demo-dnd-rnr', rootId });
  assert.equal((await store.read(copy)).sha256, fresh.sha256);
});

test('a new deployment makes a copy before it opens the database', async t => {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
  const { store, rootId, root } = await application(t, 'deploy');
  // Counts as data of an older version: the new one completes it while opening.
  const before = (await root.get()).get('revision');
  const environment = { FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify({ project_id: 'demo-dnd-rnr', client_email: 'test@demo-dnd-rnr.iam.gserviceaccount.com', private_key: privateKey }),
    VERCEL_ENV: 'preview', FIRESTORE_PREVIEW_ROOT: rootId, VERCEL_GIT_COMMIT_SHA: 'abc123' };
  Object.assign(process.env, environment);
  t.after(() => { for (const name of Object.keys(environment)) delete process.env[name]; });
  for (const instance of ['first', 'second']) {
    const { default: handler } = await import(`../../api/index.mjs?${instance}`), server = createServer(handler);
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    try { assert.equal((await fetch(`http://127.0.0.1:${server.address().port}/api/me`)).status, 401); }
    finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
  }
  const copies = await store.list();
  assert.deepEqual(copies.map(({ reason, release }) => [reason, release]), [['release', 'abc123']]);
  assert.equal((await store.read(copies[0])).meta.revision, before);
});

test('a copy from the cloud becomes an ordinary encrypted backup that restores in full', async t => {
  (await seedEmulator(firestore)).close();
  const main = createSnapshots(firestore, { release: 'v1' });
  await main.beforeRelease();
  const [copy] = await snapshotStore(firestore).list();
  const directory = join(folder, 'kopie'), keyFile = join(folder, 'klucz', 'backup.key');
  const run = (...args) => spawnSync(process.execPath, [fileURLToPath(new URL('../../scripts/ops/cloud-snapshots.mjs', import.meta.url)), `--dir=${directory}`, `--key=${keyFile}`, ...args], { encoding: 'utf8' });
  const listed = run();
  assert.equal(listed.status, 0, listed.stderr);
  assert.ok(listed.stdout.includes(copy.id) && listed.stdout.includes('nowa wersja aplikacji'));
  assert.notEqual(run('--pobierz=brak').status, 0);
  const saved = run(`--pobierz=${copy.id}`);
  assert.equal(saved.status, 0, saved.stderr);
  const [file] = readdirSync(directory), backup = decryptBackup(readFileSync(join(directory, file)), readKey(keyFile));
  assert.match(file, /-Z-CHMURY\.dndbak$/);
  // Automatic copies do not make the ordinary backup incomplete.
  assert.deepEqual((await createBackup(firestore, { projectId: 'demo-dnd-rnr' })).omissions, []);
  t.diagnostic('wiping the emulator for a restore rehearsal');
  assert.equal((await fetch(`http://${process.env.FIRESTORE_EMULATOR_HOST}/emulator/v1/projects/demo-dnd-rnr/databases/(default)/documents`, { method: 'DELETE' })).status, 200);
  assert.deepEqual((await rehearseRestore(firestore, backup)).counts, backup.counts);
});
