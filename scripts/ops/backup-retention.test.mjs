import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tables } from '../../server/firestore.mjs';
import { encryptBackup } from './backup-vault.mjs';
import { planRetention } from './backup-retention.mjs';

const key = Buffer.alloc(32, 1);
const rows = { ...Object.fromEntries(tables.map(table => [table, []])), users: [{ id: 1, username: 'a', name: 'A', password: 'x', role: 'player' }] };
const nameOf = (date, suffix = '') => `firestore-${date}T03-00-00.000Z${suffix}.dndbak`;
function folder(t) {
  const home = mkdtempSync(join(tmpdir(), 'dnd-retention-')), directory = join(home, 'kopie');
  mkdirSync(directory);
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const write = (date, suffix, change = {}) => {
    const backup = { format: 'dnd-rnr-backup', version: 1, createdAt: `${date}T03:00:00.000Z`, complete: true, meta: { schemaVersion: 1 }, rows, ...change };
    writeFileSync(join(directory, nameOf(date, suffix)), encryptBackup({ sha256: createHash('sha256').update(JSON.stringify(backup.rows)).digest('hex'), ...backup }, key));
    return nameOf(date, suffix);
  };
  return { home, directory, write };
}

test('the five newest verified backups stay, whatever they were made for', t => {
  const { directory, write } = folder(t);
  assert.deepEqual(planRetention(join(directory, 'brak'), key), { keep: [], remove: [], defective: [] });
  const good = [write('2026-01-05'), write('2026-03-10', '-PRZED-ZMIANA'), write('2026-05-01'), write('2026-06-01', '-Z-CHMURY'), write('2026-07-01')].reverse();
  assert.deepEqual(planRetention(directory, key), { keep: good, remove: [], defective: [] });
  good.unshift(write('2026-09-01'), write('2026-08-01'));
  assert.deepEqual(planRetention(directory, key), { keep: good.slice(0, 5), remove: good.slice(5), defective: [] });
});

test('a backup that fails verification never replaces a good one and is not deleted', t => {
  const { directory, write } = folder(t);
  const good = ['2026-01-05', '2026-01-06', '2026-01-07', '2026-01-08', '2026-01-09'].map(date => write(date)).reverse();
  const bad = [
    [write('2026-02-01', '-NIEKOMPLETNA', { complete: false }), /niekompletna/], [write('2026-02-02', '', { complete: undefined }), /niekompletna/],
    [write('2026-02-03', '', { sha256: 'x' }), /Suma kontrolna/], [write('2026-02-04', '', { createdAt: '2026-01-01T03:00:00.000Z' }), /inną datę/],
    [write('2026-02-05', '', { rows: { ...rows, users: [] } }), /żadnego konta/],
    [write('2026-02-06', '', { rows: { ...rows, characters: [{ id: 1, user_id: 9, name: 'X', class: 'Bard', level: 1, species: '', background: '', subclass: '' }] } }), /foreign keys/],
  ];
  writeFileSync(join(directory, nameOf('2026-02-07')), 'x');
  writeFileSync(join(directory, 'notatki.txt'), 'x');
  const { keep, remove, defective } = planRetention(directory, key);
  assert.deepEqual([keep, remove, defective.length], [good, [], 7]);
  for (const [name, reason] of bad) assert.match(defective.find(each => each.name === name).defect, reason);
  // With a wrong key nothing is verified, so nothing may go.
  const locked = planRetention(directory, Buffer.alloc(32, 2));
  assert.deepEqual([locked.keep, locked.remove], [[], []]);
});

test('the command deletes only when asked to', t => {
  const { home, directory, write } = folder(t), keyFile = join(home, 'backup.key');
  writeFileSync(keyFile, key.toString('base64'));
  for (let i = 1; i <= 7; i++) write(`2026-01-0${i}`);
  const run = (...args) => spawnSync(process.execPath, [fileURLToPath(new URL('backup-retention.mjs', import.meta.url)), `--dir=${directory}`, `--key=${keyFile}`, ...args], { encoding: 'utf8' });
  assert.match(run().stdout, /To tylko podgląd/);
  assert.equal(readdirSync(directory).length, 7);
  assert.equal(run('--usun').status, 0);
  assert.deepEqual(readdirSync(directory).sort(), [3, 4, 5, 6, 7].map(i => nameOf(`2026-01-0${i}`)));
});
