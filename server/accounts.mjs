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

export function createSession(db, userId, now = Date.now()) {
  db.prepare('DELETE FROM sessions WHERE expires <= ?').run(now);
  const token = randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions (token, user_id, expires, started) VALUES (?, ?, ?, ?)').run(digest(token), userId, now + sessionIdleMs, now);
  return { token, maxAge: sessionIdleMs / 1000 };
}

// Activity keeps a session alive, but not forever. At most one write per hour:
// every write also refreshes the views of other users.
export function extendSession(db, session, now = Date.now()) {
  // Sessions from before this change have no start time and lasted 8 hours.
  const started = session.started ?? session.expires - sessionIdleMs;
  const expires = Math.min(now + sessionIdleMs, started + sessionMaxMs);
  if (expires - session.expires < hour) return null;
  db.prepare('UPDATE sessions SET expires = ?, started = ? WHERE token = ?').run(expires, started, session.token);
  return Math.floor((expires - now) / 1000);
}
