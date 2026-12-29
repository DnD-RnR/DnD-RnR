import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
const { otherAccess, writePrivateFile } = await import('../../scripts/ops/private-files.mjs');

requireEmulator();
const firestore = connectFirestore();
after(() => firestore.terminate());

test('a backup restores every record into an empty root and the application opens it', async () => {
  const db = await seedEmulator(firestore);
  await db.run(() => db.prepare('INSERT INTO sessions (token, user_id, expires) VALUES (?, 1, ?)').run('synthetic', Date.now() + 1000));
  // Login counters are temporary and deliberately left out of a complete backup.
  await firestore.doc('dnd_rnr/main/login_attempts/synthetic').set({ count: 1, until: 1 });
  const backup = JSON.parse(JSON.stringify(await createBackup(firestore, { projectId: 'demo-dnd-rnr' })));
  assert.equal(backup.counts.users, 4);
  assert.deepEqual(backup.rows.sessions, []);
  assert.deepEqual([backup.complete, backup.omissions], [true, []]);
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

test('data outside the application tables makes the backup incomplete', async () => {
  const root = firestore.collection('dnd_rnr').doc('main'), users = root.collection('users');
  const user = (await users.doc('1').get()).data();
  const cases = [
    [root.collection('future_table').doc('1'), { id: 1 }, /^kolekcja future_table$/],
    [firestore.collection('other_data').doc('1'), { id: 1 }, /^kolekcja główna other_data$/],
    [firestore.collection('dnd_rnr').doc('forgotten').collection('users').doc('1'), { id: 1 }, /^przestrzeń forgotten$/],
    [users.doc('misplaced'), user, /^users: rekordy z nietypowym identyfikatorem \(1\)$/],
    [users.doc('77'), { ...user, id: 77, name: new Date() }, /^users: rekordy z wartościami.*\(1\)$/],
  ];
  for (const [ref, data, expected] of cases) {
    await ref.set(data);
    try {
      const backup = await createBackup(firestore, { projectId: 'demo-dnd-rnr' });
      assert.equal(backup.complete, false);
      assert.equal(backup.omissions.length, 1, String(backup.omissions));
      assert.match(backup.omissions[0], expected);
    } finally { await ref.delete(); }
  }
  const meta = (await root.get()).data();
  await root.set({ ...meta, settings: { a: 1 } });
  try { assert.deepEqual((await createBackup(firestore, { projectId: 'demo-dnd-rnr' })).omissions, ['pole settings dokumentu głównego']); }
  finally { await root.set(meta); }
  const preview = firestore.collection('dnd_rnr').doc('preview-team');
  await preview.set({ schemaVersion: 1 });
  try {
    const backup = await createBackup(firestore, { projectId: 'demo-dnd-rnr' });
    assert.equal(backup.complete, true);
    assert.ok(backup.otherSpaces.includes('preview-team'));
  } finally { await preview.delete(); }
});

test('when completeness cannot be checked, the data is kept but not marked complete', async () => {
  const failing = new Proxy(firestore, { get: (target, key) => key === 'listCollections' ? async () => { throw new Error('denied'); }
    : typeof target[key] === 'function' ? target[key].bind(target) : target[key] });
  const backup = await createBackup(failing, { projectId: 'demo-dnd-rnr' });
  assert.equal(backup.complete, false);
  assert.deepEqual(backup.omissions, ['nie udało się sprawdzić: kolekcje główne']);
  assert.equal(backup.counts.users, 4);
});

test('the key is readable only by the current account and a shared key is refused', () => {
  const home = mkdtempSync(join(tmpdir(), 'dnd-rnr-'));
  try {
    const { keyFile } = backupLocations([], home);
    readOrCreateKey(keyFile);
    assert.deepEqual(otherAccess(keyFile), []);
    assert.deepEqual(otherAccess(join(home, '.dnd-rnr')), []);
    if (process.platform === 'win32') execFileSync('icacls', [keyFile, '/grant', '*S-1-1-0:R']);
    else chmodSync(keyFile, 0o644);
    assert.throws(() => readOrCreateKey(keyFile), /mają dostęp także inne konta/);
    const file = join(home, 'existing');
    writeFileSync(file, 'keep');
    assert.throws(() => writePrivateFile(file, 'replace'), /EEXIST/);
    assert.equal(readFileSync(file, 'utf8'), 'keep');
    assert.equal(existsSync(join(home, 'missing')), false);
  } finally { rmSync(home, { recursive: true, force: true }); }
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
