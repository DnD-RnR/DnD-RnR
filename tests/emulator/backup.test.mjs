import test, { after } from 'node:test';
import assert from 'node:assert/strict';

process.env.FIREBASE_PROJECT_ID = 'demo-dnd-rnr';
delete process.env.GOOGLE_APPLICATION_CREDENTIALS;
delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
const { connectFirestore, openFirestoreDatabase, readRows, changesBetween } = await import('../../server/firestore.mjs');
const { requireEmulator } = await import('../../server/firestore-target.mjs');
const { seedEmulator } = await import('../../scripts/local/seed.mjs');
const { assertRestoreDestination, createBackup, restoreBackup, restoreLayout, validateBackup } = await import('../../scripts/ops/backup-format.mjs');

requireEmulator();
const firestore = connectFirestore();
after(() => firestore.terminate());

test('a backup restores every record into an empty root and the application opens it', async () => {
  const db = await seedEmulator(firestore);
  await db.run(() => db.prepare('INSERT INTO sessions (token, user_id, expires) VALUES (?, 1, ?)').run('synthetic', Date.now() + 1000));
  const backup = JSON.parse(JSON.stringify(await createBackup(firestore, { projectId: 'demo-dnd-rnr' })));
  assert.equal(backup.counts.users, 4);
  assert.deepEqual(backup.rows.sessions, []);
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
  await restoreBackup(firestore, backup, 'main');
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
