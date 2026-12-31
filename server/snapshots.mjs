import { randomBytes } from 'node:crypto';
import { gunzipSync, gzipSync } from 'node:zlib';
import { createBackup, snapshotCollections, validateBackup } from './backup-format.mjs';
import { firestoreLayout, hydrate } from './firestore.mjs';
import { logError } from './log.mjs';

// Automatic copies of the whole database, kept next to it in Firestore. They
// need no other service, key or running computer. They protect against bad
// changes, not against losing the Google project: that is what the encrypted
// files made by "npm run db:backup" are for. See docs/BACKUP_POLICY.md.
const kept = 5;
const day = 24 * 60 * 60 * 1000, hour = 60 * 60 * 1000;
const partBytes = 900_000;
const waitMs = 20_000;

// The five newest verified copies stay. Copies of changes between sessions share
// one place, so a busy week cannot push out the copies made after sessions, and
// so do copies of the same data made by several servers at once. A copy that is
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
  const headersOf = ({ docs }) => docs.map(doc => ({ ...doc.data(), id: doc.id }));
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
    session: event => attempt(() => save(`session-${event}`)),
    // The first change made more than a day after the last copy is followed by a new one.
    async afterChange() {
      if (now() < nextCheck) return;
      nextCheck = now() + hour;
      await attempt(async () => {
        const due = ((await store.list())[0]?.checkedAt ?? 0) + day;
        if (now() < due) nextCheck = due; else await save('changes');
      });
    },
    // Runs before a new version of the application opens the database.
    async beforeRelease() {
      if (!release) return;
      await attempt(async () => { if (!(await store.list()).some(copy => copy.release === release)) await save('release'); });
    },
  };
}
