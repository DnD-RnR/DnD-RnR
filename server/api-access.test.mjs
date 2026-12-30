import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { connect } from 'node:net';
import { openDatabase } from './db.mjs';
import { createApp } from './index.mjs';
import { readRequestBody } from './request-body.mjs';
import { emptyStatistics } from './statistics.mjs';

const origin = 'http://127.0.0.1:5173';
const accounts = { gm: 1, player: 2, member: 3, stranger: 4, otherGm: 5, admin: 6 };
const roles = { gm: 'gm', player: 'player', member: 'player', stranger: 'player', otherGm: 'gm', admin: 'admin' };

// The player and the member share game 1 with its GM. The stranger and the
// other GM have a separate game 2.
async function table(run) {
  const db = openDatabase(':memory:');
  for (const [name, id] of Object.entries(accounts)) {
    db.prepare('INSERT INTO users (id, username, name, password, role) VALUES (?, ?, ?, ?, ?)').run(id, name, `Konto ${name}`, `tajny-skrot-${name}`, roles[name]);
    db.prepare('INSERT INTO sessions (token, user_id, expires) VALUES (?, ?, ?)').run(digest(name), id, Date.now() + 60000);
  }
  db.exec(`INSERT INTO games (id, gm_id, name) VALUES (1, 1, 'Pierwsza'), (2, 5, 'Druga');
    INSERT INTO characters (id, user_id, name, class, level, species, background) VALUES
      (1, 2, 'Postać gracza', 'Wojownik (Fighter)', 1, 'Człowiek (Human)', 'Żołnierz (Soldier)'),
      (2, 3, 'Postać uczestnika', 'Wojownik (Fighter)', 1, 'Człowiek (Human)', 'Żołnierz (Soldier)'),
      (3, 4, 'Postać obcego', 'Wojownik (Fighter)', 1, 'Człowiek (Human)', 'Żołnierz (Soldier)');
    INSERT INTO game_members (id, game_id, character_id, status) VALUES (1, 1, 1, 'accepted'), (2, 1, 2, 'accepted'), (3, 2, 3, 'accepted');
    INSERT INTO game_sessions (id, game_id, started_at) VALUES (1, 1, 1);
    INSERT INTO session_participants VALUES (1, 1, 1), (1, 2, 1);
    INSERT INTO character_items (id, character_id, name, quantity, slot) VALUES (1, 1, 'Lina', 1, 'backpack');
    INSERT INTO game_monster_entries VALUES (1, 'ogre', 'Ogre', 80, 12, 30, 'Notatka MG', '{"str":2,"dex":0,"con":0,"int":0,"wis":0,"cha":0}');`);
  const stats = emptyStatistics();
  Object.assign(stats.values, { str: 16, dex: 12, con: 14, int: 10, wis: 10, cha: 10, hp: 30, maxHp: 30, ac: 15, speed: 30 });
  for (const id of [1, 2, 3]) db.prepare('INSERT INTO character_statistics (character_id, data) VALUES (?, ?)').run(id, JSON.stringify(stats));
  const app = createApp(db);
  await new Promise(resolve => app.listen(0, '127.0.0.1', resolve));
  const { port } = app.address();
  const request = async (path, account, body, headers = {}) => {
    const response = await fetch(`http://127.0.0.1:${port}/api${path}`, {
      headers: { ...(account && { Cookie: `session=${account}` }), Origin: origin, ...(body && { 'Content-Type': 'application/json' }), ...headers },
      ...(body && { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) }),
      signal: AbortSignal.timeout(5000),
    });
    if (response.headers.get('content-type').startsWith('text/event-stream')) { await response.body.cancel(); return { status: response.status }; }
    const text = await response.text();
    return { status: response.status, text, data: JSON.parse(text), headers: response.headers };
  };
  try { await run({ db, request, port }); }
  finally { app.closeAllConnections(); await new Promise(resolve => app.close(resolve)); db.close(); }
}

