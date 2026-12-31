import { join } from 'node:path';
import { validateBackup } from '../../server/backup-format.mjs';
import { connectFirestore } from '../../server/firestore.mjs';
import { snapshotStore } from '../../server/snapshots.mjs';
import { backupLocations, encryptBackup, readOrCreateKey } from './backup-vault.mjs';
import { ensureDirectory, writePrivateFile } from './private-files.mjs';

// Read-only for Firestore. Lists the automatic copies, or saves one of them as an
// encrypted file that the other backup commands understand.
const reasons = { 'session-start': 'początek sesji', 'session-end': 'koniec sesji', release: 'nowa wersja aplikacji', changes: 'zmiany między sesjami' };
const wanted = process.argv.find(argument => argument.startsWith('--pobierz='))?.slice(10);
const firestore = connectFirestore();
try {
  const store = snapshotStore(firestore), copies = await store.list();
  if (!wanted) {
    console.log(copies.length ? 'Sprawdzone kopie w chmurze:' : 'W chmurze nie ma jeszcze żadnej sprawdzonej kopii.');
    for (const { id, reason, checkedAt } of copies) console.log(`${id}  ${reasons[reason] ?? reason}, aktualna co najmniej do ${new Date(checkedAt).toISOString()}`);
  } else {
    const copy = copies.find(({ id }) => id === wanted);
    if (!copy) throw new Error('Nie ma takiej kopii. Uruchom polecenie bez argumentu --pobierz, aby zobaczyć listę.');
    const { directory, keyFile } = backupLocations();
    const { key } = readOrCreateKey(keyFile);
    const backup = await store.read(copy);
    validateBackup(backup);
    ensureDirectory(directory);
    const file = join(directory, `firestore-${backup.createdAt.replaceAll(':', '-')}-Z-CHMURY.dndbak`);
    writePrivateFile(file, encryptBackup(backup, key));
    console.log(`Zapisano zaszyfrowaną kopię: ${file}`);
  }
} finally { await firestore.terminate(); }
