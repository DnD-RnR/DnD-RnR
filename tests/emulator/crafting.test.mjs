import test from 'node:test';
import assert from 'node:assert/strict';
import { twoServers } from './two-servers.mjs';
const { emptyStatistics } = await import('../../server/statistics.mjs');
const { saveGameSettings } = await import('../../server/game-settings.mjs');
const { resourceState, saveResources } = await import('../../server/spell-resources.mjs');

test('crafting, handing over and resting at once through two servers never lose or remove another item', async t => {
  const { request, login, db } = await twoServers(t, 'crafting', db => {
    db.exec(`INSERT INTO characters (id, user_id, name, class, level, background) VALUES (1, 2, 'Rzemieślnik', 'Łotrzyk (Rogue)', 1, 'Rzemieślnik (Artisan)'), (2, 3, 'Towarzysz', 'Łotrzyk (Rogue)', 1, '');
      INSERT INTO games (id, gm_id, name) VALUES (1, 1, 'Gra');
      INSERT INTO game_members (id, game_id, character_id, status) VALUES (1, 1, 1, 'accepted'), (2, 1, 2, 'accepted');
      INSERT INTO game_sessions (id, game_id, started_at) VALUES (1, 1, 1);
      INSERT INTO session_participants VALUES (1, 1, 1), (1, 2, 1);`);
    saveGameSettings(db, 1, { rationsRequired: false });
    const stats = emptyStatistics();
    Object.assign(stats.values, { str: 10, dex: 16, con: 14, int: 12, wis: 12, cha: 10, hp: 10, maxHp: 10, tempHp: 0, speed: 30, hitDice: 1 });
    stats.traits = { crafter: ["Smith's Tools", "Weaver's Tools", "Mason's Tools"] };
    for (const id of [1, 2]) db.prepare('INSERT INTO character_statistics (character_id, data) VALUES (?, ?)').run(id, JSON.stringify(stats));
    db.prepare(`INSERT INTO character_items (character_id, name, quantity, slot, source_id, catalog_item_id)
      SELECT 1, name, 1, 'backpack', source_id, id FROM item_catalog WHERE source_id = 'smiths-tools'`).run();
    saveResources(db, 1, { ...resourceState(db, 1), fastCraftOpen: true });
  });
  const [gm, ania, olek] = await Promise.all([login(0, 'mg'), login(0, 'ania'), login(1, 'olek')]);
  const items = async (character, cookie) => (await request(0, `/characters/${character}/inventory`, cookie)).data.items;
  const buckets = async () => [...await items(1, ania), ...await items(2, olek)].filter(item => item.name === 'Wiadro');
  const version = async () => (await request(0, '/characters/1/choices', ania)).data.crafting.version;
  const craft = (server, expected) => request(server, '/characters/1/spell-resources', ania, { kind: 'fast-craft', option: 'item:bucket', version: expected });
  const rest = async server => request(server, '/games/1/spell-rest', gm, { rest: 'long', intervalConfirmed: true, version: (await request(server, '/games/1', gm)).data.longRest.version });

  const opened = await version();
  assert.deepEqual((await Promise.all([craft(0, opened), craft(1, opened), craft(0, opened)])).map(result => result.status).sort(), [200, 409, 409]);
  const [first] = await buckets();
  assert.equal((await buckets()).length, 1);
  const link = () => db.run(() => db.prepare('SELECT * FROM crafted_items').all().map(row => ({ ...row })));
  const [{ id }] = await link();

  // Handing the item over and the Long Rest arrive together. Whichever is first, the item falls apart.
  const [given, rested] = await Promise.all([request(1, `/characters/1/inventory/${first.id}/transfer`, ania, { recipientId: 2, quantity: 1 }), rest(0)]);
  assert.ok([200, 404].includes(given.status), given.data.error);
  assert.equal(rested.status, 200, rested.data.error);
  assert.deepEqual([await buckets(), await link()], [[], []]);

  // A second item gets a new id. Throwing it away twice removes nothing else.
  assert.equal((await craft(1, await version())).status, 200);
  const [second] = await buckets();
  assert.notEqual((await link())[0].id, id);
  const removed = await Promise.all([0, 1].map(server => request(server, `/characters/1/inventory/${second.id}/delete`, ania, {})));
  assert.deepEqual(removed.map(result => result.status).sort(), [200, 404]);
  assert.deepEqual([(await items(1, ania)).map(item => item.name), await link()], [['Narzędzia kowalskie'], []]);
});
