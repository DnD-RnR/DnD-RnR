import { createHash } from 'node:crypto';
import { isIPv4, isIPv6 } from 'node:net';

const windowMs = 15 * 60 * 1000;
const keyOf = (...parts) => createHash('sha256').update(JSON.stringify(parts)).digest('hex');

// One household or phone usually holds a whole IPv6 /64, so it counts as one place.
export function networkOf(ip = '') {
  const address = ip.replace(/^::ffff:(?=\d+\.)/i, '').replace(/%.*$/, '');
  if (isIPv4(address)) return address;
  if (!isIPv6(address)) return 'unknown';
  const [head, tail] = address.toLowerCase().split('::');
  const left = head ? head.split(':') : [], right = tail ? tail.split(':') : [];
  const groups = tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  return `${groups.slice(0, 4).map(group => parseInt(group, 16).toString(16)).join(':')}::/64`;
}

// Vercel overwrites X-Forwarded-For with the real client address. Anywhere else
// the sender controls the header, so only the socket counts.
export const clientNetwork = (req, trustProxy) =>
  networkOf(trustProxy ? String(req.headers['x-forwarded-for'] ?? '').split(',')[0].trim() : req.socket.remoteAddress);

// The narrow limit stops guessing one password. The wider ones stop trying many
// accounts from one place, and one account from many places.
export const loginLimits = (username, network) => [
  { key: keyOf('login', username, network), max: 10 },
  { key: keyOf('network', network), max: 50 },
  { key: keyOf('account', username), max: 100 },
];
export const passwordLimits = userId => [{ key: keyOf('password', userId), max: 10 }];

// Every attempt takes a place before the password is checked, so parallel
// guesses cannot pass together. A correct password gives its place back.
function reserved(limits, entries, now) {
  const current = entries.map(entry => entry && entry.until > now ? entry : { count: 0, until: now + windowMs });
  if (current.some((entry, index) => entry.count >= limits[index].max)) return null;
  return current.map(entry => ({ count: entry.count + 1, until: entry.until }));
}
const released = (entry, now) => entry && entry.until > now && entry.count > 1 ? { count: entry.count - 1, until: entry.until } : null;

export function memoryAttempts() {
  const entries = new Map();
  return {
    async reserve(limits, now = Date.now()) {
      for (const [key, entry] of entries) if (entry.until <= now) entries.delete(key);
      const next = reserved(limits, limits.map(({ key }) => entries.get(key)), now);
      next?.forEach((entry, index) => entries.set(limits[index].key, entry));
      return Boolean(next);
    },
    async release(limits, now = Date.now()) {
      for (const { key } of limits) {
        const entry = released(entries.get(key), now);
        if (entry) entries.set(key, entry); else entries.delete(key);
      }
    },
  };
}

// Shared by all serverless instances. The collection is separate from game data,
// so attempts neither wake up other users nor compete with their changes.
export const attemptsCollection = 'login_attempts';
export function firestoreAttempts(firestore, collection) {
  const change = (limits, decide) => firestore.runTransaction(async transaction => {
    const refs = limits.map(({ key }) => collection.doc(key));
    const entries = (await transaction.getAll(...refs)).map(doc => doc.data());
    const next = decide(entries);
    next?.forEach((entry, index) => {
      if (entry) transaction.set(refs[index], entry);
      else if (entries[index]) transaction.delete(refs[index]);
    });
    return { accepted: Boolean(next), started: entries.some(entry => !entry) };
  });
  return {
    async reserve(limits, now = Date.now()) {
      const { accepted, started } = await change(limits, entries => reserved(limits, entries, now));
      // Old entries are harmless, so clearing them must never affect a login.
      if (started) await collection.where('until', '<=', now).limit(50).get().then(({ docs }) => {
        if (!docs.length) return;
        const batch = firestore.batch();
        for (const doc of docs) batch.delete(doc.ref, { lastUpdateTime: doc.updateTime });
        return batch.commit();
      }).catch(() => {});
      return accepted;
    },
    release: async (limits, now = Date.now()) => { await change(limits, entries => entries.map(entry => released(entry, now))); },
  };
}
