// Cost and speed of the application on the Firestore emulator, synthetic data only:
//   npm run perf:emulator
//   PERF_ARGS="--campaigns=1,20 --players=6 --latency=0,100" npm run perf:emulator
//   PERF_ARGS="--copies=off,on,busy" npm run perf:emulator
// "copies": automatic copies switched off, as in production, or made one after
// another during the whole battle, which is worse than anything the application does.
// "latency" is added to every Firestore call, because the emulator answers at once.
import { performance } from 'node:perf_hooks';
import { setTimeout as sleep } from 'node:timers/promises';
import { unpackRelease } from '../../tests/emulator/old-release.mjs';
process.env.FIREBASE_PROJECT_ID = 'demo-dnd-rnr';
delete process.env.FIRESTORE_DATABASE_ID;
delete process.env.GOOGLE_APPLICATION_CREDENTIALS;
delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
const { requireEmulator } = await import('../../server/firestore-target.mjs');
const { changesBetween, connectFirestore, exportRows, firestoreLayout, hydrate, openFirestoreDatabase, rowId, tables } = await import('../../server/firestore.mjs');
const { createApp } = await import('../../server/index.mjs');
const { createSnapshots } = await import('../../server/snapshots.mjs');
const { syntheticRows } = await import('./synthetic.mjs');
requireEmulator();

const args = [...process.argv, ...(process.env.PERF_ARGS ?? '').split(' ')];
const option = (name, fallback) => args.find(argument => argument.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const list = (name, fallback) => option(name, fallback).split(',').map(Number);
const origin = 'http://127.0.0.1:5173', turns = Number(option('turns', 2)), instances = Number(option('instances', 1)), idle = Number(option('idle', 0));
// --release=<commit> measures the data layer of an earlier release with the same work.
const release = option('release') && unpackRelease(option('release'), `perf-${process.pid}`);
const open = release ? (await release.load('server/firestore.mjs')).openFirestoreDatabase : openFirestoreDatabase;
const at = (values, share) => { const sorted = [...values].sort((a, b) => a - b); return Math.round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))] ?? 0); };
const spread = values => `${at(values, 0.5)} / ${at(values, 0.95)}`;

// Delays each round trip the way a distant database does.
function withLatency(firestore, delay) {
  const document = Object.getPrototypeOf(firestore.doc('a/b'));
  document.read ??= document.get;
  document.get = delay ? async function () { await sleep(delay); return this.read(); } : document.read;
  // Used only by the copies.
  const slow = async work => { await sleep(delay); return work(); };
  for (const [prototype, names] of [[document, ['update', 'listCollections']], [Object.getPrototypeOf(firestore.collection('a')), ['get', 'listDocuments']]]) for (const name of names) {
    const real = prototype[`real_${name}`] ??= prototype[name];
    prototype[name] = function (...a) { return delay ? slow(() => real.apply(this, a)) : real.apply(this, a); };
  }
  if (!delay) return firestore;
  return new Proxy(firestore, { get(target, key) {
    if (key === 'runTransaction') return (work, settings) => target.runTransaction(async transaction => {
      const result = await work({ get: async reference => { await sleep(delay); return transaction.get(reference); },
        create: (...a) => transaction.create(...a), set: (...a) => transaction.set(...a), update: (...a) => transaction.update(...a), delete: (...a) => transaction.delete(...a) });
      // Reading alone needs no commit.
      if (!settings?.readOnly) await sleep(delay);
      return result;
    }, settings);
    if (key === 'getAll' || key === 'listCollections') return (...a) => slow(() => target[key](...a));
    if (key === 'batch') return () => { const batch = target.batch(), commit = batch.commit.bind(batch); batch.commit = () => slow(commit); return batch; };
    const value = target[key];
    return typeof value === 'function' ? value.bind(target) : value;
  } });
}
async function store(firestore, rootId, rows) {
  const { root, collection } = firestoreLayout(firestore, rootId), writer = firestore.bulkWriter();
  for (const table of tables) for (const row of rows[table]) void writer.set(collection(table).doc(rowId(table, row)), row);
  await writer.close();
  await root.create({ revision: 1, schemaVersion: 1, trackedRevision: 1, tableRevisions: Object.fromEntries(tables.map(table => [table, 1])) });
}
// Work done in memory by every request, whatever the network.
function localWork(rows) {
  const times = { export: [], hydrate: [], compare: [] }, db = hydrate(rows);
  const timed = (key, work) => { const started = performance.now(), result = work(); times[key].push(performance.now() - started); return result; };
  for (let i = 0; i < 15; i++) { const before = timed('export', () => exportRows(db)); timed('hydrate', () => hydrate(before)).close(); timed('compare', () => changesBetween(before, before)); }
  db.close();
  return Object.fromEntries(Object.entries(times).map(([key, values]) => [key, Number([...values].sort((a, b) => a - b)[7].toFixed(1))]));
}

