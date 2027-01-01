import { applicationDefault, cert, initializeApp, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { randomUUID } from 'node:crypto';
import { openDatabase, initializeDatabase } from './db.mjs';
import { resolveFirestoreTarget } from './firestore-target.mjs';
import { RuleError } from '../shared/errors.mjs';
import { attemptsCollection, firestoreAttempts } from './login-limits.mjs';

// Firestore is the only persistent store. SQLite provides relational queries and
// constraints in RAM; it never opens the former local database in this runtime.
export const tables = ['users', 'sessions', 'characters', 'games', 'game_members',
  'game_sessions', 'session_participants', 'weapon_catalog', 'armor_catalog',
  'item_catalog', 'character_items', 'character_statistics', 'game_monsters', 'game_monster_entries', 'game_monster_stat_blocks', 'session_battles', 'session_battle_logs', 'character_spell_resources', 'origin_feat_catalog', 'character_advancements', 'gm_monsters', 'temporary_passwords', 'game_settings', 'crafted_items', 'character_classes'];
// Earlier versions copy records field by field and drop the fields they do not
// know, so new data goes to new tables. Backups made earlier do not have these.
export const tablesAddedLater = ['temporary_passwords', 'game_settings', 'crafted_items', 'character_classes'];
const keys = { character_spell_resources: ['character_id'], session_battles: ['session_id'], game_monster_entries: ['game_id', 'id'], game_monster_stat_blocks: ['game_id', 'id'], game_monsters: ['game_id'], sessions: ['token'], session_participants: ['session_id', 'member_id'], character_statistics: ['character_id'] };
keys.temporary_passwords = ['user_id'];
keys.game_settings = ['game_id'];
keys.character_classes = ['character_id'];
keys.gm_monsters = ['gm_id', 'id'];
keys.session_battle_logs = ['session_id', 'chunk'];
export const rowId = (table, row) => (keys[table] || ['id']).map(key => encodeURIComponent(String(row[key]))).join('~');
const normalized = value => JSON.stringify(value, Object.keys(value).sort());
export function exportRows(db) {
  return Object.fromEntries(tables.map(table => [table, db.prepare(`SELECT * FROM ${table}`).all().map(record => {
    const row = { ...record };
    // Keep missing metadata absent on older items to avoid rewriting the entire inventory and catalog.
    if (table === 'character_items' && row.source_id === null) delete row.source_id;
    if (table === 'character_items' && row.catalog_item_id === null) delete row.catalog_item_id;
    if (table === 'item_catalog' && row.weapon_id === null) delete row.weapon_id;
    if (table === 'item_catalog' && row.ration_units === null) delete row.ration_units;
    return row;
  })]));
}
export function hydrate(rows) {
  const db = openDatabase(':memory:');
  try {
    db.exec('PRAGMA foreign_keys = OFF; BEGIN');
    for (const table of tables) db.exec(`DELETE FROM ${table}`);
    for (const table of tables) {
      const columns = db.prepare(`PRAGMA table_info(${table})`).all().map(column => column.name);
      const insert = db.prepare(`INSERT INTO ${table} (${columns.join(',')}) VALUES (${columns.map(() => '?').join(',')})`);
      for (const row of rows[table] || []) insert.run(...columns.map(column => row[column] ?? null));
    }
    const violations = db.prepare('PRAGMA foreign_key_check').all();
    if (violations.length) throw new Error(`Invalid foreign keys: ${violations.length}`);
    db.exec('COMMIT; PRAGMA foreign_keys = ON');
    return db;
  } catch (error) { db.close(); throw error; }
}
export function connectFirestore({ hosted = false } = {}) {
  const { mode, projectId } = resolveFirestoreTarget({ hosted });
  // In serverless environments store the service account JSON as an encrypted
  // environment variable, not a path to a local secrets file.
  const serviceAccount = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  const existing = getApps().find(app => app.options.projectId === projectId);
  // The emulator needs no credentials, so none are read in that mode.
  const app = existing || initializeApp(mode === 'emulator' ? { projectId }
    : { projectId, credential: serviceAccount ? cert(JSON.parse(serviceAccount)) : applicationDefault() });
  const firestore = getFirestore(app, process.env.FIRESTORE_DATABASE_ID || '(default)');
  if (!existing && !process.env.FIRESTORE_EMULATOR_HOST) firestore.settings({ preferRest: true });
  return firestore;
}
export function firestoreLayout(firestore, rootId = 'main') {
  if (rootId !== 'main' && !/^preview-[a-z0-9-]{1,55}$/.test(rootId)) {
    throw new Error('Invalid Firestore preview root.');
  }
  const root = firestore.collection('dnd_rnr').doc(rootId);
  return { root, collection: table => root.collection(table) };
}
export async function readRows(reader, collection, selected = tables, metrics) {
  const snapshots = await Promise.all(selected.map(async table => {
    const snapshot = await reader.get(collection(table));
    if (metrics) {
      metrics.collectionQueries++;
      metrics.documentReads += Math.max(1, snapshot.docs.length);
    }
    return snapshot;
  }));
  return Object.fromEntries(selected.map((table, i) => [table, snapshots[i].docs.map(doc => doc.data())]));
}
export function changesBetween(before, after) {
  const changes = [];
  for (const table of tables) {
    const previous = new Map(before[table].map(row => [rowId(table, row), row]));
    const next = new Map(after[table].map(row => [rowId(table, row), row]));
    for (const [id, row] of next) if (!previous.has(id) || normalized(previous.get(id)) !== normalized(row)) changes.push({ table, id, row });
    for (const id of previous.keys()) if (!next.has(id)) changes.push({ table, id });
  }
  return changes;
}
// Firestore allows 1 MiB per document and at least 10 MiB per request.
const maxDocumentBytes = 1000 * 1000, maxCommitBytes = 8 * 1000 * 1000;
export function assertCommitSize(changes) {
  let total = 0;
  for (const { id, row } of changes) {
    const size = Buffer.byteLength(JSON.stringify(row ?? null)) + id.length + 200;
    total += size;
    if (size > maxDocumentBytes || total > maxCommitBytes) throw new RuleError('Ta zmiana obejmuje zbyt dużo danych naraz. Niczego nie zapisano. Podziel ją na mniejsze części.');
  }
}
// When two transactions block each other, Firestore aborts one of them. A read
// still on its way can then answer that the transaction is closed, which the SDK
// does not repeat, unlike the abort itself. Nothing was saved, so it is the same.
const invalidArgument = 3, aborted = 10;
export async function readInTransaction(work) {
  try { return await work(); }
  catch (error) {
    if (error?.code !== invalidArgument || !/transaction/i.test(error.message)) throw error;
    throw Object.assign(new Error('The transaction was aborted.', { cause: error }), { code: aborted });
  }
}
const writesOf = db => db.prepare('SELECT total_changes() AS n').get().n;
export async function openFirestoreDatabase(firestore = connectFirestore(), rootId) {
  const { root, collection } = firestoreLayout(firestore, rootId);
  // The last committed state this server has seen, kept between requests: the
  // database in memory, the records it was made of and the version of both.
  // Firestore stays the only truth. The state is used only after comparing its
  // version with Firestore, and replaced only by a state that was committed.
  let state;
  // The database of the request being processed. Requests take turns in the queue.
  let active;
  let queue = Promise.resolve();
  let waiting;
  // Process-local counters count SDK work, including retries. Billing may include
  // additional operations; aggregate all instances and compare with Cloud metrics.
  const metrics = { transactions: 0, attempts: 0, checks: 0, reads: 0, repeatedReads: 0, documentReads: 0, collectionQueries: 0,
    documentWrites: 0, documentDeletes: 0, fullReloads: 0, partialReloads: 0, failures: 0, durationMs: 0,
    watchStarts: 0, watchStops: 0, watchReads: 0 };
  const watches = new Set();

  const enqueue = work => {
    const task = queue.then(async () => {
      const started = performance.now();
      try { return await work(); }
      catch (error) { metrics.failures++; throw error; }
      finally { metrics.durationMs += performance.now() - started; }
    });
    queue = task.catch(() => {});
    return task;
  };
  function versionOf(meta) {
    metrics.documentReads++;
    if (!meta.exists || meta.get('schemaVersion') !== 1) throw new Error('Firestore has not been migrated. Run npm run db:migrate first.');
    const revision = meta.get('revision');
    return { revision,
      // Tells apart two histories with the same number, e.g. after restoring a backup.
      token: meta.get('syncTokenRevision') === revision ? meta.get('syncToken') : undefined,
      // The marker detects writes from older deployments/scripts which only
      // increment revision. In that case invalidate every table safely.
      tableRevisions: meta.get('trackedRevision') === revision && tables.every(table => Number.isSafeInteger(meta.get('tableRevisions')?.[table]))
        ? meta.get('tableRevisions') : undefined };
  }
  const isCurrent = ({ revision, token }) => Boolean(state) && state.revision === revision && state.token === token;
  // Returns the state itself when it is current, otherwise a new one read by the
  // given transaction. The caller decides whether it replaces the old one.
  async function load(transaction, version) {
    if (isCurrent(version)) return state;
    const partial = state?.tableRevisions && version.tableRevisions && version.revision > state.revision;
    const selected = partial ? tables.filter(table => version.tableRevisions[table] !== state.tableRevisions[table]) : tables;
    const rows = { ...(partial && state.rows), ...await readRows(transaction, collection, selected, metrics) };
    metrics[partial ? 'partialReloads' : 'fullReloads']++;
    return { ...version, rows, db: hydrate(rows) };
  }
  function adopt(next) {
    if (state && state.db !== next?.db) state.db.close();
    state = next;
  }
  // Undoes the work of a request. A state that cannot be restored is forgotten,
  // so the next request loads it again.
  function undo() {
    try { state.db.exec('ROLLBACK'); } catch { adopt(undefined); }
  }
  async function perform(database, work) {
    active = database;
    try { return await work(); } finally { active = undefined; }
  }

  async function verify() {
    metrics.checks++;
    if (isCurrent(versionOf(await root.get()))) return;
    // Changed collections have to come from one moment.
    adopt(await firestore.runTransaction(async transaction => load(transaction, versionOf(await transaction.get(root))), { readOnly: true }));
  }
  // Work that would change something is undone and reported, never saved.
  async function look(work) {
    if (!state) return { changed: true };
    metrics.reads++;
    const { db: database } = state, writes = writesOf(database);
    database.exec('BEGIN');
    try {
      const output = await perform(database, work);
      return { changed: writesOf(database) !== writes, output };
    } finally { undo(); }
  }
  // Reads that arrive before the check starts share it. One that arrives later
  // needs its own, because the data could have changed in the meantime.
  const read = work => new Promise((resolve, reject) => {
    if (!waiting) {
      const group = waiting = [];
      enqueue(async () => {
        waiting = undefined;
        await verify();
        for (const each of group) await look(each.work).then(each.resolve, each.reject);
      }).catch(error => group.forEach(each => each.reject(error)));
    }
    waiting.push({ work, resolve, reject });
  });

  const write = work => enqueue(async () => {
    metrics.transactions++;
    let next, saved, changes;
    const abandon = () => {
      if (next && next === state) undo(); else next?.db.close();
      next = undefined;
    };
    let result;
    try {
      result = await firestore.runTransaction(async transaction => {
        metrics.attempts++;
        // A previous attempt can have been aborted by Firestore contention.
        abandon();
        changes = [];
        const loaded = await readInTransaction(async () => load(transaction, versionOf(await transaction.get(root))));
        loaded.db.exec('BEGIN');
        next = loaded;
        saved = { rows: next.rows };
        const writes = writesOf(next.db);
        const output = await perform(next.db, work);
        if (writesOf(next.db) === writes) return output;
        const rows = exportRows(next.db);
        changes = changesBetween(next.rows, rows);
        // Firestore limits the size of a commit, not the number of writes. One
        // commit keeps even a large cleanup complete or not done at all.
        assertCommitSize(changes);
        for (const { table, id, row } of changes) {
          if (row) transaction.set(collection(table).doc(id), row);
          else transaction.delete(collection(table).doc(id));
        }
        saved = { rows };
        if (changes.length) {
          const revision = next.revision + 1, token = randomUUID();
          const tableRevisions = { ...(next.tableRevisions || Object.fromEntries(tables.map(table => [table, next.revision]))) };
          for (const { table } of changes) tableRevisions[table] = revision;
          transaction.update(root, { revision, trackedRevision: revision, tableRevisions, syncToken: token, syncTokenRevision: revision });
          Object.assign(saved, { revision, token, tableRevisions });
        }
        return output;
      }, { maxAttempts: 5 });
    } catch (error) { abandon(); throw error; }
    // Firestore has the change, so from here on the request has succeeded.
    try { next.db.exec('COMMIT'); adopt({ ...next, ...saved }); }
    catch { next.db.close(); if (next.db === state?.db) state = undefined; }
    // Count committed writes, not buffered writes from failed attempts.
    // The root is updated exactly once for each nonempty diff.
    metrics.documentWrites += changes.filter(change => change.row).length + (changes.length ? 1 : 0);
    metrics.documentDeletes += changes.filter(change => !change.row).length;
    return result;
  });

  const db = {
    loginAttempts: firestoreAttempts(firestore, collection(attemptsCollection)),
    metrics() { return { ...metrics }; },
    watchChanges(onChange, onError) {
      let watching = true;
      metrics.watchStarts++;
      const unsubscribe = root.onSnapshot(snapshot => {
        if (!watching) return;
        metrics.watchReads++;
        metrics.documentReads++;
        if (!snapshot.exists || snapshot.get('schemaVersion') !== 1) {
          onError(new Error('Invalid Firestore metadata'));
          return;
        }
        const revision = snapshot.get('revision');
        const syncToken = snapshot.get('syncTokenRevision') === revision ? snapshot.get('syncToken') : undefined;
        onChange(revision, syncToken);
      }, error => { if (watching) onError(error); });
      const stop = () => {
        if (!watching) return;
        watching = false;
        metrics.watchStops++;
        watches.delete(stop);
        unsubscribe();
      };
      watches.add(stop);
      return stop;
    },
    prepare(sql) {
      const database = active ?? state?.db;
      if (!database) throw new Error('Firestore database is not loaded');
      return database.prepare(sql);
    },
    exec(sql) { return (active ?? state.db).exec(sql); },
    close() { for (const stop of watches) stop(); adopt(undefined); },
    // Reads and saves in one Firestore transaction. The work can be repeated.
    run: write,
    // Never saves. Work that turns out to change something is repeated as a write,
    // for example a request that also extends the login session.
    async read(work) {
      const { changed, output } = await read(work);
      if (!changed) return output;
      metrics.repeatedReads++;
      return write(work);
    },
  };
  // Load and initialize in a single transaction (PR #2).
  await db.run(() => { initializeDatabase(db); });
  return db;
}
