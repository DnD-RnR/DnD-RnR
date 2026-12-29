import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { tables } from '../../server/firestore.mjs';
import { encryptBackup } from './backup-vault.mjs';
import { applyRetention, planRetention } from './backup-retention.mjs';

const name = (date, hour = '03') => `firestore-${date}T${hour}-00-00.000Z.dndbak`;
const daysFrom = (start, count) => Array.from({ length: count }, (_, i) => new Date(Date.parse(start) + i * 86400000).toISOString().slice(0, 10));

test('retention keeps 7 daily and 4 weekly backups and never touches special files', () => {
  const special = ['firestore-2026-01-01T03-00-00.000Z-PRZED-ZMIANA.dndbak', 'firestore-2026-01-02T03-00-00.000Z-NIEKOMPLETNA.dndbak', 'notatki.txt', 'firestore-.dndbak'];
  const daily = daysFrom('2026-11-02', 42).map(date => name(date)); // Monday to Sunday, six weeks.
  const { keep, remove, newest } = planRetention([...special, ...daily, name('2026-12-13', '01')]);
  assert.equal(newest, name('2026-12-13'));
  assert.deepEqual(keep, [...daysFrom('2026-12-07', 7).reverse(), '2026-12-06', '2026-11-29', '2026-11-22'].map(date => name(date)));
  assert.equal(remove.length, 42 + 1 - 10);
  assert.equal(special.some(file => remove.includes(file)), false);
});

test('after a long break old backups stay until newer ones replace them', () => {
  assert.deepEqual(planRetention(['2026-01-05', '2026-03-10', '2026-12-29'].map(date => name(date))).remove, []);
  assert.deepEqual(planRetention([]), { keep: [], remove: [], newest: undefined });
});

test('nothing is deleted when the newest backup cannot be read', () => {
  const directory = mkdtempSync(join(tmpdir(), 'dnd-retention-')), key = Buffer.alloc(32, 1);
  try {
    const names = daysFrom('2026-11-02', 42).map(date => name(date));
    for (const file of names) writeFileSync(join(directory, file), 'x');
    const plan = planRetention(readdirSync(directory));
    assert.throws(() => applyRetention(directory, plan, () => key), /zaszyfrowana kopia/);
    assert.equal(readdirSync(directory).length, 42);
    const rows = Object.fromEntries(tables.map(table => [table, []]));
    writeFileSync(join(directory, plan.newest), encryptBackup({ format: 'dnd-rnr-backup', version: 1, meta: { schemaVersion: 1 }, rows, sha256: createHash('sha256').update(JSON.stringify(rows)).digest('hex') }, key));
    applyRetention(directory, plan, () => key);
    assert.deepEqual(readdirSync(directory).sort().reverse(), plan.keep);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
