import test, { after } from 'node:test';
import assert from 'node:assert/strict';

process.env.FIREBASE_PROJECT_ID = 'demo-dnd-rnr';
delete process.env.GOOGLE_APPLICATION_CREDENTIALS;
delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
const { connectFirestore, firestoreLayout, openFirestoreDatabase } = await import('../../server/firestore.mjs');
const { requireEmulator } = await import('../../server/firestore-target.mjs');
const { createApp } = await import('../../server/index.mjs');
const { hashPassword } = await import('../../server/db.mjs');

requireEmulator();
const firestore = connectFirestore();
after(() => firestore.terminate());
const origin = 'http://127.0.0.1:5173', password = 'haslo-testowe-1';

test('gold sent at once through two servers is neither lost nor doubled and stays in the game', async t => {
  const rootId = `preview-transfer-${Date.now()}`;
  await firestoreLayout(firestore, rootId).root.create({ revision: 1, schemaVersion: 1 });
  const hashed = await hashPassword(password), servers = [];
  t.after(async () => { for (const { app, db } of servers) { app.closeAllConnections(); await new Promise(resolve => app.close(resolve)); db.close(); } });
  for (let i = 0; i < 2; i++) {
    const db = await openFirestoreDatabase(firestore, rootId);
    if (!i) await db.run(() => {
      for (const [name, role] of [['mg', 'gm'], ['ania', 'player'], ['olek', 'player']]) db.prepare('INSERT INTO users (username, name, password, role) VALUES (?, ?, ?, ?)').run(name, name, hashed, role);
      db.exec(`INSERT INTO characters (id, user_id, name, class) VALUES (1, 2, 'A', 'Bard'), (2, 3, 'B', 'Bard'), (3, 3, 'C', 'Bard');
        INSERT INTO games (id, gm_id, name) VALUES (1, 1, 'Pierwsza'), (2, 1, 'Druga');
        INSERT INTO game_members (game_id, character_id, status) VALUES (1, 1, 'accepted'), (1, 2, 'accepted'), (2, 3, 'accepted');
        INSERT INTO character_items (id, character_id, name, quantity, slot, cost, source_id) VALUES (1, 1, 'Złoto (GP)', 100, 'backpack', '1 GP', 'gold-piece')`);
    });
    const app = createApp(db, origin);
    await new Promise(resolve => app.listen(0, '127.0.0.1', resolve));
    servers.push({ app, db });
  }
  const request = async (server, path, cookie = '', body) => {
    const response = await fetch(`http://127.0.0.1:${servers[server].app.address().port}/api${path}`, { headers: { Cookie: cookie, Origin: origin, ...(body && { 'Content-Type': 'application/json' }) }, ...(body && { method: 'POST', body: JSON.stringify(body) }) });
    return { status: response.status, data: await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0] };
  };
  const [ania, olek] = [(await request(0, '/login', '', { username: 'ania', password })).cookie, (await request(1, '/login', '', { username: 'olek', password })).cookie];
  const give = (server, recipientId, quantity) => request(server, '/characters/1/inventory/1/transfer', ania, { recipientId, quantity });
  const gold = async (character, cookie) => (await request(0, `/characters/${character}/inventory`, cookie)).data.items.reduce((sum, item) => sum + item.quantity, 0);

  assert.deepEqual((await Promise.all([give(0, 3, 10), give(1, 3, 100)])).map(result => result.status), [404, 404]);
  // Five times 30 out of 100: exactly three fit.
  const results = await Promise.all([0, 1, 0, 1, 0].map(server => give(server, 2, 30)));
  assert.deepEqual(results.map(result => result.status).sort(), [200, 200, 200, 409, 409]);
  assert.deepEqual([await gold(1, ania), await gold(2, olek), await gold(3, olek)], [10, 90, 0]);
});
