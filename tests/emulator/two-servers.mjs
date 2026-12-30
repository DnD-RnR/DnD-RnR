process.env.FIREBASE_PROJECT_ID = 'demo-dnd-rnr';
delete process.env.GOOGLE_APPLICATION_CREDENTIALS;
delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
const { connectFirestore, firestoreLayout, openFirestoreDatabase } = await import('../../server/firestore.mjs');
const { requireEmulator } = await import('../../server/firestore-target.mjs');
const { createApp } = await import('../../server/index.mjs');
const { hashPassword } = await import('../../server/db.mjs');

requireEmulator();
const origin = 'http://127.0.0.1:5173', password = 'haslo-testowe-1';

// Two application servers on one database, as in production. Users 1 to 3: the GM
// "mg" and the players "ania" and "olek". `prepare` adds the test data.
export async function twoServers(t, name, prepare) {
  const firestore = connectFirestore();
  const rootId = `preview-${name}-${Date.now()}`;
  await firestoreLayout(firestore, rootId).root.create({ revision: 1, schemaVersion: 1 });
  const hashed = await hashPassword(password), servers = [];
  t.after(async () => {
    for (const { app, db } of servers) { app.closeAllConnections(); await new Promise(resolve => app.close(resolve)); db.close(); }
    await firestore.terminate();
  });
  for (let i = 0; i < 2; i++) {
    const db = await openFirestoreDatabase(firestore, rootId);
    if (!i) await db.run(() => {
      for (const [username, role] of [['mg', 'gm'], ['ania', 'player'], ['olek', 'player']]) db.prepare('INSERT INTO users (username, name, password, role) VALUES (?, ?, ?, ?)').run(username, username, hashed, role);
      prepare(db);
    });
    const app = createApp(db, origin);
    await new Promise(resolve => app.listen(0, '127.0.0.1', resolve));
    servers.push({ app, db });
  }
  const request = async (server, path, cookie = '', body) => {
    const response = await fetch(`http://127.0.0.1:${servers[server].app.address().port}/api${path}`, { headers: { Cookie: cookie, Origin: origin, ...(body && { 'Content-Type': 'application/json' }) }, ...(body && { method: 'POST', body: JSON.stringify(body) }) });
    return { status: response.status, data: await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0] };
  };
  const login = async (server, username) => (await request(server, '/login', '', { username, password })).cookie;
  return { request, login, db: servers[0].db };
}

// A whole Long Rest of the party in game 1, started and finished by the GM.
export async function longRest(request, gm, extra = {}) {
  const post = body => request('/games/1/spell-rest', gm, body);
  const { data, status } = await post({ rest: 'start', kind: 'long', intervalConfirmed: true });
  if (status !== 200) return { data, status };
  const { version } = (await request('/games/1', gm)).data.longRest;
  return post({ rest: 'finish', restId: data.restId, step: data.step, version, ...extra });
}
