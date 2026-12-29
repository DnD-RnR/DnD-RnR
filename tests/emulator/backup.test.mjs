import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

process.env.FIREBASE_PROJECT_ID = 'demo-dnd-rnr';
delete process.env.GOOGLE_APPLICATION_CREDENTIALS;
delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
const { connectFirestore, openFirestoreDatabase, readRows, changesBetween } = await import('../../server/firestore.mjs');
const { requireEmulator } = await import('../../server/firestore-target.mjs');
const { seedEmulator } = await import('../../scripts/local/seed.mjs');
const { assertRestoreDestination, createBackup, rehearseRestore, restoreBackup, restoreLayout, validateBackup } = await import('../../scripts/ops/backup-format.mjs');
const { backupLocations, decryptBackup, encryptBackup, newestBackup, readOrCreateKey } = await import('../../scripts/ops/backup-vault.mjs');

requireEmulator();
const firestore = connectFirestore();
after(() => firestore.terminate());

test('a backup restores every record into an empty root and the application opens it', async () => {
  const db = await seedEmulator(firestore);
  await db.run(() => db.prepare('INSERT INTO sessions (token, user_id, expires) VALUES (?, 1, ?)').run('synthetic', Date.now() + 1000));
  const backup = JSON.parse(JSON.stringify(await createBackup(firestore, { projectId: 'demo-dnd-rnr' })));
  assert.equal(backup.counts.users, 4);
  assert.deepEqual(backup.rows.sessions, []);
  assert.deepEqual(backup.unknownCollections, []);
  const rootId = `restore-test-${Date.now()}`;
  assert.ok(await restoreBackup(firestore, backup, rootId) > 100);
  const { collection } = restoreLayout(firestore, rootId);
  const restored = await firestore.runTransaction(transaction => readRows(transaction, collection), { readOnly: true });
  assert.deepEqual(changesBetween(backup.rows, restored), []);
  await assert.rejects(openFirestoreDatabase(firestore, rootId), /Invalid Firestore preview root/);
  await assert.rejects(restoreBackup(firestore, backup, rootId), /już istnieje/);
  await assert.rejects(restoreBackup(firestore, backup, 'main'), /już istnieje/);

  // Disaster drill: wipe the emulator, restore "main" and open the application.
  db.close();
  const wiped = await fetch(`http://${process.env.FIRESTORE_EMULATOR_HOST}/emulator/v1/projects/demo-dnd-rnr/databases/(default)/documents`, { method: 'DELETE' });
  assert.equal(wiped.status, 200);
  assert.equal((await rehearseRestore(firestore, backup)).counts.users, 4);
  const copy = await openFirestoreDatabase(firestore);
  assert.equal(await copy.run(() => copy.prepare('SELECT COUNT(*) AS count FROM characters').get().count), 2);
  copy.close();
});

test('a backup never reaches a root that a deployment can open', async () => {
  const backup = await createBackup(firestore, { projectId: 'demo-dnd-rnr' });
  const before = (await firestore.collection('dnd_rnr').listDocuments()).length;
  for (const rootId of ['preview-team', 'preview-restore', 'restore-', 'restore-a/b', 'other', undefined]) {
    await assert.rejects(restoreBackup(firestore, backup, rootId), /Niczego nie zapisano/);
    assert.throws(() => assertRestoreDestination(rootId, 'cloud'), /Niczego nie zapisano/);
  }
  assert.throws(() => assertRestoreDestination('main', 'cloud'), /Niczego nie zapisano/);
  assert.doesNotThrow(() => assertRestoreDestination('restore-2026-12-27', 'cloud'));
  assert.equal((await firestore.collection('dnd_rnr').listDocuments()).length, before);
});

test('a modified or incomplete backup is refused', async () => {
  const backup = await createBackup(firestore, { projectId: 'demo-dnd-rnr' });
  assert.throws(() => validateBackup({ ...backup, rows: { ...backup.rows, users: [] } }), /Suma kontrolna/);
  assert.throws(() => validateBackup({ ...backup, rows: {} }), /niekompletna/);
  assert.throws(() => validateBackup({}), /nie jest obsługiwana/);
});

test('a collection unknown to the application is reported', async () => {
  const stray = firestore.collection('dnd_rnr').doc('main').collection('future_table').doc('1');
  await stray.set({ id: 1 });
  try { assert.deepEqual((await createBackup(firestore, { projectId: 'demo-dnd-rnr' })).unknownCollections, ['future_table']); }
  finally { await stray.delete(); }
});

test('backup files are encrypted, authenticated and kept outside the repository', async () => {
  const home = mkdtempSync(join(tmpdir(), 'dnd-rnr-'));
  try {
    const { directory, keyFile } = backupLocations([], home);
    const { key, created } = readOrCreateKey(keyFile);
    assert.equal(created, true);
    assert.deepEqual(readOrCreateKey(keyFile), { key, created: false });
    const backup = JSON.parse(JSON.stringify(await createBackup(firestore, { projectId: 'demo-dnd-rnr' })));
    const content = encryptBackup(backup, key);
    assert.equal(content.includes('test-gracz1'), false);
    assert.deepEqual(decryptBackup(content, key), backup);
    const changed = Buffer.from(content); changed[changed.length - 1] ^= 1;
    assert.throws(() => decryptBackup(changed, key), /zły klucz albo uszkodzony/);
    assert.throws(() => decryptBackup(content, Buffer.alloc(32)), /zły klucz albo uszkodzony/);
    assert.throws(() => newestBackup(directory), /Brak kopii/);
    writeFileSync(join(home, 'firestore-1.dndbak'), content); writeFileSync(join(home, 'firestore-2.dndbak'), content);
    assert.equal(newestBackup(home), join(home, 'firestore-2.dndbak'));
    assert.deepEqual(decryptBackup(readFileSync(newestBackup(home)), key), backup);
    const repository = fileURLToPath(new URL('../../', import.meta.url));
    assert.throws(() => backupLocations([`--dir=${join(repository, 'backups')}`], home), /poza repozytorium/);
    assert.throws(() => backupLocations([`--key=${join(directory, 'backup.key')}`], home), /nie może leżeć w katalogu z kopiami/);
  } finally { rmSync(home, { recursive: true, force: true }); }
});
