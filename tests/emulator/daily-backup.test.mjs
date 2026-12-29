import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

process.env.FIREBASE_PROJECT_ID = 'demo-dnd-rnr';
delete process.env.GOOGLE_APPLICATION_CREDENTIALS;
delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
const { connectFirestore } = await import('../../server/firestore.mjs');
const { requireEmulator } = await import('../../server/firestore-target.mjs');
const { seedEmulator } = await import('../../scripts/local/seed.mjs');

requireEmulator();
const firestore = connectFirestore();
const folder = mkdtempSync(join(tmpdir(), 'dnd-daily-'));
after(async () => { rmSync(folder, { recursive: true, force: true }); await firestore.terminate(); });
const ops = name => fileURLToPath(new URL(`../../scripts/ops/${name}`, import.meta.url));

test('the unattended backup saves, prunes and records; a failure deletes nothing', async () => {
  (await seedEmulator(firestore)).close();
  const directory = join(folder, 'kopie'), log = join(folder, 'kopie.log');
  const run = (env = {}) => spawnSync(process.execPath, [ops('daily-backup.mjs'), `--dir=${directory}`, `--key=${join(folder, 'klucz', 'backup.key')}`, `--log=${log}`, '--bez-powiadomienia'],
    { encoding: 'utf8', env: { ...process.env, ...env } });
  const first = run();
  assert.equal(first.status, 0, first.stderr);
  const [backup] = readdirSync(directory);
  // Nine older days: with today's backup, two of them are no longer needed.
  for (let day = 1; day <= 9; day++) writeFileSync(join(directory, `firestore-2026-01-${String(day + 4).padStart(2, '0')}T03-00-00.000Z.dndbak`), 'x');
  const failed = run({ FIREBASE_PROJECT_ID: 'not-a-demo-project' });
  assert.equal(failed.status, 1);
  assert.equal(readdirSync(directory).length, 10);
  const second = run();
  assert.equal(second.status, 0, second.stderr);
  const left = readdirSync(directory);
  assert.ok(left.length < 11 && left.some(name => name > backup), String(left));
  const lines = readFileSync(log, 'utf8').trim().split('\n');
  assert.equal(lines.length, 3);
  assert.match(lines[0], /Z OK$/);
  assert.match(lines[1], /Z BŁĄD backup-firestore\.mjs: .*demo-/);
  assert.match(lines[2], /Z OK$/);
});

test('the schedule script only describes the task and refuses code that others can change', { skip: process.platform !== 'win32' }, () => {
  const powershell = (...args) => spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', ...args], { encoding: 'utf8' });
  const missing = join(folder, 'brak.env');
  const shown = powershell('-File', ops('windows-schedule.ps1'), '-ProjectId', 'demo-dnd-rnr', '-PlikEnv', missing);
  assert.equal(shown.status, 0, shown.stderr);
  assert.match(shown.stdout, /Niczego nie utworzono/);
  assert.match(shown.stdout, /--production=demo-dnd-rnr/);
  const refused = powershell('-File', ops('windows-schedule.ps1'), '-ProjectId', 'demo-dnd-rnr', '-PlikEnv', missing, '-Zarejestruj');
  assert.equal(refused.status, 1);
  assert.match(refused.stdout, /Nie utworzono zadania/);
  const tasks = powershell('-Command', "@(Get-ScheduledTask | Where-Object TaskName -like 'DnD RnR*').Count");
  assert.equal(tasks.stdout.trim(), '0');
});
