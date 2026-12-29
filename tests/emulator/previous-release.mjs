import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

// The last commit deployed before stage 2. Change it after each production deployment.
const previousRelease = '40ec3aac80618bb56f7cc7f707071d7cce9cbee4';

// Unpacks the real code of that release. The folder is inside node_modules, so
// the old code finds the installed packages.
export function unpackPreviousRelease(name) {
  const repository = fileURLToPath(new URL('../../', import.meta.url));
  const folder = fileURLToPath(new URL(`../../node_modules/.cache/previous-release-${name}/`, import.meta.url));
  const remove = () => rmSync(folder, { recursive: true, force: true });
  remove();
  mkdirSync(folder, { recursive: true });
  execFileSync('tar', ['-xf', '-'], { cwd: folder, input: execFileSync('git', ['archive', '--format=tar', previousRelease, 'server', 'shared', 'scripts', 'package.json'], { cwd: repository, maxBuffer: 1e8 }) });
  return { load: path => import(pathToFileURL(folder + path)), remove };
}
