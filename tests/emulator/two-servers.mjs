import assert from 'node:assert/strict';
process.env.FIREBASE_PROJECT_ID = 'demo-dnd-rnr';
delete process.env.GOOGLE_APPLICATION_CREDENTIALS;
delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
const { connectFirestore, exportRows, firestoreLayout, openFirestoreDatabase, rowId } = await import('../../server/firestore.mjs');
const { requireEmulator } = await import('../../server/firestore-target.mjs');
const { createApp } = await import('../../server/index.mjs');
const { hashPassword } = await import('../../server/db.mjs');

requireEmulator();
const contentOf = rows => Object.fromEntries(Object.entries(rows).map(([table, list]) => [table, Object.fromEntries(list.map(row => [rowId(table, row), row]))]));
const origin = 'http://127.0.0.1:5173', password = 'haslo-testowe-1';

// Two application servers on one database, as in production. Users 1 to 3: the GM
// "mg" and the players "ania" and "olek". `prepare` adds the test data.
export async function twoServers(t, name, prepare) {
  const firestore = connectFirestore();
  const rootId = `preview-${name}-${Date.now()}`;
  await firestoreLayout(firestore, rootId).root.create({ revision: 1, schemaVersion: 1 });
  const hashed = await hashPassword(password), servers = [];
  t.after(async () => {
    // What a server remembers has to be exactly what Firestore holds.
    const fresh = await openFirestoreDatabase(firestore, rootId), saved = contentOf(await fresh.read(() => exportRows(fresh)));
    const remembered = await Promise.all(servers.map(({ db }) => db.read(() => exportRows(db))));
    fresh.close();
    for (const { app, db } of servers) { app.closeAllConnections(); await new Promise(resolve => app.close(resolve)); db.close(); }
    await firestore.terminate();
    for (const rows of remembered) assert.deepEqual(contentOf(rows), saved);
  });
  const start = async i => {
    const db = await openFirestoreDatabase(firestore, rootId);
    if (!servers.length) await db.run(() => {
      for (const [username, role] of [['mg', 'gm'], ['ania', 'player'], ['olek', 'player']]) db.prepare('INSERT INTO users (username, name, password, role) VALUES (?, ?, ?, ?)').run(username, username, hashed, role);
      prepare(db);
    });
    const app = createApp(db, origin);
    await new Promise(resolve => app.listen(0, '127.0.0.1', resolve));
    servers[i] = { app, db };
  };
  for (let i = 0; i < 2; i++) await start(i);
  const restart = async i => {
    const { app, db } = servers[i];
    app.closeAllConnections(); await new Promise(resolve => app.close(resolve)); db.close();
    await start(i);
  };
  const request = async (server, path, cookie = '', body) => {
    const response = await fetch(`http://127.0.0.1:${servers[server].app.address().port}/api${path}`, { headers: { Cookie: cookie, Origin: origin, ...(body && { 'Content-Type': 'application/json' }) }, ...(body && { method: 'POST', body: JSON.stringify(body) }) });
    return { status: response.status, data: await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0] };
  };
  const login = async (server, username) => (await request(server, '/login', '', { username, password })).cookie;
  return { request, login, restart, db: servers[0].db };
}

// A whole Long Rest of the party in game 1, started and finished by the GM.
export async function longRest(request, gm, extra = {}) {
  const post = body => request('/games/1/spell-rest', gm, body);
  const { data, status } = await post({ rest: 'start', kind: 'long', intervalConfirmed: true });
  if (status !== 200) return { data, status };
  const { version } = (await request('/games/1', gm)).data.longRest;
  return post({ rest: 'finish', restId: data.restId, step: data.step, version, ...extra });
}
