import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { openFirestoreDatabase } from '../server/firestore.mjs';
import { issuePreviewGmLink } from '../server/preview-gm-login.mjs';

const [previewUrl, root] = process.argv.slice(2);
if (!/^https:\/\/[a-z0-9-]+\.vercel\.app\/?$/.test(previewUrl ?? '') || !/^preview-[a-z0-9-]{1,55}$/.test(root ?? '')) {
  throw new Error('Podaj adres podglądu Vercel i nazwę testowej przestrzeni Firestore.');
}
const { origin } = new URL(previewUrl);
const folder = '.local-preview';
mkdirSync(folder, { recursive: true });
const file = join(folder, 'logowanie-gm.html');
const db = await openFirestoreDatabase(undefined, root);
try {
  const url = await db.run(() => issuePreviewGmLink(db, origin));
  writeFileSync(file, '<!doctype html>\n<html lang="pl"><meta charset="utf-8"><meta name="referrer" content="no-referrer"><title>Logowanie testowego GM</title>\n'
    + '<p><a rel="noreferrer" href="' + url + '">Zaloguj się jako testowy GM</a></p>\n'
    + '<script>location.replace(' + JSON.stringify(url) + ')</script>\n</html>\n', { mode: 0o600 });
  console.log('Zapisano prywatny link do: ' + file);
} finally { db.close(); }