const digest = name => createHash('sha256').update(name).digest('hex');
const secrets = new RegExp(['tajny-skrot', 'password', '"token"', ...Object.keys(accounts).map(digest)].join('|'));
const everyone = Object.keys(accounts), gms = ['gm', 'otherGm'];
// [path, body of a POST, accounts allowed past the permission check]
const routes = [
  ['/me', , everyone], ['/sync/events', , everyone],
  ['/characters', , everyone], ['/characters', {}, ['player', 'member', 'stranger', ...gms]],
  ...['/characters/1/statistics', '/characters/1/choices', '/characters/1/inventory', '/characters/1/recipients', '/characters/1/session',
    '/characters/1/spell-resources', '/characters/1/advancement'].map(path => [path, , ['player']]),
  ...['/characters/1/statistics', '/characters/1/choices', '/characters/1/spell-resources', '/characters/1/advancement/draft', '/characters/1/advancement/complete',
    '/characters/1/session/join', '/characters/1/session/leave', '/characters/1/inventory/1/equip', '/characters/1/inventory/1/unequip',
    '/characters/1/inventory/1/transfer'].map(path => [path, {}, ['player']]),
  ['/games', , everyone], ['/games', {}, gms], ['/invitations', , everyone],
  ...['/games/1', '/games/1/snapshot', '/games/1/events', '/games/1/candidates', '/games/1/equipment', '/games/1/monsters', '/games/1/advancements'].map(path => [path, , ['gm']]),
  ...['/games/1/invitations', '/games/1/settings', '/games/1/equipment', '/games/1/equipment/batch', '/games/1/equipment/remove', '/games/1/advancements', '/games/1/spell-rest',
    '/games/1/monsters/create', '/games/1/monsters/update', '/games/1/monsters/delete', '/games/1/sessions/start', '/games/1/sessions/end',
  ].map(path => [path, {}, ['gm']]),
  ...['start', 'next', 'end'].map(action => [`/games/1/battle/${action}`, { sessionId: 1, version: 0 }, ['gm', 'player', 'member']]),
  ['/games/1/battle', , ['gm', 'player', 'member']], ['/games/1/vitals', { characterId: 1 }, ['gm']],
  ['/monsters/srd', , everyone], ['/monsters/private', , gms], ['/monsters/private/create', {}, gms], ['/monsters/private/copy', {}, gms],
  ['/items', , [...gms, 'admin']], ['/items', {}, ['admin']], ['/items/1/rations', {}, ['admin']], ['/equipment-catalog', , gms],
  ...['/admin/players', '/admin/gms', '/admin/characters'].map(path => [path, , ['admin']]),
  ...['/admin/players', '/admin/characters', '/admin/players/2/update', '/admin/characters/1/update'].map(path => [path, {}, ['admin']]),
];

test('every route admits only the accounts that own its data', () => table(async ({ db, request }) => {
  const contents = () => JSON.stringify(['users', 'characters', 'character_items', 'games', 'game_members', 'game_sessions', 'session_participants', 'gm_monsters', 'item_catalog'].map(name => db.prepare(`SELECT * FROM ${name}`).all()));
  const before = contents();
  for (const [path, body, allowed] of routes) {
    const label = `${body ? 'POST' : 'GET'} ${path}`;
    assert.equal((await request(path, undefined, body)).status, 401, `${label}: niezalogowany`);
    for (const account of everyone.filter(name => !allowed.includes(name))) {
      const { status, data } = await request(path, account, body);
      assert.ok([403, 404].includes(status), `${label}: ${account} dostaje ${status}`);
      assert.deepEqual(Object.keys(data), ['error'], `${label}: ${account}`);
    }
  }
  assert.equal(contents(), before);
  for (const [path, body, allowed] of routes) for (const account of allowed) {
    // Empty bodies are refused later, as invalid data. That still proves access.
    if (path.endsWith('/sessions/start') || path.endsWith('/leave')) continue;
    const { status } = await request(path, account, body);
    assert.ok(![401, 403, 404, 500].includes(status) || (status === 404 && /copy|delete|update|rations/.test(path)), `${body ? 'POST' : 'GET'} ${path}: ${account} dostaje ${status}`);
  }
}));

test('no response carries password hashes, session tokens or private data of another account', () => table(async ({ request }) => {
  for (const [path, body, allowed] of routes) if (!body && !path.endsWith('/events')) for (const account of allowed) {
    const { text } = await request(path, account);
    assert.doesNotMatch(text, secrets, `${path}: ${account}`);
  }
  for (const account of ['player', 'member', 'stranger']) for (const path of ['/characters', '/games', '/invitations', '/me']) {
    const { text } = await request(path, account);
    assert.doesNotMatch(text, account === 'stranger' ? /Postać gracza|Pierwsza/ : /Postać obcego|Druga/, `${path}: ${account}`);
  }
  assert.deepEqual((await request('/me', 'player')).data, { user: { id: 2, username: 'player', name: 'Konto player', role: 'player' } });
}));

