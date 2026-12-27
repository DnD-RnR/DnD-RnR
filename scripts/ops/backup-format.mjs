import { createHash } from 'node:crypto';
import { firestoreLayout, readRows, rowId, tables } from '../../server/firestore.mjs';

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
  return { format: 'dnd-rnr-backup', version: 1, createdAt: new Date().toISOString(), projectId, rootId, meta,
    counts: Object.fromEntries(tables.map(table => [table, rows[table].length])), sha256: checksum(rows), rows };
}

export function validateBackup(backup) {
  if (backup?.format !== 'dnd-rnr-backup' || backup.version !== 1 || backup.meta?.schemaVersion !== 1) throw new Error('To nie jest obsługiwana kopia danych.');
  if (!tables.every(table => Array.isArray(backup.rows?.[table]))) throw new Error('Kopia jest niekompletna.');
  if (checksum(backup.rows) !== backup.sha256) throw new Error('Suma kontrolna się nie zgadza. Plik jest uszkodzony lub zmieniony.');
  return backup;
}

// Restores only into an empty root. The root document is written last, so an
// interrupted restore cannot be opened by the application.
export async function restoreBackup(firestore, backup, rootId) {
  validateBackup(backup);
  const { root, collection } = firestoreLayout(firestore, rootId);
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
