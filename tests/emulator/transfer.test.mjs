import test from 'node:test';
import assert from 'node:assert/strict';
import { twoServers } from './two-servers.mjs';

test('gold sent at once through two servers is neither lost nor doubled and stays in the game', async t => {
  const { request, login } = await twoServers(t, 'transfer', db => db.exec(`INSERT INTO characters (id, user_id, name, class) VALUES (1, 2, 'A', 'Bard'), (2, 3, 'B', 'Bard'), (3, 3, 'C', 'Bard');
    INSERT INTO games (id, gm_id, name) VALUES (1, 1, 'Pierwsza'), (2, 1, 'Druga');
    INSERT INTO game_members (game_id, character_id, status) VALUES (1, 1, 'accepted'), (1, 2, 'accepted'), (2, 3, 'accepted');
    INSERT INTO character_items (id, character_id, name, quantity, slot, cost, source_id) VALUES (1, 1, 'Złoto (GP)', 100, 'backpack', '1 GP', 'gold-piece')`));
  const [ania, olek] = [await login(0, 'ania'), await login(1, 'olek')];
  const give = (server, recipientId, quantity) => request(server, '/characters/1/inventory/1/transfer', ania, { recipientId, quantity });
  const gold = async (character, cookie) => (await request(0, `/characters/${character}/inventory`, cookie)).data.items.reduce((sum, item) => sum + item.quantity, 0);

  assert.deepEqual((await Promise.all([give(0, 3, 10), give(1, 3, 100)])).map(result => result.status), [404, 404]);
  // Five times 30 out of 100: exactly three fit.
  const results = await Promise.all([0, 1, 0, 1, 0].map(server => give(server, 2, 30)));
  assert.deepEqual(results.map(result => result.status).sort(), [200, 200, 200, 409, 409]);
  assert.deepEqual([await gold(1, ania), await gold(2, olek), await gold(3, olek)], [10, 90, 0]);
});