async function scenario({ campaigns, players, latency, copies }) {
  const firestore = connectFirestore(), rootId = `preview-perf-${Date.now()}`;
  const { rows, tokens, gameId, sessionId, members } = syntheticRows({ campaigns, players });
  await store(firestore, rootId, rows);
  const records = Object.values(rows).reduce((sum, list) => sum + list.length, 0);
  const bytes = Buffer.byteLength(JSON.stringify(rows));
  const distant = withLatency(firestore, latency), snapshots = version => copies === 'off' ? undefined : createSnapshots(distant, { rootId, release: version });
  // The first server of a new version copies the data; the later ones only look.
  const opening = {};
  if (snapshots()) for (const name of ['pierwszy serwer nowej wersji', 'kolejny serwer']) {
    const started = performance.now(); await snapshots('v1').beforeRelease(); opening[name] = Math.round(performance.now() - started);
  }
  const coldStarted = performance.now(), first = await open(withLatency(firestore, latency), rootId), coldMs = performance.now() - coldStarted;
  const cold = { ms: Math.round(coldMs), reads: first.metrics().documentReads };
  const databases = [first];
  while (databases.length < instances) databases.push(await open(withLatency(firestore, latency), rootId));
  const apps = await Promise.all(databases.map(db => new Promise(resolve => { const app = createApp(db, origin, { snapshots: snapshots() }); app.listen(0, '127.0.0.1', () => resolve(app)); })));
  const base = client => `http://127.0.0.1:${apps[client % apps.length].address().port}/api`;
  const timings = {};
  const request = async (client, path, body) => {
    const started = performance.now();
    const response = await fetch(base(client) + path, { headers: { Cookie: `session=${tokens[client]}`, Origin: origin, ...(body && { 'Content-Type': 'application/json' }) }, ...(body && { method: 'POST', body: JSON.stringify(body) }) });
    const data = await response.json();
    if (!response.ok) throw new Error(`${path} ${JSON.stringify(body)}: ${data.error}`);
    return { data, ms: performance.now() - started, bytes: Number(response.headers.get('content-length')) || JSON.stringify(data).length };
  };
  const sample = async (name, client, path, body) => { const result = await request(client, path, body); (timings[name] ??= []).push(result.ms); return result; };

  // What the open tabs do in a battle: the GM reads the game and the battle, a
  // player the participation and the battle, after every signal from the server.
  const clients = tokens.map((_, index) => index), abort = new AbortController(), signals = clients.map(() => 0), lastId = [];
  const views = client => client === 0 ? [`/games/${gameId}`, `/games/${gameId}/battle`] : [`/characters/${members[client - 1].characterId}/session`, `/games/${gameId}/battle`];
  let expected = 0, finished, waiting = new Set();
  const refresh = async client => { const seen = await Promise.all(views(client).map(path => sample('odczyt po zmianie', client, path))); if ((seen[1].data.battle?.version ?? 0) >= expected && waiting.delete(client) && !waiting.size) finished?.(); };
  const errors = [];
  // The server ends a stream after 45 seconds and the browser opens the next one.
  const listen = async client => {
    while (!abort.signal.aborted) {
      const stream = await fetch(`${base(client)}/sync/events`, { headers: { Cookie: `session=${tokens[client]}` }, signal: abort.signal });
      const decoder = new TextDecoder();
      for await (const chunk of stream.body) {
        const text = decoder.decode(chunk);
        if (!/event: (ready|change)/.test(text)) continue;
        signals[client]++;
        // Like the browser: a known identifier means that nothing has changed.
        const id = text.match(/id: (\S+)/)?.[1];
        if (id && id === lastId[client]) continue;
        lastId[client] = id;
        refresh(client).catch(error => errors.push(error));
      }
      await sleep(1000);
    }
  };
  for (const client of clients) listen(client).catch(error => { if (!abort.signal.aborted) errors.push(error); });
  while (signals.some(count => !count)) await sleep(20);
  await sleep(300 + latency * 10);

  for (let i = 0; i < 8; i++) { await sample('GET /me', 1, '/me'); await sample('GET walka', 1, `/games/${gameId}/battle`); }
  const fighters = [...members.map((member, i) => ({ memberId: member.id, initiative: 40 - i })), ...Array.from({ length: 4 }, () => ({ enemyId: 'srd521-goblin-boss', enemySource: 'srd', initiative: 1 }))];
  let { battle } = (await request(0, `/games/${gameId}/battle/start`, { sessionId, version: 0, fighters })).data;
  await sleep(500 + latency * 20);
  const before = databases.map(db => db.metrics()), sync = [];
  const act = async (action, body) => {
    const actor = battle.fighters[battle.turn], client = actor.characterId ? members.findIndex(member => member.id === actor.memberId) + 1 : 0;
    expected = battle.version + 1; waiting = new Set(clients);
    const all = new Promise(resolve => { finished = resolve; }), started = performance.now();
    ({ battle } = (await sample('działanie w walce', client, `/games/${gameId}/battle/${action}`, { sessionId, version: battle.version, ...body })).data);
    if (await Promise.race([all.then(() => true), sleep(20_000).then(() => false)])) sync.push(performance.now() - started); else errors.push(new Error('Synchronizacja trwała ponad 20 s.'));
  };
  // A copy for another campaign, on the same server and at every moment.
  let copying = copies === 'busy', made = 0; const other = snapshots();
  const busy = (async () => { while (copying) { if (!await other.session('start')) errors.push(new Error('Kopia się nie udała.')); made++; } })();
  const started = performance.now(); let actions = 0;
  for (let turn = 0; turn < turns; turn++) {
    const actor = battle.fighters[battle.turn];
    await act('act', { kind: 'move', feet: 5, confirmedGrounded: true }); actions++;
    if (actor.characterId) { await act('act', { kind: 'attack', slot: 'action', attackId: 'unarmed', targetId: battle.fighters.find(f => !f.characterId && f.id !== actor.id).id, attackRange: 'melee', roll: 2, roll2: 2 }); actions++; }
    await act('next', {}); actions++;
  }
  const minutes = (performance.now() - started) / 60_000;
  copying = false; await busy;
  await sleep(300 + latency * 5);
  const counted = databases.map(db => db.metrics());
  const total = key => databases.reduce((sum, db, i) => sum + counted[i][key] - before[i][key], 0);
  const perAction = key => Number((total(key) / actions).toFixed(1));
  const beforeIdle = databases.reduce((sum, db) => sum + db.metrics().documentReads, 0);
  await sleep(idle * 1000);
  const idleReads = databases.reduce((sum, db) => sum + db.metrics().documentReads, 0) - beforeIdle;
  abort.abort();
  // What the GM waits for at the ends of a session, with the copy.
  const session = {};
  for (const [name, path, body] of [['koniec sesji', 'end', { sessionId, discardUnresolved: true }], ['początek sesji', 'start', {}]]) session[name] = Math.round((await request(0, `/games/${gameId}/sessions/${path}`, body)).ms);
  for (const app of apps) { app.closeAllConnections(); await new Promise(resolve => app.close(resolve)); }
  databases.forEach(db => db.close());
  const battleBytes = Buffer.byteLength(JSON.stringify(battle));
  if (errors.length) console.error(`Błędy: ${errors.length}. ${errors[0].message}`);
  await firestore.recursiveDelete(firestoreLayout(firestore, rootId).root);
  return { campaigns, players, instances, latency, kopie: copies, ...(copying === false && made && { 'kopie podczas walki': made }), records, 'baza kB': Math.round(bytes / 1024), 'walka kB': Math.round(battleBytes / 1024), local: localWork(rows), cold, ...opening, ...session,
    ...Object.fromEntries(Object.entries(timings).map(([key, values]) => [key, spread(values)])), 'wszyscy widzą zmianę': spread(sync),
    'na działanie': { odczyty: perAction('documentReads'), zapisy: perAction('documentWrites'), usunięcia: perAction('documentDeletes'), transakcje: perAction('transactions'), próby: perAction('attempts') },...(idle && { 'odczyty na godzinę bezczynności': Math.round(idleReads * 3600 / idle) }), actions, minutes: Number(minutes.toFixed(2)) };
}
for (const campaigns of list('campaigns', '1')) for (const players of list('players', '6')) for (const latency of list('latency', '0,100')) for (const copies of option('copies', 'on').split(',')) console.log(JSON.stringify(await scenario({ campaigns, players, latency, copies })));
release?.remove();
process.exit(0);