test('items and gold never leave a game, also between characters of one player', () => table(async ({ db, request }) => {
  // The player also has a character in game 2 and two outside any game.
  db.exec(`INSERT INTO characters (id, user_id, name, class) VALUES (4, 2, 'Moja w tej samej grze', 'Bard'), (5, 2, 'Moja w innej grze', 'Bard'), (6, 2, 'Moja bez gry', 'Bard'),
      (7, 2, 'Moja druga bez gry', 'Bard'), (8, 4, 'Zaproszona', 'Bard'), (9, 4, 'Obca bez gry', 'Bard');
    INSERT INTO game_members (game_id, character_id, status) VALUES (1, 4, 'accepted'), (2, 5, 'accepted'), (1, 8, 'pending'), (1, 6, 'declined');
    DELETE FROM character_items;
    INSERT INTO character_items (id, character_id, name, quantity, slot, cost, source_id) VALUES (1, 1, 'Lina', 20, 'backpack', '', NULL), (2, 1, 'Złoto (GP)', 100, 'backpack', '1 GP', 'gold-piece'),
      (3, 5, 'Lina', 20, 'backpack', '', NULL), (4, 6, 'Lina', 20, 'backpack', '', NULL), (5, 6, 'Złoto (GP)', 100, 'backpack', '1 GP', 'gold-piece')`);
  const recipients = async (id, account = 'player') => (await request(`/characters/${id}/recipients`, account)).data.characters.map(character => character.id).sort();
  assert.deepEqual([await recipients(1), await recipients(2, 'member'), await recipients(5), await recipients(6), await recipients(7)], [[2, 4], [1, 4], [3], [7], [6]]);
  const pass = (from, item, recipientId, quantity = 1) => request(`/characters/${from}/inventory/${item}/transfer`, 'player', { recipientId, quantity });
  const contents = () => JSON.stringify(db.prepare('SELECT * FROM character_items ORDER BY id').all());
  const before = contents();
  for (const [from, items, refused] of [[1, [1, 2], [3, 5, 6, 7, 8, 9, 999]], [5, [3], [1, 2, 4, 6]], [6, [4, 5], [1, 2, 3, 4, 5, 8, 9]]])
    for (const item of items) for (const recipientId of refused) {
      const result = await pass(from, item, recipientId);
      assert.equal(result.status, 404, `${from} → ${recipientId}`);
      assert.match(result.data.error, /uczestnikowi tej samej gry/);
    }
  assert.equal(contents(), before);
  for (const [from, item, recipientId] of [[1, 1, 2], [1, 1, 4], [5, 3, 3], [6, 4, 7]]) assert.equal((await pass(from, item, recipientId)).status, 200, `${from} → ${recipientId}`);

  // Gold: parts and the rest, never more than there is, also when sent twice at once.
  const gold = id => db.prepare("SELECT COALESCE(SUM(quantity), 0) AS sum FROM character_items WHERE character_id = ? AND source_id = 'gold-piece'").get(id).sum;
  assert.equal((await pass(1, 2, 2, 30)).status, 200);
  assert.equal((await pass(1, 2, 2, 71)).status, 409);
  for (const quantity of [0, -5, 1.5, '10', null]) assert.equal((await pass(1, 2, 2, quantity)).status, 400);
  assert.deepEqual((await Promise.all([pass(1, 2, 4, 70), pass(1, 2, 2, 70)])).map(result => result.status).sort(), [200, 404]);
  assert.deepEqual([gold(1), gold(2) + gold(4)], [0, 100]);

  // Leaving the game ends the exchange at once.
  db.exec("DELETE FROM game_members WHERE character_id = 2");
  assert.deepEqual(await recipients(1), [4]);
  assert.equal((await pass(1, 1, 2)).status, 404);
}));

