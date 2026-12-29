import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';
import { assertPrivate, ensureDirectory, writePrivateFile } from './private-files.mjs';

const magic = Buffer.from('DNDRNR1\n');
const repository = fileURLToPath(new URL('../../', import.meta.url));

// Backups hold private data and password hashes. They exist on disk only
// encrypted (AES-256-GCM), outside the repository and away from their key.
export function backupLocations(argv = process.argv.slice(2), home = homedir()) {
  const option = (name, fallback) => {
    const value = argv.find(argument => argument.startsWith(`--${name}=`))?.slice(name.length + 3);
    return value ? resolve(value) : fallback;
  };
  const directory = option('dir', join(home, 'DnD-RnR-kopie'));
  const keyFile = option('key', join(home, '.dnd-rnr', 'backup.key'));
  const inside = (parent, path) => { const route = relative(parent, path); return !route.startsWith('..') && !isAbsolute(route); };
  for (const path of [directory, keyFile]) if (inside(repository, path)) throw new Error('Kopia i klucz muszą leżeć poza repozytorium.');
  if (inside(directory, keyFile)) throw new Error('Klucz nie może leżeć w katalogu z kopiami.');
  return { directory, keyFile };
}

export function readKey(keyFile) {
  if (!existsSync(keyFile)) throw new Error(`Brak klucza: ${keyFile}`);
  const key = Buffer.from(readFileSync(keyFile, 'utf8').trim(), 'base64');
  if (key.length !== 32) throw new Error('Klucz kopii ma niepoprawny format.');
  return key;
}

// Never replaces an existing key: older backups would become unreadable.
// A key that other accounts can read is refused.
export function readOrCreateKey(keyFile) {
  if (existsSync(keyFile)) { assertPrivate(keyFile); return { key: readKey(keyFile), created: false }; }
  ensureDirectory(dirname(keyFile));
  writePrivateFile(keyFile, `${randomBytes(32).toString('base64')}\n`);
  return { key: readKey(keyFile), created: true };
}

export function encryptBackup(backup, key) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(magic);
  const data = Buffer.concat([cipher.update(gzipSync(JSON.stringify(backup))), cipher.final()]);
  return Buffer.concat([magic, iv, cipher.getAuthTag(), data]);
}

export function decryptBackup(content, key) {
  if (!content.subarray(0, 8).equals(magic)) throw new Error('To nie jest zaszyfrowana kopia DnD RnR.');
  const decipher = createDecipheriv('aes-256-gcm', key, content.subarray(8, 20));
  decipher.setAAD(magic);
  decipher.setAuthTag(content.subarray(20, 36));
  try { return JSON.parse(gunzipSync(Buffer.concat([decipher.update(content.subarray(36)), decipher.final()]))); }
  catch { throw new Error('Nie udało się odszyfrować kopii: zły klucz albo uszkodzony plik.'); }
}

export function newestBackup(directory) {
  const names = existsSync(directory) ? readdirSync(directory).filter(name => /^firestore-.*\.dndbak$/.test(name)).sort() : [];
  if (!names.length) throw new Error(`Brak kopii w ${directory}.`);
  return join(directory, names.at(-1));
}
