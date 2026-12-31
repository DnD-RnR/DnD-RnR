import { randomBytes } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { gunzipSync, gzipSync } from 'node:zlib';
import { createBackup, snapshotCollections, validateBackup } from './backup-format.mjs';
import { firestoreLayout, hydrate, readInTransaction } from './firestore.mjs';
import { logError } from './log.mjs';

// Automatic copies of the whole database, kept next to it in Firestore. They
// need no other service, key or running computer. They protect against bad
// changes, not against losing the Google project: that is what the encrypted
// files made by "npm run db:backup" are for. See docs/BACKUP_POLICY.md.
const kept = 5;
const day = 24 * 60 * 60 * 1000, hour = 60 * 60 * 1000;
const partBytes = 900_000;
const waitMs = 20_000;
// Vercel runs several servers at once. One of them copies at a time; the lock of
// a server that was stopped in the middle ends by itself.
const lockId = '~lock', lockMs = 15_000, pollMs = 300;

// The five newest verified copies stay. Copies of changes between sessions share
// one place, so a busy week cannot push out the copies made after sessions, and
// so do copies of the same data. A copy that is
// not verified can still be in progress on another server, so it stays for an
// hour; of the older ones only the newest stays, for inspection.
export function planSnapshots(headers, now = Date.now()) {
  const newestFirst = [...headers].sort((a, b) => b.createdAt - a.createdAt || (a.id < b.id ? 1 : -1));
  const seen = new Set();
  const verified = newestFirst.filter(copy => copy.verified && !seen.has(copy.sha256) && seen.add(copy.sha256));
  const changes = verified.filter(copy => copy.reason === 'changes');
  const unverified = newestFirst.filter(copy => !copy.verified);
  const keep = new Set([...verified.filter(copy => copy.reason !== 'changes' || copy === changes[0]).slice(0, kept),
    ...unverified.filter((copy, i) => !i || copy.createdAt > now - hour)]);
  return { verified, remove: newestFirst.filter(copy => !keep.has(copy)) };
}

export function snapshotStore(firestore, rootId = 'main') {
  const { collection } = firestoreLayout(firestore, rootId);
  const [headers, parts] = snapshotCollections.map(collection);
  const partRefs = ({ id, parts: count }) => Array.from({ length: count }, (_, i) => parts.doc(`${id}~${i}`));
  const headersOf = ({ docs }) => docs.filter(doc => doc.id !== lockId).map(doc => ({ ...doc.data(), id: doc.id }));
  return {
    async list() { return planSnapshots(headersOf(await headers.get())).verified; },
    // Returns the backup in the same form as the encrypted files.
    async read(copy) {
      const found = await firestore.getAll(...partRefs(copy));
      if (found.some(part => !part.exists)) throw new Error('Kopii brakuje części danych.');
      return JSON.parse(gunzipSync(Buffer.concat(found.map(part => part.get('data')))));
    },
    async create(backup, details) {
      const data = gzipSync(JSON.stringify(backup));
      const id = `${backup.createdAt.replaceAll(':', '-')}-${randomBytes(3).toString('hex')}`;
      const copy = { createdAt: Date.parse(backup.createdAt), checkedAt: Date.parse(backup.createdAt), ...details,
        sha256: backup.sha256, parts: Math.ceil(data.length / partBytes), verified: false };
      const batch = firestore.batch();
      partRefs({ id, ...copy }).forEach((ref, i) => batch.create(ref, { data: data.subarray(i * partBytes, (i + 1) * partBytes) }));
      batch.create(headers.doc(id), copy);
      await batch.commit();
      return { ...copy, id };
    },
    // Returns the holder, or nothing when another server is copying.
    lock: now => firestore.runTransaction(async transaction => {
      const lock = await readInTransaction(() => transaction.get(headers.doc(lockId)));
      if (lock.exists && lock.get('until') > now) return undefined;
      const holder = randomBytes(8).toString('hex');
      transaction.set(headers.doc(lockId), { holder, until: now + lockMs });
      return holder;
    }),
    unlock: holder => firestore.runTransaction(async transaction => {
      const lock = await transaction.get(headers.doc(lockId));
      if (lock.exists && lock.get('holder') === holder) transaction.delete(headers.doc(lockId));
    }),
    update: (copy, change) => headers.doc(copy.id).update(change),
    // Records the result of the check. Only a verified copy makes older ones
    // unnecessary, so both happen at once.
    async settle(copy, verified, now) {
      await firestore.runTransaction(async transaction => {
        const all = headersOf(await transaction.get(headers)).map(each => each.id === copy.id ? { ...each, verified } : each);
        transaction.update(headers.doc(copy.id), { verified });
        for (const old of planSnapshots(all, now).remove) for (const ref of [headers.doc(old.id), ...partRefs(old)]) transaction.delete(ref);
      });
    },
  };
}

