import { readFileSync } from 'node:fs';
import { connectFirestore } from '../../server/firestore.mjs';
import { resolveFirestoreTarget } from '../../server/firestore-target.mjs';
import { assertRestoreDestination, restoreBackup } from './backup-format.mjs';

// Neither production ("main") nor previews ("preview-…") can receive a backup in the cloud.
const [file, rootId] = process.argv.slice(2).filter(argument => !argument.startsWith('--'));
if (!file || !rootId) throw new Error('Użycie: node scripts/ops/restore-firestore.mjs <plik kopii> <main w emulatorze | restore-nazwa>');
assertRestoreDestination(rootId, resolveFirestoreTarget().mode);
const firestore = connectFirestore();
try {
  const count = await restoreBackup(firestore, JSON.parse(readFileSync(file, 'utf8')), rootId);
  console.log(`Odtworzono ${count} rekordów do „${rootId}”.`);
} finally { await firestore.terminate(); }
