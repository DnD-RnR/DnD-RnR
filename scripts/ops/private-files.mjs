import { execFileSync } from 'node:child_process';
import { chmodSync, closeSync, mkdirSync, openSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// On Windows the "mode" of a new file is ignored and permissions are inherited,
// so access is limited and checked through the access control list instead.
const windows = process.platform === 'win32';
const system = 'S-1-5-18';
const tool = (name, args, env = {}) => execFileSync(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', name), args,
  { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ...env } });
let userSid;
const currentUser = () => userSid ??= tool('whoami.exe', ['/user', '/fo', 'csv', '/nh']).match(/S-1-[\d-]+/)[0];

function limitAccess(path) {
  const directory = statSync(path).isDirectory();
  if (!windows) return chmodSync(path, directory ? 0o700 : 0o600);
  const rights = directory ? ':(OI)(CI)F' : ':F';
  tool('icacls.exe', [path, '/inheritance:r', '/grant:r', `*${currentUser()}${rights}`, `*${system}${rights}`]);
}

// Lists everyone besides the current user and the system who has access.
export function otherAccess(path) {
  if (!windows) return statSync(path).mode & 0o077 ? ['grupa lub inni użytkownicy'] : [];
  const script = `$ErrorActionPreference = 'Stop'
$acl = if ([IO.Directory]::Exists($env:PRIVATE_PATH)) { [IO.Directory]::GetAccessControl($env:PRIVATE_PATH) } else { [IO.File]::GetAccessControl($env:PRIVATE_PATH) }
foreach ($rule in $acl.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier])) { if ($rule.AccessControlType -eq 'Allow') { $rule.IdentityReference.Value } }`;
  const allowed = tool(join('WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-NonInteractive', '-Command', script], { PRIVATE_PATH: path })
    .split(/\s+/).filter(Boolean);
  // No rule at all would mean the list could not be read or access is not limited.
  if (!allowed.includes(currentUser())) throw new Error(`Nie udało się sprawdzić uprawnień: ${path}`);
  return [...new Set(allowed)].filter(sid => sid !== currentUser() && sid !== system);
}

export function assertPrivate(path) {
  const others = otherAccess(path);
  if (others.length) throw new Error(`Do pliku lub katalogu mają dostęp także inne konta (${others.join(', ')}): ${path}. Ogranicz uprawnienia do swojego konta i spróbuj ponownie.`);
}

// Limits only a directory created here; an existing one may serve other purposes.
export function ensureDirectory(path) {
  if (mkdirSync(path, { recursive: true, mode: 0o700 })) { limitAccess(path); assertPrivate(path); }
}

// The file stays empty until its permissions are limited and verified.
export function writePrivateFile(path, content) {
  closeSync(openSync(path, 'wx', 0o600));
  try { limitAccess(path); assertPrivate(path); writeFileSync(path, content); }
  catch (error) { rmSync(path, { force: true }); throw error; }
}
