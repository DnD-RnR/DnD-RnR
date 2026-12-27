import test, { after } from 'node:test';
import assert from 'node:assert/strict';

process.env.FIREBASE_PROJECT_ID = 'demo-dnd-rnr';
delete process.env.GOOGLE_APPLICATION_CREDENTIALS;
delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
const { connectFirestore, firestoreLayout, openFirestoreDatabase, readRows, changesBetween } = await import('../../server/firestore.mjs');
const { requireEmulator } = await import('../../server/firestore-target.mjs');
const { seedEmulator } = await import('../../scripts/local/seed.mjs');
const { createBackup, restoreBackup, validateBackup } = await import('../../scripts/ops/backup-format.mjs');

requireEmulator();
const firestore = connectFirestore();
after(() => firestore.terminate());

test('a backup restores every record into an empty root and the application opens it', async () => {
  const db = await seedEmulator(firestore);
  await db.run(() => db.prepare('INSERT INTO sessions (token, user_id, expires) VALUES (?, 1, ?)').run('synthetic', Date.now() + 1000));
  const backup = JSON.parse(JSON.stringify(await createBackup(firestore, { projectId: 'demo-dnd-rnr' })));
  assert.equal(backup.counts.users, 4);
  assert.deepEqual(backup.rows.sessions, []);
  const rootId = `preview-restore-${Date.now()}`;
  assert.ok(await restoreBackup(firestore, backup, rootId) > 100);
  const { collection } = firestoreLayout(firestore, rootId);
  const restored = await firestore.runTransaction(transaction => readRows(transaction, collection), { readOnly: true });
  assert.deepEqual(changesBetween(backup.rows, restored), []);
  const copy = await openFirestoreDatabase(firestore, rootId);
  assert.equal(await copy.run(() => copy.prepare('SELECT COUNT(*) AS count FROM characters').get().count), 2);
  await assert.rejects(restoreBackup(firestore, backup, rootId), /już istnieje/);
  copy.close(); db.close();
});

test('a modified or incomplete backup is refused', async () => {
  const backup = await createBackup(firestore, { projectId: 'demo-dnd-rnr' });
  assert.throws(() => validateBackup({ ...backup, rows: { ...backup.rows, users: [] } }), /Suma kontrolna/);
  assert.throws(() => validateBackup({ ...backup, rows: {} }), /niekompletna/);
  assert.throws(() => validateBackup({}), /nie jest obsługiwana/);
});
