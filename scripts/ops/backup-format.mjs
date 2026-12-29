import { createHash } from 'node:crypto';
import { resolveFirestoreTarget } from '../../server/firestore-target.mjs';
import { changesBetween, firestoreLayout, openFirestoreDatabase, readRows, rowId, tables } from '../../server/firestore.mjs';

const checksum = rows => createHash('sha256').update(JSON.stringify(rows)).digest('hex');

// Read-only, consistent snapshot. Login sessions are never copied.
export async function createBackup(firestore, { projectId, rootId = 'main' }) {
  const { root, collection } = firestoreLayout(firestore, rootId);
  const { meta, rows } = await firestore.runTransaction(async transaction => {
    const snapshot = await transaction.get(root);
    if (!snapshot.exists || snapshot.get('schemaVersion') !== 1) throw new Error('Nieznany format bazy. Nie utworzono kopii.');
    return { meta: { schemaVersion: 1, revision: snapshot.get('revision') }, rows: await readRows(transaction, collection) };
  }, { readOnly: true });
  rows.sessions = [];
  // A collection added by a newer version must not disappear from backups unnoticed.
  const unknownCollections = (await root.listCollections()).map(entry => entry.id).filter(id => !tables.includes(id));
  return { format: 'dnd-rnr-backup', version: 1, createdAt: new Date().toISOString(), projectId, rootId, meta, unknownCollections,
    counts: Object.fromEntries(tables.map(table => [table, rows[table].length])), sha256: checksum(rows), rows };
}

export function validateBackup(backup) {
  if (backup?.format !== 'dnd-rnr-backup' || backup.version !== 1 || backup.meta?.schemaVersion !== 1) throw new Error('To nie jest obsługiwana kopia danych.');
  if (!tables.every(table => Array.isArray(backup.rows?.[table]))) throw new Error('Kopia jest niekompletna.');
  if (checksum(backup.rows) !== backup.sha256) throw new Error('Suma kontrolna się nie zgadza. Plik jest uszkodzony lub zmieniony.');
  return backup;
}

// A backup holds real accounts, so it must never land where a deployment could
// open it: "preview-…" is refused everywhere and "main" outside the emulator.
// The application cannot open "restore-…" roots; they only serve comparisons.
export function assertRestoreDestination(rootId, mode) {
  if (mode === 'emulator' && rootId === 'main') return;
  if (!/^restore-[a-z0-9-]{1,55}$/.test(rootId ?? '')) {
    throw new Error('Kopię można odtworzyć tylko do przestrzeni „restore-…” albo do „main” w emulatorze. Niczego nie zapisano.');
  }
}

export function restoreLayout(firestore, rootId) {
  assertRestoreDestination(rootId, resolveFirestoreTarget().mode);
  const root = firestore.collection('dnd_rnr').doc(rootId);
  return { root, collection: table => root.collection(table) };
}

// Restores only into an empty root. The root document is written last, so an
// interrupted restore cannot be opened by the application.
export async function restoreBackup(firestore, backup, rootId) {
  const { root, collection } = restoreLayout(firestore, rootId);
  validateBackup(backup);
  if ((await root.get()).exists) throw new Error(`Miejsce docelowe „${rootId}” już istnieje. Niczego nie nadpisano.`);
  for (const table of tables) if (!(await collection(table).limit(1).get()).empty) throw new Error(`Kolekcja ${table} nie jest pusta. Niczego nie nadpisano.`);
  const documents = tables.flatMap(table => backup.rows[table].map(row => ({ ref: collection(table).doc(rowId(table, row)), row })));
  for (let index = 0; index < documents.length; index += 400) {
    const batch = firestore.batch();
    for (const { ref, row } of documents.slice(index, index + 400)) batch.create(ref, row);
    await batch.commit();
  }
  await root.create({ schemaVersion: 1, revision: backup.meta.revision + 1 });
  return documents.length;
}

// Emulator only (restoreBackup refuses "main" elsewhere): restore, compare
// every record with the backup, then open the data the way the application does.
export async function rehearseRestore(firestore, backup) {
  const documents = await restoreBackup(firestore, backup, 'main');
  const { collection } = restoreLayout(firestore, 'main');
  const restored = await firestore.runTransaction(transaction => readRows(transaction, collection), { readOnly: true });
  const differences = changesBetween(backup.rows, restored).length;
  if (differences) throw new Error(`Odtworzone dane różnią się od kopii. Liczba różnic: ${differences}.`);
  (await openFirestoreDatabase(firestore)).close();
  return { createdAt: backup.createdAt, documents, counts: backup.counts };
}
