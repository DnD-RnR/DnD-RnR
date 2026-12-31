import test from 'node:test';
import assert from 'node:assert/strict';
import { twoServers } from './two-servers.mjs';

// Servers keep the database in memory between requests. After every test the
// helper also compares the memory of each server with a freshly started one.
test('two servers that remember the database behave like one', async t => {
  const { request, login, restart } = await twoServers(t, 'memory', db => {
    db.exec(`INSERT INTO games (id, gm_id, name) VALUES (1, 1, 'Gra');
      INSERT INTO characters (id, user_id, name, class, level) VALUES (1, 2, 'Ania', 'Wojownik (Fighter)', 1), (2, 3, 'Olek', 'Wojownik (Fighter)', 1);
      INSERT INTO game_members (id, game_id, character_id, status) VALUES (1, 1, 1, 'accepted'), (2, 1, 2, 'accepted');`);
  });
  const gm = await login(0, 'mg'), ania = await login(1, 'ania');

  await t.test('a confirmed change is visible at once on the other server', async () => {
    for (let i = 0; i < 6; i++) {
      const rationsRequired = i % 2 === 0;
      assert.equal((await request(i % 2, '/games/1/settings', gm, { rationsRequired })).status, 200);
      const seen = await Promise.all([0, 1, 1, 0].map(server => request(server, '/games/1', gm)));
      for (const { data } of seen) assert.deepEqual(data.settings, { rationsRequired });
    }
  });

  await t.test('simultaneous changes on both servers are all kept', async () => {
    const { items } = (await request(0, '/games/1/equipment', gm)).data;
    const itemId = items.find(item => item.name === 'Wiadro').id;
    const award = server => request(server, '/games/1/equipment/batch', gm, { characterIds: [1], items: [{ itemId, quantity: 1 }], gold: 0 });
    const reading = Array.from({ length: 8 }, (_, i) => request(i % 2, '/characters/1/inventory', ania));
    const awarded = await Promise.all([0, 1, 0, 1, 0, 1].map(award));
    assert.deepEqual(awarded.map(answer => answer.status), Array(6).fill(201));
    for (const answer of await Promise.all(reading)) assert.equal(answer.status, 200);
    for (const server of [0, 1]) assert.equal((await request(server, '/characters/1/inventory', ania)).data.items.length, 6);
  });

  await t.test('a refused change leaves nothing behind', async () => {
    const refused = await request(0, '/games/1/equipment/batch', gm, { characterIds: [1, 99], items: [], gold: 10 });
    assert.equal(refused.status, 404);
    for (const server of [0, 1]) assert.equal((await request(server, '/characters/1/inventory', ania)).data.items.length, 6);
  });

  await t.test('a restarted server continues with everything saved', async () => {
    await restart(0);
    assert.equal((await request(0, '/characters/1/inventory', ania)).data.items.length, 6);
    assert.equal((await request(0, '/games/1/settings', gm, { rationsRequired: true })).status, 200);
    assert.deepEqual((await request(1, '/games/1', gm)).data.settings, { rationsRequired: true });
  });

  await t.test('logging out on one server ends the session on the other', async () => {
    assert.equal((await request(0, '/me', ania)).status, 200);
    assert.equal((await request(1, '/logout', ania, {})).status, 200);
    assert.equal((await request(0, '/me', ania)).status, 401);
  });
});
