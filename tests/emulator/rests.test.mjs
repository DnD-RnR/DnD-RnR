import test from 'node:test';
import assert from 'node:assert/strict';
import { twoServers } from './two-servers.mjs';
const { emptyStatistics } = await import('../../server/statistics.mjs');
const { resourceState } = await import('../../server/spell-resources.mjs');

test('one rest led through two servers at once gives its benefits and takes rations once', async t => {
  const { request, login, db } = await twoServers(t, 'rests', db => {
    db.exec(`INSERT INTO characters (id, user_id, name, class, level) VALUES (1, 2, 'Ania', 'Barbarzyńca (Barbarian)', 5), (2, 3, 'Olek', 'Barbarzyńca (Barbarian)', 5);
      INSERT INTO games (id, gm_id, name) VALUES (1, 1, 'Gra');
      INSERT INTO game_members (id, game_id, character_id, status) VALUES (1, 1, 1, 'accepted'), (2, 1, 2, 'accepted');
      INSERT INTO game_sessions (id, game_id, started_at) VALUES (1, 1, 1);
      INSERT INTO session_participants VALUES (1, 1, 1), (1, 2, 1);
      INSERT INTO character_items (id, character_id, name, quantity, slot, source_id) VALUES (1, 1, 'Rations', 10, 'backpack', 'rations');`);
    const stats = emptyStatistics();
    Object.assign(stats.values, { str: 16, dex: 12, con: 14, int: 8, wis: 10, cha: 10, hp: 5, maxHp: 40, tempHp: 0, speed: 30, hitDice: 1 });
    for (const id of [1, 2]) {
      db.prepare('INSERT INTO character_statistics (character_id, data) VALUES (?, ?)').run(id, JSON.stringify(stats));
      db.prepare('INSERT INTO character_spell_resources (character_id, data) VALUES (?, ?)').run(id, JSON.stringify({ ...resourceState(db, id, { persistDefault: false }), rageUses: 0 }));
    }
  });
  const gm = await login(0, 'mg');
  const twice = async body => (await Promise.all([0, 1].map(server => request(server, '/games/1/spell-rest', gm, body)))).map(result => result.status).sort();
  const game = async () => (await request(1, '/games/1', gm)).data;
  const state = id => db.run(() => resourceState(db, id));
  const rations = () => db.run(() => db.prepare('SELECT quantity FROM character_items WHERE id = 1').get().quantity);
  const decide = async (rest, extra) => { const now = await game(); return twice({ rest, restId: now.rest.id, step: now.rest.step, version: now.longRest.version, ...extra }); };

  assert.deepEqual(await twice({ rest: 'start', kind: 'long', intervalConfirmed: true }), [200, 409]);
  assert.deepEqual(await decide('interrupt', { characterIds: [1, 2], minutes: 90, cause: 'damage' }), [200, 409]);
  assert.deepEqual([(await state(1)).rageUses, (await game()).rest.participants[0].interruptions, await rations()], [1, 1, 10]);
  assert.deepEqual(await decide('resume', { characterIds: [1, 2] }), [200, 409]);
  // Finishing and interrupting the same moment of the rest: one of them wins.
  const { rest, longRest } = await game(), shared = { restId: rest.id, step: rest.step };
  const results = await Promise.all([
    request(0, '/games/1/spell-rest', gm, { rest: 'finish', ...shared, version: longRest.version, food: [{ itemId: 1, quantity: 2 }] }),
    request(1, '/games/1/spell-rest', gm, { rest: 'interrupt', ...shared, characterIds: [2], minutes: 10, cause: 'spell' }),
  ]);
  assert.deepEqual(results.map(result => result.status).sort(), [200, 409]);
  if (results[1].status === 200) assert.deepEqual(await decide('finish', { food: [{ itemId: 1, quantity: 1 }] }), [200, 409]);
  assert.equal(await rations(), results[0].status === 200 ? 8 : 9);
  assert.equal((await game()).rest, null);
  assert.deepEqual([(await state(1)).rageUses, (await state(1)).spent[0]], [3, 0]);
});