test('a player in battle receives neither enemy numbers nor GM notes', () => table(async ({ request }) => {
  const started = await request('/games/1/battle/start', 'gm', { sessionId: 1, version: 0, fighters: [{ memberId: 1, initiative: 20 }, { memberId: 2, initiative: 15 }, { enemyId: 'ogre', initiative: 10 }] });
  assert.equal(started.status, 200, started.text);
  const { data, text } = await request('/games/1/battle', 'player');
  const enemy = data.battle.fighters.find(fighter => fighter.name.startsWith('Ogre'));
  assert.equal(enemy.hidden, true);
  for (const key of ['hp', 'maxHp', 'ac', 'statBlock', 'attacks', 'notes', 'initiative']) assert.equal(enemy[key], undefined, key);
  assert.doesNotMatch(text, /Notatka MG/);
  assert.equal((await request('/games/1/battle', 'stranger')).status, 404);

  // Participants reach the battle, but only the GM runs it and nobody plays for another player.
  const { version, fighters: [hero, , ogre] } = started.data.battle, now = { sessionId: 1, version };
  for (const [action, account, body, reason] of [['end', 'player', {}, /Tylko GM/], ['start', 'player', { fighters: [] }, /Tylko GM/], ['next', 'member', {}, /nie jest twoja tura/],
    ['act', 'member', { kind: 'attack', actorId: hero.id, targetId: ogre.id, attackId: 'unarmed', roll: 10 }], ['act', 'member', { kind: 'resolve', targetId: ogre.id, effect: 'damage', amount: 1, note: 'x' }]]) {
    const refused = await request(`/games/1/battle/${action}`, account, { ...now, ...body });
    assert.equal(refused.status, 409, `${action}: ${account}`);
    if (reason) assert.match(refused.data.error, reason);
  }
  assert.equal((await request('/games/1/battle', 'gm')).data.battle.version, version);
}));

test('requests from other sites and malformed requests stop before the database', t => table(async ({ db, request, port }) => {
  const logged = t.mock.method(console, 'error', () => {});
  const prepare = db.prepare;
  let queries = 0;
  db.prepare = sql => { queries++; return prepare.call(db, sql); };
  for (const [status, body, headers] of [[403, {}, { Origin: 'https://example.com' }], [403, {}, { Origin: 'null' }], [415, {}, { 'Content-Type': 'text/plain' }],
    [400, '{', {}], [400, '[]', {}], [400, 'null', {}], [413, JSON.stringify({ name: 'x'.repeat(70000) }), {}]])
    assert.equal((await request('/games', 'gm', body, headers)).status, status);
  const answer = await new Promise(resolve => {
    const socket = connect(port, '127.0.0.1', () => socket.write('GET // HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n'));
    socket.once('data', data => resolve(String(data)));
  });
  assert.match(answer, /^HTTP\/1\.1 400 /);
  assert.equal(queries, 0);
  assert.equal(logged.mock.callCount(), 0);
}));

test('a body already parsed by the hosting platform follows the same rules', async () => {
  const read = body => readRequestBody({ headers: { 'content-type': 'application/json' }, body });
  assert.deepEqual(await read({ a: 1 }), { body: { a: 1 } });
  assert.deepEqual(await read('{"a":1}'), { body: { a: 1 } });
  for (const body of ['{', '[]', [], null]) assert.equal((await read(body)).status, 400);
  assert.equal((await read({ a: 'x'.repeat(70000) })).status, 413);
  assert.equal((await readRequestBody({ headers: { 'content-type': 'application/json' }, get body() { throw new Error('Invalid JSON'); } })).status, 400);
});

test('an unfinished upload holds up nobody else and is not a failure', async t => {
  const logged = t.mock.method(console, 'error', () => {});
  const db = openDatabase(':memory:');
  // The same single queue as the Firestore store.
  let queue = Promise.resolve(), runs = 0;
  db.run = work => { runs++; const pending = queue.then(work); queue = pending.catch(() => {}); return pending; };
  const app = createApp(db);
  assert.ok(app.requestTimeout <= 30_000);
  await new Promise(resolve => app.listen(0, '127.0.0.1', resolve));
  const { port } = app.address();
  const socket = connect(port, '127.0.0.1');
  try {
    socket.write(`POST /api/login HTTP/1.1\r\nHost: x\r\nOrigin: ${origin}\r\nContent-Type: application/json\r\nContent-Length: 500\r\n\r\n{"username":`);
    await new Promise(resolve => setTimeout(resolve, 50));
    const response = await fetch(`http://127.0.0.1:${port}/api/me`, { signal: AbortSignal.timeout(2000) });
    assert.equal(response.status, 401);
    assert.equal(runs, 1);
    socket.destroy();
    await new Promise(resolve => setTimeout(resolve, 50));
    assert.equal(logged.mock.callCount(), 0);
  } finally { socket.destroy(); app.closeAllConnections(); await new Promise(resolve => app.close(resolve)); db.close(); }
});
