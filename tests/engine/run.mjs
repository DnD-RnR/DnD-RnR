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
export const baseline = '9b1708372c2a32ff04818ecfc2b291727cf826e4';

const release = unpackRelease(baseline, 'engine'), counts = mkdtempSync(join(tmpdir(), 'dnd-engine-'));
try {
  const files = process.argv.slice(2).filter(argument => !argument.startsWith('--'));
  // Later files test mechanics that the earlier version does not know. The test of Firestore counts database operations, which the second engine doubles.
  const known = new Set(spawnSync('git', ['ls-tree', '--name-only', baseline, 'server/'], { encoding: 'utf8' }).stdout.split('\n'));
  const all = readdirSync('server').filter(name => name.endsWith('.test.mjs') && name !== 'firestore.test.mjs' && known.has(`server/${name}`)).map(name => `server/${name}`).concat('tests/engine/every-kind.test.mjs');
  const { status } = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', `--import=${new URL('hooks.mjs', import.meta.url)}`, '--test', '--test-reporter=dot', ...files.length ? files : all],
    { stdio: 'inherit', env: { ...process.env, ENGINE_BASELINE: fileURLToPath(new URL('../../node_modules/.cache/release-engine/', import.meta.url)), ENGINE_COUNTS: counts } });
  const total = {};
  for (const name of readdirSync(counts)) for (const [kind, count] of Object.entries(JSON.parse(readFileSync(join(counts, name), 'utf8')))) total[kind] = (total[kind] ?? 0) + count;
  const changed = Object.entries(total).filter(([kind]) => kind.startsWith('zmiana: '));
  for (const [kind, count] of changed) { delete total[kind]; console.log(`Zamierzona różnica w ${count} żądaniach: ${kind.slice(8)}.`); }
  const requests = Object.values(total).reduce((sum, count) => sum + count, 0), kinds = Object.keys(total).length;
  console.log(`\nPorównano z wersją ${baseline}: ${requests} żądań, ${kinds} rodzajów działań.`);
  if (process.argv.includes('--kinds')) console.log(JSON.stringify(total));
  process.exitCode = status || (files.length || requests > 15_000 && kinds > 400 ? 0 : 1);
} finally { release.remove(); rmSync(counts, { recursive: true, force: true }); }
