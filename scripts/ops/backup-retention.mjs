import { existsSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hydrate } from '../../server/firestore.mjs';
import { validateBackup } from './backup-format.mjs';
import { backupLocations, decryptBackup, readKey } from './backup-vault.mjs';

const dayMs = 24 * 60 * 60 * 1000;
// Only ordinary complete backups are ever deleted. Incomplete ones and those made before a data
// change have a suffix and are left for a person to decide.
const ordinary = /^firestore-(\d{4}-\d\d-\d\d)T(\d\d)-(\d\d)-(\d\d\.\d{3}Z)\.dndbak$/;
const timeOf = name => Date.parse(name.replace(ordinary, '$1T$2:$3:$4'));
const day = time => Math.floor(time / dayMs);
// 1 January 1970 was a Thursday, so weeks start on Monday.
const week = time => Math.floor((day(time) + 3) / 7);

// Keeps the newest backup of each of the last 7 days and 4 weeks that have one.
// Counting existing backups, not the calendar, protects old ones after a break.
export function planRetention(names, { days = 7, weeks = 4 } = {}) {
  const backups = names.filter(name => Number.isFinite(timeOf(name))).sort().reverse();
  const keep = new Set();
  for (const [period, count] of [[day, days], [week, weeks]]) {
    const seen = new Set();
    for (const name of backups) {
      const key = period(timeOf(name));
      if (seen.has(key) || seen.size >= count) continue;
      seen.add(key); keep.add(name);
    }
  }
  return { keep: backups.filter(name => keep.has(name)), remove: backups.filter(name => !keep.has(name)) };
}

// Every file made by the backup command, also with a suffix such as NIEKOMPLETNA.
const anyBackup = /^firestore-(\d{4}-\d\d-\d\d)T(\d\d)-(\d\d)-(\d\d\.\d{3}Z).*\.dndbak$/;
const madeAt = name => Date.parse(name.replace(anyBackup, '$1T$2:$3:$4'));
const maxAgeMs = 36 * 60 * 60 * 1000;

// Reasons not to delete anything. The date and completeness come from the
// encrypted content, not only from the name, which anybody can change.
export function deletionObstacles(directory, readBackupKey, now = Date.now()) {
  const newest = (existsSync(directory) ? readdirSync(directory) : []).filter(name => Number.isFinite(madeAt(name))).sort((a, b) => madeAt(a) - madeAt(b)).at(-1);
  if (!newest) return ['nie ma żadnej kopii'];
  let backup, rows;
  try {
    backup = decryptBackup(readFileSync(join(directory, newest)), readBackupKey());
    rows = validateBackup(backup);
    // Opens the data the way the application does, including links between records.
    hydrate(rows).close();
  } catch (error) { return [`najnowsza kopia nie przechodzi weryfikacji (${newest}): ${error.message}`]; }
  const created = Date.parse(backup.createdAt), obstacles = [];
  if (backup.complete !== true || /NIEKOMPLETNA/.test(newest)) obstacles.push(`najnowsza kopia jest niekompletna: ${newest}`);
  if (!rows.users.length) obstacles.push(`najnowsza kopia nie zawiera żadnego konta: ${newest}`);
  if (!(now - created <= maxAgeMs)) obstacles.push(`najnowsza kopia ma ponad 36 godzin: ${newest}`);
  if (created > now + 5 * 60 * 1000) obstacles.push(`najnowsza kopia ma datę z przyszłości: ${newest}`);
  if (created !== madeAt(newest)) obstacles.push(`nazwa najnowszej kopii nie zgadza się z jej datą: ${newest}`);
  return obstacles;
}

export function applyRetention(directory, readBackupKey, now = Date.now()) {
  const obstacles = deletionObstacles(directory, readBackupKey, now);
  if (obstacles.length) throw new Error(`Niczego nie usunięto: ${obstacles.join('; ')}.`);
  const { remove } = planRetention(readdirSync(directory));
  for (const name of remove) rmSync(join(directory, name));
  return remove;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { directory, keyFile } = backupLocations();
  const key = () => readKey(keyFile);
  if (process.argv.includes('--usun')) {
    try { console.log(`Usunięto kopii: ${applyRetention(directory, key).length}.`); }
    catch (error) { console.error(error.message); process.exitCode = 1; }
  } else {
    const { keep, remove } = planRetention(existsSync(directory) ? readdirSync(directory) : []);
    const obstacles = deletionObstacles(directory, key);
    console.log('Zostają:', keep);
    console.log('Do usunięcia:', remove);
    if (obstacles.length) { console.error(`Usuwanie jest zablokowane: ${obstacles.join('; ')}.`); process.exitCode = 1; }
    else console.log('To tylko podgląd. Aby usunąć, dodaj argument --usun.');
  }
}