export function createSnapshots(firestore, { rootId = 'main', release = '', now = Date.now } = {}) {
  const store = snapshotStore(firestore, rootId);
  let queue = Promise.resolve();
  // When this server has to look again whether a copy of changes is due.
  let nextCheck = 0;

  async function save(reason) {
    const backup = await createBackup(firestore, { projectId: process.env.FIREBASE_PROJECT_ID, rootId });
    const [newest] = await store.list();
    if (newest?.sha256 === backup.sha256) {
      // Nothing has changed since the last copy, so another one would only push out an older state.
      await store.update(newest, { checkedAt: now(), release });
    } else {
      const copy = await store.create(backup, { reason, release });
      try {
        // Checked as after a disaster: read again and opened like the application does.
        const rows = validateBackup(await store.read(copy));
        hydrate(rows).close();
        if (!backup.complete) throw new Error('Kopia jest niekompletna.');
        if (!rows.users.length) throw new Error('Kopia nie zawiera żadnego konta.');
      } catch (error) { await store.settle(copy, false, now()); throw error; }
      await store.settle(copy, true, now());
    }
    nextCheck = now() + day;
  }
  // Copies unless another server has just made the copy that was needed. What a
  // session needs waits for a copy in progress, because that one could have
  // started before the change it is about.
  async function saveOnce(reason, { needed = () => true, wait = true } = {}) {
    const deadline = performance.now() + waitMs;
    let holder;
    while (!(holder = await store.lock(now()))) {
      if (!wait) return;
      if (performance.now() > deadline) throw new Error('Kopia na innym serwerze trwa zbyt długo.');
      await sleep(pollMs);
    }
    try { if (await needed()) await save(reason); }
    // The copy is done; a lock left behind ends by itself.
    finally { await store.unlock(holder).catch(() => {}); }
  }
  // A failed copy never fails the request that caused it, nor delays it for long.
  function attempt(work) {
    const task = queue.then(work).then(() => true, error => {
      nextCheck = now() + hour;
      logError('snapshot_failed', error);
      return false;
    });
    queue = task;
    let timer;
    const late = new Promise(resolve => { timer = setTimeout(() => {
      logError('snapshot_late', new Error('Kopia trwa zbyt długo.'));
      resolve(false);
    }, waitMs); });
    return Promise.race([task, late]).finally(() => clearTimeout(timer));
  }

  return {
    session: event => attempt(() => saveOnce(`session-${event}`)),
    // The first change made more than a day after the last copy is followed by a new one.
    // Never during a battle, where everybody waits for each other's actions: the
    // copy of the end of the session follows anyway.
    async afterChange(inBattle = () => false) {
      if (now() < nextCheck) return;
      nextCheck = now() + hour;
      await attempt(async () => {
        if (inBattle()) return;
        let due = 0;
        const needed = async () => { due = ((await store.list())[0]?.checkedAt ?? 0) + day; return now() >= due; };
        if (await needed()) await saveOnce('changes', { needed, wait: false });
        if (now() < due) nextCheck = due;
      });
    },
    // Runs before a new version of the application opens the database.
    async beforeRelease() {
      if (!release) return;
      const needed = async () => !(await store.list()).some(copy => copy.release === release);
      await attempt(async () => { if (await needed()) await saveOnce('release', { needed }); });
    },
  };
}
