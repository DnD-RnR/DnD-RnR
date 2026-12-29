import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { unpackRelease } from './old-release.mjs';

// Backups made before stage 2 must stay usable. The backup here is made and
// encrypted by the real code of stage 1. Such files keep that format, so this
// commit does not change after a deployment.
const stage1 = '40ec3aac80618bb56f7cc7f707071d7cce9cbee4';
process.env.FIREBASE_PROJECT_ID = 'demo-dnd-rnr';
delete process.env.GOOGLE_APPLICATION_CREDENTIALS;
delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
const { changesBetween, connectFirestore, openFirestoreDatabase, readRows, tables, tablesAddedLater } = await import('../../server/firestore.mjs');
const { requireEmulator } = await import('../../server/firestore-target.mjs');
const { createApp } = await import('../../server/index.mjs');
const { rehearseRestore, restoreBackup, restoreLayout, validateBackup } = await import('../../scripts/ops/backup-format.mjs');
const { decryptBackup, readOrCreateKey } = await import('../../scripts/ops/backup-vault.mjs');

requireEmulator();
const firestore = connectFirestore();
const release = unpackRelease(stage1, 'backup');
const home = mkdtempSync(join(tmpdir(), 'dnd-rnr-'));
after(async () => { release.remove(); rmSync(home, { recursive: true, force: true }); await firestore.terminate(); });
const old = { ...await release.load('server/firestore.mjs'), ...await release.load('scripts/local/seed.mjs'), ...await release.load('scripts/ops/backup-format.mjs'), ...await release.load('scripts/ops/backup-vault.mjs') };

const wipe = async () => assert.equal((await fetch(`http://${process.env.FIRESTORE_EMULATOR_HOST}/emulator/v1/projects/demo-dnd-rnr/databases/(default)/documents`, { method: 'DELETE' })).status, 200);
const restoredRows = rootId => firestore.runTransaction(transaction => readRows(transaction, restoreLayout(firestore, rootId).collection), { readOnly: true });

await wipe();
(await old.seedEmulator(firestore)).close();
const keyFile = join(home, 'backup.key'), file = join(home, 'firestore-old.dndbak');
const { key } = readOrCreateKey(keyFile);
writeFileSync(file, old.encryptBackup(await old.createBackup(firestore, { projectId: 'demo-dnd-rnr' }), key));
const backup = decryptBackup(readFileSync(file), key);
const oldTables = tables.filter(table => !tablesAddedLater.includes(table));

test('a backup made by stage 1 is restored in full and the application uses it', async () => {
  assert.deepEqual(Object.keys(backup.rows).sort(), [...oldTables].sort());
  assert.ok(tablesAddedLater.length && backup.complete && backup.counts.users === 4);
  const untouched = structuredClone(backup), rootId = `restore-old-${Date.now()}`;
  const total = Object.values(backup.rows).flat().length;
  assert.equal(await restoreBackup(firestore, backup, rootId), total);
  const expected = { ...Object.fromEntries(tablesAddedLater.map(table => [table, []])), ...backup.rows };
  assert.deepEqual(changesBetween(expected, await restoredRows(rootId)), []);

  await wipe();
  const result = await rehearseRestore(firestore, backup);
  assert.deepEqual([result.documents, result.complete, result.counts], [total, true, backup.counts]);
  assert.deepEqual(backup, untouched);

  // Existing passwords work and data can be written also to the added tables.
  const db = await openFirestoreDatabase(firestore), origin = 'http://127.0.0.1:5173', app = createApp(db, origin);
  await new Promise(resolve => app.listen(0, '127.0.0.1', resolve));
  try {
    const request = async (path, cookie = '', body) => {
      const response = await fetch(`http://127.0.0.1:${app.address().port}/api${path}`, { headers: { Cookie: cookie, Origin: origin, ...(body && { 'Content-Type': 'application/json' }) }, ...(body && { method: 'POST', body: JSON.stringify(body) }) });
      return { status: response.status, data: await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0] };
    };
    const login = username => request('/login', '', { username, password: old.localPassword });
    assert.equal((await request('/characters', (await login('test-gracz1')).cookie)).data.characters.length, 1);
    assert.equal((await request('/admin/players', (await login('test-admin')).cookie, { username: 'nowa', name: 'Nowa', password: 'od-administratora' })).status, 201);
    const fresh = await request('/login', '', { username: 'nowa', password: 'od-administratora' });
    assert.equal(fresh.data.user.mustChangePassword, true);
  } finally { app.closeAllConnections(); await new Promise(resolve => app.close(resolve)); db.close(); }
});

test('the verification command accepts the encrypted file of stage 1', async () => {
  await wipe();
  const script = fileURLToPath(new URL('../../scripts/ops/verify-backup.mjs', import.meta.url));
  const output = execFileSync(process.execPath, [script, `--key=${keyFile}`], { encoding: 'utf8', env: { ...process.env, BACKUP_FILE: file } });
  assert.match(output, /różnic po odtworzeniu: 0/);
  assert.match(output, /KOMPLETNA/);
});

test('an old backup is still refused when it was changed or lacks data', async () => {
  await wipe();
  const without = table => { const rows = { ...backup.rows }; delete rows[table]; return rows; };
  const added = tablesAddedLater[0];
  const cases = [
    [{ ...backup, rows: { ...backup.rows, users: backup.rows.users.slice(1) } }, /Suma kontrolna/],
    [{ ...backup, rows: { ...backup.rows, [added]: [] } }, /Suma kontrolna/],
    [{ ...backup, sha256: undefined }, /Suma kontrolna/],
    ...oldTables.map(table => [{ ...backup, rows: without(table) }, /niekompletna/]),
    // A backup that lists the added table must also contain it.
    [{ ...backup, counts: { ...backup.counts, [added]: 0 } }, /niekompletna/],
  ];
  for (const [changed, expected] of cases) {
    assert.throws(() => validateBackup(changed), expected);
    await assert.rejects(rehearseRestore(firestore, changed), expected);
    await assert.rejects(restoreBackup(firestore, changed, 'main'), expected);
  }
  assert.equal((await firestore.collection('dnd_rnr').listDocuments()).length, 0);
});
