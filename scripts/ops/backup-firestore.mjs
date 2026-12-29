import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { connectFirestore } from '../../server/firestore.mjs';
import { createBackup, validateBackup } from './backup-format.mjs';
import { backupLocations, decryptBackup, encryptBackup, readOrCreateKey } from './backup-vault.mjs';

// Read-only for Firestore. Nothing is written to disk unencrypted.
const { directory, keyFile } = backupLocations();
const firestore = connectFirestore();
try {
  const backup = await createBackup(firestore, { projectId: process.env.FIREBASE_PROJECT_ID });
  const { key, created } = readOrCreateKey(keyFile);
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const file = join(directory, `firestore-${backup.createdAt.replaceAll(':', '-')}.dndbak`);
  writeFileSync(file, encryptBackup(backup, key), { flag: 'wx', mode: 0o600 });
  validateBackup(decryptBackup(readFileSync(file), key));
  console.log(`Zapisano i odczytano ponownie zaszyfrowaną kopię: ${file}`);
  console.log(`Klucz${created ? ' (nowy)' : ''}: ${keyFile}`);
  if (created) console.log('Zapisz klucz także w menedżerze haseł. Bez niego kopii nie da się odczytać.');
  console.log('Liczba rekordów:', backup.counts);
  if (backup.unknownCollections.length) console.warn('UWAGA: kopia nie obejmuje nieznanych kolekcji:', backup.unknownCollections);
} finally { await firestore.terminate(); }
