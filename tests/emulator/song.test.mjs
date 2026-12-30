import test from 'node:test';
import assert from 'node:assert/strict';
import { twoServers } from './two-servers.mjs';
const { emptyStatistics } = await import('../../server/statistics.mjs');
const { resourceState } = await import('../../server/spell-resources.mjs');


test('the song after a rest inspires allies once when played through two servers at once', async t => {
  const { request, login, db } = await twoServers(t, 'song', db => {
    db.exec(`INSERT INTO characters (id, user_id, name, class, level, background) VALUES (1, 2, 'Ania', 'Bard', 1, 'Artysta (Entertainer)'), (2, 3, 'Olek', 'Bard', 1, ''), (3, 3, 'Ola', 'Bard', 1, ''), (4, 3, 'Ela', 'Bard', 1, '');
      INSERT INTO games (id, gm_id, name) VALUES (1, 1, 'Gra');
      INSERT INTO game_members (id, game_id, character_id, status) VALUES (1, 1, 1, 'accepted'), (2, 1, 2, 'accepted'), (3, 1, 3, 'accepted'), (4, 1, 4, 'accepted');
      INSERT INTO game_sessions (id, game_id, started_at) VALUES (1, 1, 1);
      INSERT INTO session_participants VALUES (1, 1, 1), (1, 2, 1), (1, 3, 1), (1, 4, 1);
      INSERT INTO character_items (id, character_id, name, quantity, slot, source_id) VALUES (1, 1, 'Lutnia', 1, 'backpack', 'lute');`);
    for (const id of [1, 2, 3, 4]) {
      const stats = emptyStatistics();
      Object.assign(stats.values, { str: 10, dex: 12, con: 14, int: 8, wis: 10, cha: 16, hp: 9, maxHp: 9, tempHp: 0, speed: 30, hitDice: 1 });
      if (id === 1) stats.traits = { musician: ['Lute', 'Lyre', 'Drum'] };
      db.prepare('INSERT INTO character_statistics (character_id, data) VALUES (?, ?)').run(id, JSON.stringify(stats));
    }
  });
  const [gm, ania] = await Promise.all([login(0, 'mg'), login(0, 'ania')]);
  const { data } = await request(0, '/games/1/spell-rest', gm, { rest: 'start', kind: 'short' });
  assert.equal((await request(0, '/games/1/spell-rest', gm, { rest: 'finish', restId: data.restId, step: data.step })).status, 200);
  const { version } = await db.run(() => resourceState(db, 1));
  const play = targetIds => ({ kind: 'encouraging-song', instrument: 'lute', targetIds, version });
  // Both requests are valid on their own; together they would inspire three allies.
  const results = await Promise.all([[2, 3], [4]].map((targets, server) => request(server, '/characters/1/spell-resources', ania, play(targets))));
  assert.deepEqual(results.map(result => result.status).sort(), [200, 409]);
  const inspired = await db.run(() => [2, 3, 4].filter(id => resourceState(db, id).heroicInspirationAvailable));
  assert.deepEqual(inspired, results[0].status === 200 ? [2, 3] : [4]);
});
