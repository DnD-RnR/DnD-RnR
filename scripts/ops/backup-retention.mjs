import { existsSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateBackup } from './backup-format.mjs';
import { backupLocations, decryptBackup, readKey } from './backup-vault.mjs';

const dayMs = 24 * 60 * 60 * 1000;
// Only ordinary complete backups. Incomplete ones and those made before a data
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
  return { keep: backups.filter(name => keep.has(name)), remove: backups.filter(name => !keep.has(name)), newest: backups[0] };
}

// Nothing is deleted until the newest backup has been decrypted and verified.
export function applyRetention(directory, plan, readBackupKey) {
  if (!plan.remove.length) return;
  validateBackup(decryptBackup(readFileSync(join(directory, plan.newest)), readBackupKey()));
  for (const name of plan.remove) rmSync(join(directory, name));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { directory, keyFile } = backupLocations();
  const plan = planRetention(existsSync(directory) ? readdirSync(directory) : []);
  if (!plan.newest) throw new Error(`Brak zwykłych kopii w ${directory}.`);
  const age = Math.floor((Date.now() - timeOf(plan.newest)) / dayMs);
  console.log(`Najnowsza kopia: ${plan.newest} (pełnych dni temu: ${age})`);
  console.log('Zostają:', plan.keep);
  console.log('Do usunięcia:', plan.remove);
  if (process.argv.includes('--usun')) { applyRetention(directory, plan, () => readKey(keyFile)); console.log(`Usunięto: ${plan.remove.length}.`); }
  else console.log('To tylko podgląd. Aby usunąć, dodaj argument --usun.');
  if (age >= 2) { console.error('Najnowsza kopia ma co najmniej 2 dni. Sprawdź harmonogram.'); process.exitCode = 1; }
}
