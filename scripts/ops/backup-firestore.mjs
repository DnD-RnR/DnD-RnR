import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { connectFirestore } from '../../server/firestore.mjs';
import { createBackup } from './backup-format.mjs';

// Read-only for Firestore. The file contains private data and password hashes:
// "backups/" is ignored by git and must not be shared through the repository.
const firestore = connectFirestore();
try {
  const backup = await createBackup(firestore, { projectId: process.env.FIREBASE_PROJECT_ID });
  mkdirSync('backups', { recursive: true });
  const file = join('backups', `firestore-${backup.createdAt.replaceAll(':', '-')}.json`);
  writeFileSync(file, JSON.stringify(backup), { flag: 'wx', mode: 0o600 });
  console.log(`Zapisano kopię: ${file}`);
  console.log('Liczba rekordów:', backup.counts);
} finally { await firestore.terminate(); }
