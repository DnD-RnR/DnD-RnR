import { createHash, randomBytes } from 'node:crypto';

const linkLifetime = 24 * 60 * 60 * 1000;
const previewKey = (origin, token) => createHash('sha256').update('preview-gm:' + origin + ':' + token).digest('hex');

export function issuePreviewGmLink(db, origin, now = Date.now()) {
  const account = db.prepare("SELECT id FROM users WHERE username = 'test-gm' AND role = 'gm'").get();
  if (!account) throw new Error('Brak konta test-gm.');
  const token = randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions (token, user_id, expires) VALUES (?, ?, ?)').run(previewKey(origin, token), account.id, now + linkLifetime);
  return new URL('/#preview-login=' + token, origin).href;
}

export function consumePreviewGmLink(db, origin, token, now = Date.now()) {
  if (typeof token !== 'string' || !/^[0-9a-f]{64}$/.test(token)) return;
  const key = previewKey(origin, token);
  const account = db.prepare("SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ? AND s.expires > ? AND u.username = 'test-gm' AND u.role = 'gm'").get(key, now);
  if (account) db.prepare('DELETE FROM sessions WHERE token = ?').run(key);
  return account;
}
