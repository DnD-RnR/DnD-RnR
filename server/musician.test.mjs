import { test } from 'node:test';
import assert from 'node:assert/strict';
import catalog from '../shared/item-catalog.json' with { type: 'json' };
import options from '../shared/trait-options.json' with { type: 'json' };
import { instruments } from '../shared/instruments.mjs';
import { battleFixture } from './test-fixtures/battle.mjs';
import { completeRest } from './test-fixtures/rest.mjs';
import { handleBattles } from './battles.mjs';
import { handleGames } from './games.mjs';
import { saveGameSettings } from './game-settings.mjs';
import { handleSpellResources, resourceState, saveResources } from './spell-resources.mjs';

// A level 1 Entertainer (character 1) with a lute and allies 2 to 5 in one session.
function using(check, { level = 1, owned = ['lute'], chosen = ['Lute', 'Lyre', 'Drum'], background = 'Artysta (Entertainer)' } = {}) {
  const f = battleFixture({});
  saveGameSettings(f.db, 1, { rationsRequired: false });
  f.db.prepare('UPDATE characters SET level = ?, background = ? WHERE id = 1').run(level, background);
  f.db.prepare("UPDATE character_statistics SET data = json_set(data, '$.traits', json(?)) WHERE character_id = 1").run(JSON.stringify({ musician: chosen }));
  for (const id of [3, 4, 5]) {
    f.db.prepare("INSERT INTO characters (id, user_id, name, class, level) VALUES (?, 3, ?, 'Bard', 1)").run(id, `Ally ${id}`);
    f.db.prepare('INSERT INTO character_statistics SELECT ?, data FROM character_statistics WHERE character_id = 2').run(id);
    f.db.prepare("INSERT INTO game_members (id, game_id, character_id, status) VALUES (?, 1, ?, 'accepted')").run(id, id);
    f.db.prepare('INSERT INTO session_participants VALUES (1, ?, 1)').run(id);
  }
  const give = id => f.db.prepare(`INSERT INTO character_items (character_id, name, quantity, slot, source_id, catalog_item_id)
    SELECT 1, name, 1, 'backpack', source_id, id FROM item_catalog WHERE source_id = ?`).run(id);
  owned.forEach(give);
  const call = (handler, path, body, user) => { let result; handler(f.db, user, path, body ? 'POST' : 'GET', body, (status, data) => { result = { status, ...data }; }); return result; };
  const state = id => resourceState(f.db, id);
  const game = () => call(handleGames, '/api/games/1', undefined, f.gm);
  const rest = kind => { const done = call(completeRest, '/api/games/1/spell-rest', { rest: kind, intervalConfirmed: true, version: game().longRest.version }, f.gm); assert.equal(done.status, 200, done.error); };
  const time = seconds => assert.equal(call(handleSpellResources, '/api/games/1/spell-rest', { rest: 'time', seconds }, f.gm).status, 200);
  const own = () => call(handleSpellResources, '/api/characters/1/spell-resources', undefined, f.player).spellcasting.song;
  const play = (targetIds, { instrument = 'lute', version = state(1).version, user = f.player } = {}) => call(handleSpellResources, '/api/characters/1/spell-resources', { kind: 'encouraging-song', instrument, targetIds, version }, user);
  const pass = (targetId, version = state(1).version, user = f.player) => call(handleSpellResources, '/api/characters/1/spell-resources', { kind: 'pass-inspiration', targetId, version }, user);
  const reroll = body => call(handleSpellResources, '/api/characters/1/spell-resources', { kind: 'species-outside', ability: 'species-inspiration', version: state(1).version, ...body }, f.player);
  const inspired = () => [1, 2, 3, 4, 5].filter(id => state(id).heroicInspirationAvailable);
  try { check({ ...f, battle: f.start, handleBattles, call, give, state, game, rest, time, own, play, pass, reroll, inspired }); } finally { f.db.close(); }
}

test('every instrument of the rules is in the catalog under the name used by the sheet', () => {
  assert.deepEqual(instruments.map(entry => entry.name), options.instruments);
  for (const { id, label } of instruments) assert.equal(catalog.find(item => item.id === id)?.name, label, id);
});

