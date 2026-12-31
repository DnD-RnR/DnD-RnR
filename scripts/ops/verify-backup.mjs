import { readFileSync } from 'node:fs';
import { requireEmulator } from '../../server/firestore-target.mjs';
import { backupLocations, decryptBackup, newestBackup, readKey } from './backup-vault.mjs';

// Restores the newest backup into a throwaway emulator and compares every
// record. Prints only counts. Start it through "npm run db:backup:verify".
process.env.FIREBASE_PROJECT_ID = 'demo-dnd-rnr';
delete process.env.FIRESTORE_DATABASE_ID;
delete process.env.GOOGLE_APPLICATION_CREDENTIALS;
delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
requireEmulator();
const { connectFirestore } = await import('../../server/firestore.mjs');
const { rehearseRestore } = await import('../../server/backup-format.mjs');

const { directory, keyFile } = backupLocations();
const file = process.env.BACKUP_FILE || newestBackup(directory);
const firestore = connectFirestore();
try {
  const result = await rehearseRestore(firestore, decryptBackup(readFileSync(file), readKey(keyFile)));
  console.log(`Sprawdzono: ${file}`);
  console.log(`Kopia z ${result.createdAt}, rekordów: ${result.documents}, różnic po odtworzeniu: 0. Aplikacja otworzyła dane.`);
  console.log('Liczba rekordów:', result.counts);
  if (result.complete) console.log('Kopia jest KOMPLETNA (bez aktywnych logowań, pomijanych celowo).');
  else { console.error('Kopia jest NIEKOMPLETNA. Pominięto:', result.omissions); process.exitCode = 1; }
} finally { await firestore.terminate(); }
