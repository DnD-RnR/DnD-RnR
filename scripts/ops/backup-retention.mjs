import { existsSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateBackup } from '../../server/backup-format.mjs';
import { hydrate } from '../../server/firestore.mjs';
import { backupLocations, decryptBackup, readKey } from './backup-vault.mjs';

export const kept = 5;
// Every file made by the backup commands, also with a suffix such as PRZED-ZMIANA.
const anyBackup = /^firestore-(\d{4}-\d\d-\d\d)T(\d\d)-(\d\d)-(\d\d\.\d{3}Z).*\.dndbak$/;
const madeAt = name => Date.parse(name.replace(anyBackup, '$1T$2:$3:$4'));

// Why a file does not count as a good backup. The date and completeness come from
// the encrypted content, not from the name, which anybody can change.
function defectOf(file, name, key) {
  try {
    const backup = decryptBackup(readFileSync(file), key), rows = validateBackup(backup);
    if (backup.complete !== true) return 'jest niekompletna';
    if (!rows.users.length) return 'nie zawiera żadnego konta';
    if (Date.parse(backup.createdAt) !== madeAt(name)) return 'ma inną datę w nazwie niż w treści';
    // Opens the data the way the application does, including links between records.
    hydrate(rows).close();
  } catch (error) { return error.message; }
}

// Keeps the five newest backups that pass verification. Only older verified ones
// may be deleted; a file that fails never counts and is left for a person.
export function planRetention(directory, key) {
  const keep = [], remove = [], defective = [];
  const names = (existsSync(directory) ? readdirSync(directory) : []).filter(name => Number.isFinite(madeAt(name)));
  for (const name of names.sort((a, b) => madeAt(b) - madeAt(a))) {
    const defect = defectOf(join(directory, name), name, key);
    if (defect) defective.push({ name, defect });
    else (keep.length < kept ? keep : remove).push(name);
  }
  return { keep, remove, defective };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { directory, keyFile } = backupLocations();
  const { keep, remove, defective } = planRetention(directory, readKey(keyFile));
  console.log('Sprawdzone kopie, które zostają:', keep);
  if (defective.length) console.log('Pliki, które nie przeszły weryfikacji i też zostają:', defective);
  if (process.argv.includes('--usun')) {
    for (const name of remove) rmSync(join(directory, name));
    console.log('Usunięto:', remove);
  } else {
    console.log('Do usunięcia:', remove);
    if (remove.length) console.log('To tylko podgląd. Aby usunąć, dodaj argument --usun.');
  }
}
