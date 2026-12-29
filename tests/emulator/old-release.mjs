import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Unpacks the real code of an earlier release. The folder is inside node_modules, so
// the old code finds the installed packages.
export function unpackRelease(commit, name) {
  const repository = fileURLToPath(new URL('../../', import.meta.url));
  const folder = fileURLToPath(new URL(`../../node_modules/.cache/release-${name}/`, import.meta.url));
  const remove = () => rmSync(folder, { recursive: true, force: true });
  remove();
  mkdirSync(folder, { recursive: true });
  execFileSync('tar', ['-xf', '-'], { cwd: folder, input: execFileSync('git', ['archive', '--format=tar', commit, 'server', 'shared', 'scripts', 'package.json'], { cwd: repository, maxBuffer: 1e8 }) });
  return { load: path => import(pathToFileURL(folder + path)), remove };
}
