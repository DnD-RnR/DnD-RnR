import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { unpackRelease } from '../emulator/old-release.mjs';

// Proves that a refactoring of the battle engine changes nothing. All unit tests
// run as usual, but every battle request is also handled by the engine of an
// earlier release, on the same data and with the same random identifiers and
// time. See both.mjs. Move the baseline only together with an intended change of
// a mechanic, to the commit from which the refactoring continues.
export const baseline = '701251da82c01443ae7e9d7da3a17c5d31ee4aec';

const release = unpackRelease(baseline, 'engine'), counts = mkdtempSync(join(tmpdir(), 'dnd-engine-'));
try {
  const files = process.argv.slice(2).filter(argument => !argument.startsWith('--'));
  // Counts database operations, which the second engine doubles.
  // The rules of stage 5 have tests of their own; the earlier engine does not know them.
  const all = readdirSync('server').filter(name => name.endsWith('.test.mjs') && name !== 'firestore.test.mjs' && !/^(reactions-|companions\.|battle-scene\.)/.test(name)).map(name => `server/${name}`).concat('tests/engine/every-kind.test.mjs');
  const { status } = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', `--import=${new URL('hooks.mjs', import.meta.url)}`, '--test', '--test-reporter=dot', ...files.length ? files : all],
    { stdio: 'inherit', env: { ...process.env, ENGINE_BASELINE: fileURLToPath(new URL('../../node_modules/.cache/release-engine/', import.meta.url)), ENGINE_COUNTS: counts } });
  const total = {};
  for (const name of readdirSync(counts)) for (const [kind, count] of Object.entries(JSON.parse(readFileSync(join(counts, name), 'utf8')))) total[kind] = (total[kind] ?? 0) + count;
  const { compared = 0 } = total;
  delete total.compared;
  const requests = Object.values(total).reduce((sum, count) => sum + count, 0), kinds = Object.keys(total).length;
  console.log(`\nPorównano z wersją ${baseline}: ${compared} z ${requests} żądań, ${kinds} rodzajów działań. Pominięte używają nowych zasad.`);
  if (process.argv.includes('--kinds')) console.log(JSON.stringify(total));
  process.exitCode = status || (files.length || compared > 15_000 && kinds > 400 ? 0 : 1);
} finally { release.remove(); rmSync(counts, { recursive: true, force: true }); }
