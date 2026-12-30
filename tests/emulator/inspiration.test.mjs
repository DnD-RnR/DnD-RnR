import test from 'node:test';
import assert from 'node:assert/strict';
import { twoServers } from './two-servers.mjs';
const { emptyStatistics } = await import('../../server/statistics.mjs');
const { resourceState, saveResources } = await import('../../server/spell-resources.mjs');

test('surplus inspiration decided through two servers at once is passed on once and never adds up', async t => {
  const { request, login, db } = await twoServers(t, 'inspiration', db => {
    db.exec(`INSERT INTO characters (id, user_id, name, class, level) VALUES (1, 2, 'Ania', 'Bard', 1), (2, 3, 'Olek', 'Bard', 1), (3, 3, 'Ola', 'Bard', 1), (4, 3, 'Ela', 'Bard', 1);
      INSERT INTO games (id, gm_id, name) VALUES (1, 1, 'Gra');
      INSERT INTO game_members (id, game_id, character_id, status) VALUES (1, 1, 1, 'accepted'), (2, 1, 2, 'accepted'), (3, 1, 3, 'accepted'), (4, 1, 4, 'accepted');
      INSERT INTO game_sessions (id, game_id, started_at) VALUES (1, 1, 1);
      INSERT INTO session_participants VALUES (1, 1, 1), (1, 2, 1), (1, 3, 1), (1, 4, 1);`);
    for (const id of [1, 2, 3, 4]) {
      const stats = emptyStatistics();
      Object.assign(stats.values, { str: 10, dex: 12, con: 14, int: 8, wis: 10, cha: 16, hp: 9, maxHp: 9, tempHp: 0, speed: 30 });
      db.prepare('INSERT INTO character_statistics (character_id, data) VALUES (?, ?)').run(id, JSON.stringify(stats));
    }
  });
  const [gm, ania, olek] = await Promise.all(['mg', 'ania', 'olek'].map(name => login(0, name)));
  const state = id => db.run(() => resourceState(db, id));
  const inspired = async () => (await Promise.all([1, 2, 3, 4].map(state))).flatMap((entry, index) => entry.heroicInspirationAvailable ? [index + 1] : []);
  const reset = (...having) => db.run(() => { for (const id of [1, 2, 3, 4]) { const { spareInspiration, ...rest } = resourceState(db, id); saveResources(db, id, { ...rest, heroicInspirationAvailable: having.includes(id) }); } });
  const award = async (server, characterId) => request(server, '/games/1/vitals', gm, { characterId, version: (await state(characterId)).version, inspiration: true });
  const pass = async (server, id, cookie, targetId) => request(server, `/characters/${id}/spell-resources`, cookie, { kind: 'pass-inspiration', targetId, version: (await state(id)).version });
  const both = async (...requests) => (await Promise.all(requests)).map(result => result.status).sort();

  // One click of the GM on two servers awards once and leaves no offer.
  await reset();
  assert.deepEqual(await both(award(0, 1), award(1, 1)), [200, 409]);
  assert.deepEqual([await inspired(), (await state(1)).spareInspiration], [[1], undefined]);

  // One surplus given to two characters reaches one of them.
  assert.equal((await award(0, 1)).status, 200);
  assert.deepEqual(await both(pass(0, 1, ania, 2), pass(1, 1, ania, 3)), [200, 409]);
  assert.equal((await inspired()).length, 2);

  // The player and the GM decide at once.
  await reset(1);
  assert.equal((await award(1, 1)).status, 200);
  const { version } = await state(1);
  assert.deepEqual(await both(pass(0, 1, ania, 2), request(1, '/games/1/vitals', gm, { characterId: 1, version, passInspirationTo: 3 })), [200, 409]);
  assert.equal((await inspired()).length, 2);

  // Two surpluses for the same character: the second one stays with its owner's offer.
  await reset(1, 2);
  assert.equal((await award(0, 1)).status, 200);
  assert.equal((await award(1, 2)).status, 200);
  assert.deepEqual(await both(pass(0, 1, ania, 3), pass(1, 2, olek, 3)), [200, 409]);
  assert.deepEqual(await inspired(), [1, 2, 3]);
  assert.equal([await state(1), await state(2)].filter(entry => entry.spareInspiration).length, 1);
});
