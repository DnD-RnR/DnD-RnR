import { readFileSync } from 'node:fs';
import { connectFirestore } from '../../server/firestore.mjs';
import { resolveFirestoreTarget } from '../../server/firestore-target.mjs';
import { restoreBackup } from './backup-format.mjs';

// The production root "main" is never a valid destination in the cloud.
const [file, rootId] = process.argv.slice(2).filter(argument => !argument.startsWith('--'));
if (!file || !rootId) throw new Error('Użycie: node scripts/ops/restore-firestore.mjs <plik kopii> <main w emulatorze | preview-nazwa>');
if (resolveFirestoreTarget().mode === 'cloud' && !rootId.startsWith('preview-')) {
  throw new Error('W chmurze można odtwarzać tylko do pustej przestrzeni „preview-…”.');
}
const firestore = connectFirestore();
try {
  const count = await restoreBackup(firestore, JSON.parse(readFileSync(file, 'utf8')), rootId);
  console.log(`Odtworzono ${count} rekordów do „${rootId}”.`);
} finally { await firestore.terminate(); }
