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
  const { keep, remove } = planRetention([...special, ...daily, name('2026-12-13', '01')]);
  assert.deepEqual(keep, [...daysFrom('2026-12-07', 7).reverse(), '2026-12-06', '2026-11-29', '2026-11-22'].map(date => name(date)));
  assert.equal(remove.length, 42 + 1 - 10);
  assert.equal(special.some(file => remove.includes(file)), false);
});

test('after a long break old backups stay until newer ones replace them', () => {
  assert.deepEqual(planRetention(['2026-01-05', '2026-03-10', '2026-12-29'].map(date => name(date))).remove, []);
  assert.deepEqual(planRetention([]), { keep: [], remove: [] });
});

test('old backups are deleted only when the newest one is recent, complete and verified', () => {
  const directory = mkdtempSync(join(tmpdir(), 'dnd-retention-')), key = Buffer.alloc(32, 1), hour = 60 * 60 * 1000;
  const daily = daysFrom('2026-11-02', 42), newest = '2026-12-13T03:00:00.000Z', now = Date.parse(newest) + hour;
  const rows = { ...Object.fromEntries(tables.map(table => [table, []])), users: [{ id: 1, username: 'a', name: 'A', password: 'x', role: 'player' }] };
  const write = (file, change = {}) => {
    const backup = { format: 'dnd-rnr-backup', version: 1, createdAt: newest, complete: true, meta: { schemaVersion: 1 }, rows, ...change };
    writeFileSync(join(directory, file), encryptBackup({ sha256: createHash('sha256').update(JSON.stringify(backup.rows)).digest('hex'), ...backup }, key));
  };
  const last = name('2026-12-13'), apply = (at = now, readKey = () => key) => applyRetention(directory, readKey, at);
  const refused = (expected, ...args) => {
    const before = readdirSync(directory);
    assert.throws(() => apply(...args), error => /^Niczego nie usunięto: /.test(error.message) && expected.test(error.message), String(expected));
    assert.deepEqual(readdirSync(directory), before);
  };
  try {
    refused(/nie ma żadnej kopii/);
    for (const date of daily) writeFileSync(join(directory, name(date)), 'x');
    refused(/nie przechodzi weryfikacji.*zaszyfrowana kopia/);
    write(last);
    refused(/nie przechodzi weryfikacji.*zły klucz/, now, () => Buffer.alloc(32, 2));
    refused(/nie przechodzi weryfikacji.*Brak klucza/, now, () => { throw new Error('Brak klucza'); });
    refused(/ponad 36 godzin/, now + 36 * hour);
    refused(/z przyszłości/, now - 2 * hour);
    for (const [change, expected] of [[{ complete: false }, /niekompletna/], [{ complete: undefined }, /niekompletna/], [{ sha256: 'x' }, /Suma kontrolna/],
      [{ createdAt: undefined }, /ponad 36 godzin/], [{ createdAt: '2026-11-01T03:00:00.000Z' }, /ponad 36 godzin.*nie zgadza się/], [{ rows: { ...rows, users: [] } }, /żadnego konta/],
      [{ rows: { ...rows, characters: [{ id: 1, user_id: 9, name: 'X', class: 'Bard', level: 1, species: '', background: '', subclass: '' }] } }, /nie przechodzi weryfikacji.*foreign keys/]]) {
      write(last, change); refused(expected);
    }
    // A later incomplete backup blocks deletion even though an earlier one is good.
    write(last);
    const incomplete = 'firestore-2026-12-13T03-30-00.000Z-NIEKOMPLETNA.dndbak';
    write(incomplete, { createdAt: '2026-12-13T03:30:00.000Z', complete: false });
    refused(/niekompletna/);
    rmSync(join(directory, incomplete));
    assert.equal(apply().length, 32);
    assert.deepEqual(readdirSync(directory).sort().reverse(), planRetention(daily.map(date => name(date))).keep);
    assert.equal(apply().length, 0);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