test('one song after each finished rest inspires as many allies as the Proficiency Bonus', () => using(f => {
  assert.deepEqual(f.own(), { open: false });
  assert.match(f.play([2]).error, /po ukończonym/);
  for (const [kind, targets] of [['short', [2, 3]], ['long', [4, 5]]]) {
    f.rest(kind);
    const song = f.own();
    assert.deepEqual([song.open, song.limit, song.allies.length, song.instruments.map(({ id, owned }) => [id, owned])], [true, 2, 4, [['drum', false], ['lute', true], ['lyre', false]]]);
    assert.match(f.play([2, 3, 4, 5]).error, /najwyżej/);
    const version = f.state(1).version, played = f.play(targets);
    assert.equal(played.status, 200, played.error);
    assert.equal(played.inspired.length, 2);
    // The same rest gives nothing more, whichever way it is asked for.
    assert.equal(f.play([1 + targets[0]], { version }).status, 409);
    assert.match(f.play([4]).error, /po ukończonym/);
    assert.deepEqual(f.own(), { open: false });
  }
  assert.deepEqual(f.inspired(), [2, 3, 4, 5]);
  assert.deepEqual(f.game().members.map(member => member.heroicInspiration), [false, true, true, true, true]);
}));

test('the limit grows with the level', () => using(f => {
  f.rest('short');
  assert.equal(f.play([2, 3, 4, 5]).status, 200);
}, { level: 9 }));

test('the song needs the feat, a chosen and owned instrument, and the owner of the character', () => {
  using(f => {
    f.rest('short');
    assert.match(f.play([2], { instrument: 'lyre' }).error, /Nie masz w ekwipunku: Lira/);
    f.give('viol');
    for (const instrument of ['viol', 'kazoo', '', undefined, null, {}]) if (instrument !== undefined) assert.match(f.play([2], { instrument }).error, /biegłość/);
    assert.equal(f.play([2], { user: f.other }).status, 404);
    assert.equal(f.play([2], { user: f.gm }).status, 404);
    f.give('lyre');
    assert.equal(f.play([2], { instrument: 'lyre' }).status, 200);
  });
  using(f => { f.rest('short'); assert.equal(f.own(), null); assert.match(f.play([2]).error, /Musician/); }, { background: 'Żołnierz (Soldier)' });
});

test('only other characters of the session who hear the song and lack inspiration can get it', () => using(f => {
  f.db.exec("UPDATE characters SET species = 'Człowiek (Human)' WHERE id = 2; UPDATE character_statistics SET data = json_set(data, '$.values.hp', 0) WHERE character_id = 3; DELETE FROM session_participants WHERE member_id = 5");
  saveResources(f.db, 4, { ...f.state(4), manualConditions: ['deafened'] });
  f.rest('short');
  assert.deepEqual(f.own().allies.map(ally => ally.reason), ['nie słyszy pieśni', 'nie słyszy pieśni', 'ma już inspirację']);
  for (const targets of [[2], [3], [4], [5], [1], [99], ['2'], [2, 2], [], undefined, 'all']) assert.equal(f.play(targets).status, 409, String(targets));
  saveResources(f.db, 4, { ...f.state(4), manualConditions: [] });
  // One wrong ally: nobody gets anything and the song stays available.
  assert.equal(f.play([4, 3]).status, 409);
  assert.deepEqual(f.inspired(), []);
  assert.equal(f.play([4]).status, 200);
}));

test('the chance passes with time, a battle and an interrupted rest does not give it', () => {
  using(f => { f.rest('short'); f.time(60); assert.deepEqual(f.own(), { open: false }); });
  using(f => { f.rest('long'); assert.equal(f.battle().status, 200); assert.equal(f.play([2]).status, 409); assert.equal(f.state(1).songFor, undefined); });
  using(f => {
    const send = body => { const done = f.call(handleSpellResources, '/api/games/1/spell-rest', body, f.gm); assert.equal(done.status, 200, done.error); return done; };
    const { restId, step } = send({ rest: 'start', kind: 'long', intervalConfirmed: true });
    assert.equal(send({ rest: 'interrupt', restId, step, characterIds: [1, 2, 3, 4, 5], minutes: 120, cause: 'damage' }).restored, 5);
    assert.deepEqual(f.own(), { open: false });
  });
  // A rest recorded by an earlier release, which does not know the song.
  using(f => { f.rest('short'); saveResources(f.db, 1, { ...f.state(1), lastRest: f.state(1).lastRest + 1 }); assert.deepEqual(f.own(), { open: false }); });
});

