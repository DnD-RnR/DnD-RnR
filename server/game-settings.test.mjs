import { test } from 'node:test';
import assert from 'node:assert/strict';
import { battleFixture } from './test-fixtures/battle.mjs';
import { restRequestWithRations } from './test-fixtures/rest.mjs';
import { handleGames } from './games.mjs';
import { handleMonsters } from './monsters.mjs';
import { handleSpellResources, resourceState } from './spell-resources.mjs';

function using(check) {
  const f = battleFixture({});
  const call = (handler, path, method, body, user) => { let result; handler(f.db, user, path, method, body, (status, data) => { result = { status, ...data }; }); return result; };
  const games = (path, body, user = f.gm) => call(handleGames, `/api/games${path}`, body ? 'POST' : 'GET', body, user);
  const rest = body => call(handleSpellResources, '/api/games/1/spell-rest', 'POST', body, f.gm);
  const ready = () => ({ rest: 'long', intervalConfirmed: true, version: games('/1').longRest.version });
  try { check({ ...f, games, rest, ready }); } finally { f.db.close(); }
}

test('an existing campaign keeps requiring rations and a new one does not', () => using(({ db, games, rest, ready }) => {
  assert.deepEqual(games('/1').settings, { rationsRequired: true });
  assert.equal(games('/1').longRest.requiredUnits > 0, true);
  assert.match(rest(ready()).error, /brakuje/);

  const { id } = games('', { name: 'Nowa kampania' });
  assert.deepEqual(games(`/${id}`).settings, { rationsRequired: false });
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM game_settings').get().n, 1);
}));

test('the GM switches rations off and on, and an outdated rest form is refused', () => using(({ db, games, rest, ready }) => {
  const old = restRequestWithRations(db, 'long', [1, 2]);
  assert.deepEqual(games('/1/settings', { rationsRequired: false }).settings, { rationsRequired: false });
  assert.match(rest(old).error, /zasady kampanii/);
  const { longRest } = games('/1');
  assert.deepEqual([longRest.rationsRequired, longRest.requiredUnits, longRest.food], [false, 0, []]);
  const outdated = ready();
  const done = rest(outdated);
  assert.deepEqual(done, { status: 200, restored: 2 });
  assert.equal(db.prepare("SELECT quantity FROM character_items WHERE source_id = 'rations'").get().quantity, 2);

  games('/1/settings', { rationsRequired: true });
  assert.equal(rest(outdated).status, 409);
  assert.equal(rest({ ...ready(), food: old.food }).status, 200);
  assert.equal(db.prepare("SELECT quantity FROM character_items WHERE source_id = 'rations'").get(), undefined);
}));

test('only the GM of the campaign changes its rules, with a valid value', () => using(({ games, gm, player }) => {
  assert.equal(games('/1/settings', { rationsRequired: false }, player).status, 404);
  assert.equal(games('/1/settings', { rationsRequired: false }, { id: 4, role: 'gm' }).status, 404);
  for (const rationsRequired of [undefined, null, 0, 'false']) assert.equal(games('/1/settings', { rationsRequired }, gm).status, 400);
  assert.deepEqual(games('/1').settings, { rationsRequired: true });
}));

test('a Long Rest needs the GM to confirm the 16 hour interval', () => using(({ db, games, rest, ready }) => {
  games('/1/settings', { rationsRequired: false });
  const before = resourceState(db, 1).version;
  for (const intervalConfirmed of [undefined, false, 'true', 1]) {
    const refused = rest({ ...ready(), intervalConfirmed });
    assert.equal(refused.status, 400);
    assert.match(refused.error, /16 godzin/);
  }
  assert.equal(resourceState(db, 1).version, before);
  assert.equal(rest({ rest: 'short' }).status, 200);
  assert.equal(rest(ready()).status, 200);
}));

test('a deleted campaign leaves no settings for a campaign that reuses its number', () => using(({ db, games }) => {
  const { id } = games('', { name: 'Krótka kampania' });
  db.prepare('DELETE FROM games WHERE id = ?').run(id);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM game_settings').get().n, 0);
}));

test('settings belong to one campaign, not to its number, whatever an older version did', () => using(({ db, games }) => {
  games('/1/settings', { rationsRequired: false });
  const mark = db.prepare('SELECT data FROM game_monsters WHERE game_id = 1').get().data;
  assert.deepEqual([JSON.parse(mark), /^[ \t\n\r]{64}\[\]$/.test(mark)], [[], true]);
  games('/1/settings', { rationsRequired: false });
  assert.equal(db.prepare('SELECT data FROM game_monsters WHERE game_id = 1').get().data, mark);
  const row = db.prepare('SELECT data FROM game_settings WHERE game_id = 1').get().data;
  // The older version deletes the campaign with its monster list and leaves the settings.
  db.exec('DELETE FROM game_monsters');
  assert.deepEqual(games('/1').settings, { rationsRequired: true });
  games('/1/settings', { rationsRequired: false });
  assert.deepEqual(games('/1').settings, { rationsRequired: false });
  db.prepare('UPDATE game_settings SET data = ? WHERE game_id = 1').run(row);
  assert.deepEqual(games('/1').settings, { rationsRequired: true });
}));

test('the mark of a campaign leaves its old private monsters as they are', () => using(({ db, games, gm }) => {
  const monster = { id: 'old', name: 'Stary potwór', hp: 5, ac: 10, speed: 30, notes: '', saves: {} };
  db.prepare('INSERT OR REPLACE INTO game_monsters VALUES (1, ?)').run(JSON.stringify([monster]));
  games('/1/settings', { rationsRequired: false });
  let listed;
  handleMonsters(db, gm, '/api/monsters/private', 'GET', undefined, (status, data) => { listed = data.monsters; });
  assert.ok(listed.some(entry => entry.name === 'Stary potwór'));
  let deleted;
  handleMonsters(db, gm, '/api/monsters/private/delete', 'POST', { id: listed.find(entry => entry.name === 'Stary potwór').id }, status => { deleted = status; });
  assert.equal(deleted, 200);
  assert.deepEqual(JSON.parse(db.prepare('SELECT data FROM game_monsters WHERE game_id = 1').get().data), []);
  assert.deepEqual(games('/1').settings, { rationsRequired: false });
}));
