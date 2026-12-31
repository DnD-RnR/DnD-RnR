import { createHash } from 'node:crypto';
import { resolveFirestoreTarget } from './firestore-target.mjs';
import { attemptsCollection } from './login-limits.mjs';
import { changesBetween, firestoreLayout, openFirestoreDatabase, readRows, rowId, tables, tablesAddedLater } from './firestore.mjs';

const checksum = rows => createHash('sha256').update(JSON.stringify(rows)).digest('hex');

// Fields the application itself keeps in the root document. All but the first two
// are derived and rebuilt by the application.
const rootFields = ['schemaVersion', 'revision', 'trackedRevision', 'tableRevisions', 'syncToken', 'syncTokenRevision', 'migratedAt', 'counts'];

// Automatic copies, see snapshots.mjs. A backup does not contain other backups.
export const snapshotCollections = ['snapshots', 'snapshot_parts'];
const outsideBackup = [attemptsCollection, ...snapshotCollections];

// JSON would silently change dates, bytes, references and NaN.
function plain(value) {
  if (value === null || ['string', 'boolean'].includes(typeof value)) return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (Array.isArray(value)) return value.every(plain);
  return typeof value === 'object' && [Object.prototype, null].includes(Object.getPrototypeOf(value)) && Object.values(value).every(plain);
}

// Names data that the application's own tables do not cover.
async function dataOutsideTables(firestore, root) {
  const omissions = [], otherSpaces = [];
  const inspect = async (label, list) => {
    try { await list(); } catch { omissions.push(`nie udało się sprawdzić: ${label}`); }
  };
  await Promise.all([
    inspect('kolekcje główne', async () => {
      for (const { id } of await firestore.listCollections()) if (id !== root.parent.id) omissions.push(`kolekcja główna ${id}`);
    }),
    inspect('przestrzenie danych', async () => {
      for (const { id } of await root.parent.listDocuments()) {
        if (id === root.id) continue;
        if (id === 'main' || /^(preview|restore)-/.test(id)) otherSpaces.push(id);
        else omissions.push(`przestrzeń ${id}`);
      }
    }),
    inspect('kolekcje aplikacji', async () => {
      for (const { id } of await root.listCollections()) if (!tables.includes(id) && !outsideBackup.includes(id)) omissions.push(`kolekcja ${id}`);
    }),
  ]);
  return { omissions, otherSpaces };
}

// Read-only, consistent snapshot. Login sessions and attempts are never copied; anything else
// left out is listed in "omissions" and the backup is not complete.
export async function createBackup(firestore, { projectId, rootId = 'main' }) {
  const { root, collection } = firestoreLayout(firestore, rootId);
  const { meta, rows, omissions: snapshotOmissions } = await firestore.runTransaction(async transaction => {
    const snapshot = await transaction.get(root);
    if (!snapshot.exists || snapshot.get('schemaVersion') !== 1) throw new Error('Nieznany format bazy. Nie utworzono kopii.');
    const omissions = Object.keys(snapshot.data()).filter(field => !rootFields.includes(field)).map(field => `pole ${field} dokumentu głównego`);
    const rows = Object.fromEntries(await Promise.all(tables.map(async table => {
      const { docs } = await transaction.get(collection(table));
      if (table === 'sessions') return [table, []];
      const misplaced = docs.filter(doc => doc.id !== rowId(table, doc.data())).length;
      const converted = docs.filter(doc => !plain(doc.data())).length;
      if (misplaced) omissions.push(`${table}: rekordy z nietypowym identyfikatorem (${misplaced})`);
      if (converted) omissions.push(`${table}: rekordy z wartościami, których kopia nie zachowuje (${converted})`);
      return [table, docs.map(doc => doc.data())];
    })));
    return { meta: { schemaVersion: 1, revision: snapshot.get('revision') }, rows, omissions };
  }, { readOnly: true });
  const outside = await dataOutsideTables(firestore, root);
  const omissions = [...snapshotOmissions, ...outside.omissions].sort();
  return { format: 'dnd-rnr-backup', version: 1, createdAt: new Date().toISOString(), projectId, rootId, meta,
    complete: omissions.length === 0, omissions, otherSpaces: outside.otherSpaces.sort(),
    counts: Object.fromEntries(tables.map(table => [table, rows[table].length])), sha256: checksum(rows), rows };
}

// Checks the backup exactly as it was made and returns the rows of all current
// tables. The checksum covers only the original rows, so keep passing on the
// original backup, never one with these rows.
export function validateBackup(backup) {
  if (backup?.format !== 'dnd-rnr-backup' || backup.version !== 1 || backup.meta?.schemaVersion !== 1) throw new Error('To nie jest obsługiwana kopia danych.');
  // A table may be missing only when the backup was made before it existed. Then
  // the list of counts does not name it either.
  const older = table => tablesAddedLater.includes(table) && backup.rows?.[table] === undefined && backup.counts?.[table] === undefined;
  if (!tables.every(table => Array.isArray(backup.rows?.[table]) || older(table))) throw new Error('Kopia jest niekompletna.');
  if (checksum(backup.rows) !== backup.sha256) throw new Error('Suma kontrolna się nie zgadza. Plik jest uszkodzony lub zmieniony.');
  return Object.fromEntries(tables.map(table => [table, backup.rows[table] ?? []]));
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
  const rows = validateBackup(backup);
  if ((await root.get()).exists) throw new Error(`Miejsce docelowe „${rootId}” już istnieje. Niczego nie nadpisano.`);
  for (const table of tables) if (!(await collection(table).limit(1).get()).empty) throw new Error(`Kolekcja ${table} nie jest pusta. Niczego nie nadpisano.`);
  const documents = tables.flatMap(table => rows[table].map(row => ({ ref: collection(table).doc(rowId(table, row)), row })));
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
  const rows = validateBackup(backup);
  const documents = await restoreBackup(firestore, backup, 'main');
  const { collection } = restoreLayout(firestore, 'main');
  const restored = await firestore.runTransaction(transaction => readRows(transaction, collection), { readOnly: true });
  const differences = changesBetween(rows, restored).length;
  if (differences) throw new Error(`Odtworzone dane różnią się od kopii. Liczba różnic: ${differences}.`);
  (await openFirestoreDatabase(firestore)).close();
  return { createdAt: backup.createdAt, documents, counts: backup.counts, complete: backup.complete === true, omissions: backup.omissions ?? [] };
}