test('a character at 0 Hit Points or incapacitated cannot play', () => using(f => {
  f.rest('short');
  saveResources(f.db, 1, { ...f.state(1), manualConditions: ['stunned'] });
  assert.match(f.play([2]).error, /nie może teraz grać/);
}));

test('a Human who ends a Long Rest with inspiration can give the new one to someone who lacks it, once', () => using(f => {
  f.db.exec("UPDATE characters SET species = 'Człowiek (Human)', background = '' WHERE id IN (1, 5)");
  const spare = () => f.call(handleSpellResources, '/api/characters/1/spell-resources', undefined, f.player).spellcasting.spareInspiration;
  f.rest('short');
  assert.equal(spare(), null);
  assert.match(f.pass(2).error, /po długim odpoczynku/);
  f.rest('long');
  assert.deepEqual(spare().allies.map(({ id, reason }) => [id, reason]), [[3, null], [4, null], [5, 'ma już inspirację'], [2, null]]);
  for (const target of [1, 5, 99, '2', undefined]) assert.equal(f.pass(target).status, 409, String(target));
  assert.equal(f.pass(2, undefined, f.other).status, 404);
  const { version } = f.state(1);
  assert.equal(f.pass(2).status, 200);
  assert.equal(f.pass(3, version).status, 409);
  assert.match(f.pass(3).error, /po długim odpoczynku/);
  assert.deepEqual(f.inspired(), [1, 2, 5]);
  // Spent inspiration comes back with the rest and leaves nothing to give away.
  assert.equal(f.reroll({ roll: 9 }).status, 200);
  f.rest('long');
  assert.deepEqual([spare(), f.state(1).heroicInspirationAvailable], [null, true]);
  f.rest('long'); f.time(60);
  assert.equal(spare(), null);
  f.rest('long'); f.battle();
  assert.equal(f.state(1).spareInspiration, undefined);
}));

test('Heroic Inspiration rerolls any die, also of a character at 0 Hit Points', () => using(f => {
  const ready = () => saveResources(f.db, 1, { ...f.state(1), heroicInspirationAvailable: true });
  for (const sides of [4, 6, 8, 10, 12, 20, 100]) {
    ready();
    for (const roll of [0, sides + 1, 1.5, '3']) assert.equal(f.reroll({ sides, roll }).status, 409);
    assert.equal(f.reroll({ sides, roll: sides }).status, 200);
    assert.match(f.reroll({ sides, roll: 1 }).error, /nie ma heroicznej inspiracji/);
  }
  ready();
  for (const sides of [3, 0, '6', null]) assert.equal(f.reroll({ sides, roll: sides === null ? 21 : 1 }).status, 409);
  const hp = value => f.db.prepare("UPDATE character_statistics SET data = json_set(data, '$.values.hp', ?) WHERE character_id = 1").run(value);
  hp(0);
  assert.equal(f.reroll({ roll: 12 }).status, 200);
  // In a battle: before a death save, and while another roll waits for its result.
  hp(5); ready();
  assert.equal(f.battle().status, 200);
  const { battle } = f.call(f.handleBattles, '/api/games/1/battle', undefined, f.gm);
  const own = battle.fighters.find(fighter => fighter.characterId === 1);
  const row = f.db.prepare('SELECT data FROM session_battles').get(), saved = JSON.parse(row.data);
  Object.assign(saved.fighters.find(fighter => fighter.id === own.id), { hp: 0, concentrationDC: 10 });
  f.db.prepare('UPDATE session_battles SET data = ?').run(JSON.stringify(saved));
  const used = f.call(f.handleBattles, '/api/games/1/battle/act', { sessionId: 1, version: battle.version, kind: 'species-inspiration', actorId: own.id, roll: 15, sides: 20 }, f.player);
  assert.equal(used.status, 200, used.error);
  assert.equal(f.state(1).heroicInspirationAvailable, false);
}));
