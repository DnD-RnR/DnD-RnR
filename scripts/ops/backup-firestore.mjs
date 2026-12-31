import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { connectFirestore } from '../../server/firestore.mjs';
import { createBackup, validateBackup } from '../../server/backup-format.mjs';
import { backupLocations, decryptBackup, encryptBackup, readOrCreateKey } from './backup-vault.mjs';
import { ensureDirectory, writePrivateFile } from './private-files.mjs';

// Read-only for Firestore. Nothing is written to disk unencrypted. The key and
// its permissions are ready before the database is contacted.
const { directory, keyFile } = backupLocations();
const { key, created } = readOrCreateKey(keyFile);
ensureDirectory(directory);
console.log(`Klucz${created ? ' (nowy)' : ''}, dostępny tylko dla Twojego konta: ${keyFile}`);
if (created) console.log('Zapisz klucz także w menedżerze haseł. Bez niego kopii nie da się odczytać.');
const firestore = connectFirestore();
try {
  const backup = await createBackup(firestore, { projectId: process.env.FIREBASE_PROJECT_ID });
  const label = `${process.argv.includes('--przed-zmiana') ? '-PRZED-ZMIANA' : ''}${backup.complete ? '' : '-NIEKOMPLETNA'}`;
  const file = join(directory, `firestore-${backup.createdAt.replaceAll(':', '-')}${label}.dndbak`);
  writePrivateFile(file, encryptBackup(backup, key));
  validateBackup(decryptBackup(readFileSync(file), key));
  console.log(`Zapisano i odczytano ponownie zaszyfrowaną kopię: ${file}`);
  console.log('Liczba rekordów:', backup.counts);
  console.log('Celowo pominięto aktywne logowania i liczniki prób (sessions, login_attempts).');
  if (backup.otherSpaces.length) console.log('Poza zakresem kopii, przestrzenie podglądów i porównań:', backup.otherSpaces);
  if (backup.complete) console.log('Kopia jest KOMPLETNA: obejmuje wszystkie dane aplikacji.');
  else { console.error('Kopia jest NIEKOMPLETNA. Pominięto:', backup.omissions); process.exitCode = 1; }
} finally { await firestore.terminate(); }
