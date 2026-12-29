import { createHash, randomBytes } from 'node:crypto';

const hour = 60 * 60 * 1000;
export const sessionIdleMs = 8 * hour, sessionMaxMs = 24 * hour;
export const minPasswordLength = 10, maxPasswordLength = 128;
export const digest = value => createHash('sha256').update(value).digest('hex');

export function newPasswordError(password, username) {
  if (typeof password !== 'string' || password.length < minPasswordLength || password.length > maxPasswordLength) return `Nowe hasło musi mieć ${minPasswordLength}–${maxPasswordLength} znaków.`;
  if (password.trim().toLowerCase() === String(username).toLowerCase()) return 'Hasło nie może być takie samo jak login.';
  return null;
}

// The start of a session is part of its token. The stored digest covers the whole
// token, so the time cannot be changed, and versions of the application that do
// not know about it cannot lose it.
export function createSession(db, userId, now = Date.now()) {
  db.prepare('DELETE FROM sessions WHERE expires <= ?').run(now);
  const token = `${now.toString(36)}.${randomBytes(32).toString('hex')}`;
  db.prepare('INSERT INTO sessions (token, user_id, expires) VALUES (?, ?, ?)').run(digest(token), userId, now + sessionIdleMs);
  return { token, maxAge: sessionIdleMs / 1000 };
}

// Views refresh themselves, so a request alone does not prove that anybody is
// there. The browser reports how long ago the person last used the page.
export function idleTime(header) {
  return /^\d{1,7}$/.test(header ?? '') ? Number(header) * 1000 : null;
}

// Keeps a session for 8 hours after the last activity, at most a day after
// login. At most one write per hour: every write also refreshes other users.
export function extendSession(db, token, expires, idleMs, now = Date.now()) {
  const started = token.match(/^([0-9a-z]{1,9})\.[0-9a-f]{64}$/)?.[1];
  // Sessions started by an earlier version end after the 8 hours they were given.
  if (idleMs === null || !started) return null;
  const next = Math.min(now - idleMs + sessionIdleMs, parseInt(started, 36) + sessionMaxMs);
  if (next - expires < hour) return null;
  db.prepare('UPDATE sessions SET expires = ? WHERE token = ?').run(next, digest(token));
  return Math.floor((next - now) / 1000);
}

// A password set by an administrator has to be replaced. The mark lives in its
// own table, which earlier versions neither read nor write, and names the exact
// password it concerns, so it cannot outlive that password or reach another account.
export function markTemporary(db, userId, storedPassword) {
  db.prepare('DELETE FROM temporary_passwords WHERE user_id = ? OR user_id NOT IN (SELECT id FROM users)').run(userId);
  db.prepare('INSERT INTO temporary_passwords (user_id, password_digest) VALUES (?, ?)').run(userId, digest(storedPassword));
}
export const hasTemporaryPassword = (db, user) =>
  db.prepare('SELECT password_digest AS mark FROM temporary_passwords WHERE user_id = ?').get(user.id)?.mark === digest(user.password);
