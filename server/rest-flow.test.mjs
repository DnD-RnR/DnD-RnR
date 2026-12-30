import { test } from 'node:test';
import assert from 'node:assert/strict';
import { battleFixture } from './test-fixtures/battle.mjs';
import { handleGames } from './games.mjs';
import { handleSpellResources, resourceState, saveResources } from './spell-resources.mjs';

// Two level 5 characters: 1 (owned by the player) and 2. The GM leads the rest.
function using(check, { className } = {}) {
  const f = battleFixture({});
  if (className) f.db.prepare('UPDATE characters SET class = ?').run(className);
  const call = (handler, path, body, user) => { let result; handler(f.db, user, path, body ? 'POST' : 'GET', body, (status, data) => { result = { status, ...data }; }); return result; };
  const game = () => call(handleGames, '/api/games/1', undefined, f.gm);
  const send = (body, user = f.gm) => call(handleSpellResources, '/api/games/1/spell-rest', body, user);
  // Sends a decision about the rest as the GM sees it now.
  const decide = (rest, extra = {}) => { const now = game().rest; return send({ rest, restId: now?.id, step: now?.step, ...extra }); };
  const ok = result => { assert.equal(result.status, 200, result.error); return result; };
  const start = kind => ok(send({ rest: 'start', kind, intervalConfirmed: true }));
  const interrupt = (minutes, extra = {}) => decide('interrupt', { minutes, cause: 'damage', characterIds: [1, 2], ...extra });
  const finish = extra => decide('finish', { version: game().longRest.version, ...extra });
  const state = id => resourceState(f.db, id);
  const own = body => call(handleSpellResources, '/api/characters/1/spell-resources', body && { version: state(1).version, ...body }, f.player);
  const rations = quantity => Number(f.db.prepare("INSERT INTO character_items (character_id, name, quantity, slot, source_id) VALUES (1, 'Rations', ?, 'backpack', 'rations')").run(quantity).lastInsertRowid);
  const spend = (...ids) => { for (const id of ids) saveResources(f.db, id, { ...state(id), spent: [2, 0, 0, 0, 0, 0, 0, 0, 0], rageUses: 0, secondWindUses: 0 }); };
  call(handleGames, '/api/games/1/settings', { rationsRequired: false }, f.gm);
  try { check({ ...f, battle: f.start, battleCall: f.call, call, game, send, decide, ok, start, interrupt, finish, state, own, rations, spend }); } finally { f.db.close(); }
}

test('a rest is started, shown to the GM and the player, and gives its benefits once when finished', () => using(f => {
  f.spend(1, 2);
  for (const kind of ['short', 'long']) {
    const { restId, step } = f.start(kind);
    assert.equal(f.send({ rest: 'start', kind, intervalConfirmed: true }).status, 409);
    const { rest } = f.game();
    assert.deepEqual([rest.kind, rest.participants.map(entry => [entry.characterId, entry.required, entry.stopped])], [kind, [[1, kind === 'short' ? 60 : 480, false], [2, kind === 'short' ? 60 : 480, false]]]);
    assert.deepEqual(f.own().spellcasting.resting, { kind, stopped: false });
    assert.equal(f.state(1).hitDiceOpen, kind === 'short' ? undefined : true);
    const { version } = f.game().longRest;
    assert.equal(f.ok(f.send({ rest: 'finish', restId, step, version })).restored, 2);
    const after = [1, 2].map(f.state);
    // The same decision sent again, for example from a second tab, changes nothing.
    assert.equal(f.send({ rest: 'finish', restId, step, version }).status, 409);
    assert.deepEqual([1, 2].map(f.state), after);
    assert.deepEqual([f.game().rest, f.own().spellcasting.resting, f.state(1).secondWindUses], [null, null, kind === 'short' ? 1 : f.state(1).secondWindUses]);
  }
  assert.equal(f.state(1).spent[0], 0);
}));

test('an interrupted Short Rest gives nothing, and those who rested on finish it', () => using(f => {
  f.spend(1, 2); f.start('short');
  assert.equal(f.ok(f.interrupt(50, { characterIds: [1], cause: 'spell' })).restored, 0);
  assert.deepEqual([f.state(1).secondWindUses, f.state(1).hitDiceOpen, f.state(1).rest], [0, undefined, undefined]);
  assert.deepEqual(f.game().rest.participants.map(entry => [entry.characterId, entry.rested]), [[2, 50]]);
  assert.equal(f.decide('resume', { characterIds: [1] }).status, 409);
  assert.equal(f.ok(f.finish()).restored, 1);
  assert.deepEqual([f.state(1).hitDiceOpen, f.state(2).hitDiceOpen], [undefined, true]);
}));

test('a Long Rest interrupted before an hour gives nothing, later it gives a Short Rest', () => using(f => {
  for (const [minutes, restored] of [[59, 0], [60, 2]]) {
    f.spend(1, 2); f.start('long');
    assert.equal(f.ok(f.interrupt(minutes)).restored, restored);
    assert.deepEqual([f.state(1).secondWindUses, Boolean(f.state(1).hitDiceOpen), f.state(1).spent[0]], restored ? [1, true, 2] : [0, false, 2]);
    assert.equal(f.finish().status, 409);
    f.ok(f.decide('abandon'));
    assert.equal(f.game().rest, null);
  }
}));

test('a resumed Long Rest takes an hour longer for every interruption', () => using(f => {
  f.spend(1, 2); f.start('long');
  f.ok(f.interrupt(120, { characterIds: [1] }));
  f.ok(f.decide('resume', { characterIds: [1] }));
  // An hour counts from the last interruption: 30 minutes later there is no second Short Rest.
  assert.equal(f.ok(f.interrupt(30, { characterIds: [1] })).restored, 0);
  f.ok(f.decide('resume', { characterIds: [1] }));
  assert.deepEqual(f.game().rest.participants.map(({ rested, since, interruptions, required }) => [rested, since, interruptions, required]), [[150, 0, 2, 600], [150, 150, 0, 480]]);
  assert.equal(f.interrupt(450, { characterIds: [1] }).status, 409);
  assert.match(f.interrupt(330, { characterIds: [2] }).error, /już ukończony/);
  assert.equal(f.state(1).spent[0], 2);
  assert.equal(f.ok(f.finish()).restored, 2);
  assert.deepEqual([1, 2].map(id => f.state(id).spent[0]), [0, 0]);
}));

test('the time of effects passes only by the confirmed minutes and adds up to the whole rest', () => using(f => {
  const left = () => f.state(1).bardicInspiration?.expiresAt - Date.now();
  const inspire = hours => saveResources(f.db, 1, { ...f.state(1), bardicInspiration: { die: 6, expiresAt: Date.now() + hours * 3600000 } });
  const near = (hours, message) => assert.ok(Math.abs(left() - hours * 3600000) < 5000, message ?? String(left()));
  inspire(20); f.start('long'); near(20);
  f.ok(f.interrupt(30)); near(19.5);
  f.ok(f.decide('resume', { characterIds: [1, 2] })); near(19.5);
  // Walking or exertion interrupts after an hour of it.
  f.ok(f.interrupt(15, { cause: 'exertion' })); near(18.25);
  assert.equal(f.send({ rest: 'time', seconds: 60 }).status, 409);
  f.ok(f.decide('abandon')); near(18.25);
  f.ok(f.send({ rest: 'time', seconds: 900 })); near(18);
}));

test('rations are taken once, when the rest ends, and only for those who finish it', () => using(f => {
  f.call(handleGames, '/api/games/1/settings', { rationsRequired: true }, f.gm);
  const itemId = f.rations(5), left = () => f.db.prepare('SELECT quantity FROM character_items WHERE id = ?').get(itemId).quantity;
  assert.equal(f.game().longRest.requiredUnits, 2000);
  f.start('long');
  assert.equal(left(), 5);
  f.ok(f.interrupt(90, { characterIds: [1] }));
  assert.deepEqual([left(), f.game().longRest.requiredUnits], [5, 1000]);
  assert.equal(f.finish({ food: [] }).status, 409);
  const { rest, longRest } = f.game(), body = { rest: 'finish', restId: rest.id, step: rest.step, version: longRest.version, food: [{ itemId, quantity: 1 }] };
  assert.equal(f.ok(f.send(body)).consumedUnits, 1000);
  assert.equal(f.send(body).status, 409);
  assert.equal(left(), 4);
  assert.deepEqual([f.state(1).lastLongRest === undefined, f.state(2).lastLongRest === undefined], [true, false]);
}));

test('a stopped rest forbids nothing, a running one needs an interruption before a spell or a battle', () => using(f => {
  f.start('long');
  assert.match(f.own({ kind: 'cast-outside-combat', spellId: 'magic-missile', level: 1, confirmed: true }).error, /MG, żeby najpierw/);
  assert.match(f.own({ kind: 'ritual', spellId: 'beast-sense' }).error, /MG, żeby najpierw/);
  assert.doesNotMatch(f.own({ kind: 'cast-outside-combat', spellId: 'light', confirmed: true }).error ?? '', /najpierw oznaczył/);
  assert.match(f.battle().error, /oznacz przerwanie/);
  f.ok(f.interrupt(10, { cause: 'initiative' }));
  assert.equal(f.battle().status, 200);
  assert.equal(f.decide('resume', { characterIds: [1] }).status, 409);
  assert.equal(f.battleCall('end').status, 200);
  // The battle was the interruption: the rest can go on right after it.
  assert.deepEqual(f.game().rest.participants.map(entry => entry.stopped), [true, true]);
  f.ok(f.decide('resume', { characterIds: [1, 2] }));
  assert.equal(f.ok(f.finish()).restored, 2);
}));

test('an elf finishes a Long Rest in 4 hours while the others rest on', () => using(f => {
  f.db.prepare("UPDATE characters SET species = 'Elf' WHERE id = 1").run();
  f.spend(1, 2); f.start('long');
  assert.deepEqual(f.game().rest.participants.map(entry => entry.required), [240, 480]);
  assert.match(f.interrupt(240, { characterIds: [1] }).error, /już ukończony/);
  assert.equal(f.ok(f.finish({ characterIds: [1] })).restored, 1);
  assert.deepEqual([1, 2].map(id => f.state(id).spent[0]), [0, 2]);
  assert.deepEqual(f.game().rest.participants.map(({ characterId, rested }) => [characterId, rested]), [[2, 240]]);
  assert.equal(f.ok(f.finish()).restored, 1);
  assert.equal(f.state(2).spent[0], 0);
}));

test('a stopped rest is lost when time passes for the others', () => using(f => {
  f.start('long');
  f.ok(f.interrupt(90, { characterIds: [1] }));
  f.ok(f.interrupt(0, { characterIds: [2] }));
  assert.equal(f.game().rest.participants.length, 2);
  f.ok(f.decide('resume', { characterIds: [2] }));
  assert.equal(f.ok(f.finish()).restored, 1);
  assert.deepEqual([f.game().rest, f.state(1).rest, f.state(1).lastLongRest], [null, undefined, undefined]);
}));

test('outdated and invalid decisions are refused and change nothing', () => using(f => {
  assert.equal(f.finish().status, 409);
  for (const body of [{ rest: 'start', kind: 'nap' }, { rest: 'start' }, { rest: 'start', kind: 'long' }, { rest: 'other' }]) assert.equal(f.send(body).status, 400);
  for (const rest of ['short', 'long']) assert.match(f.send({ rest }).error, /Odśwież/);
  assert.equal(f.send({ rest: 'start', kind: 'short' }, f.player).status, 404);
  const first = f.start('short');
  const before = [1, 2].map(f.state);
  for (const minutes of [-1, 1.5, '10', undefined, null]) assert.equal(f.interrupt(minutes).status, 400);
  assert.equal(f.interrupt(60).status, 409);
  assert.equal(f.interrupt(10, { cause: 'exertion' }).status, 400);
  for (const characterIds of [[], [3], ['1'], undefined, [1, 99]]) assert.equal(f.interrupt(10, { characterIds }).status, 409);
  for (const change of [{ restId: 'other' }, { step: 2 }, { step: undefined }]) assert.equal(f.interrupt(10, change).status, 409);
  assert.deepEqual([1, 2].map(f.state), before);
  f.ok(f.interrupt(10, { characterIds: [1] }));
  assert.equal(f.send({ rest: 'finish', restId: first.restId, step: first.step }).status, 409);
}));

test('someone at 0 Hit Points neither starts nor finishes a rest', () => using(f => {
  const hp = value => f.db.prepare("UPDATE character_statistics SET data = json_set(data, '$.values.hp', ?) WHERE character_id = 2").run(value);
  hp(0);
  assert.equal(f.start('long').started, 1);
  f.ok(f.decide('abandon')); hp(5);
  f.start('long'); hp(0);
  assert.equal(f.ok(f.finish()).restored, 1);
  assert.deepEqual([f.state(2).lastLongRest, f.state(2).rest], [undefined, undefined]);
}));

test('Arcane Recovery comes with an interrupted Long Rest only after an hour of it', () => using(f => {
  f.spend(1, 2);
  f.start('long');
  const arcaneRecovery = { 1: [1] };
  assert.equal(f.interrupt(30, { arcaneRecovery }).status, 409);
  f.ok(f.interrupt(60, { arcaneRecovery }));
  assert.deepEqual([f.state(1).spent[0], f.state(1).arcaneRecoveryUsed], [1, true]);
}, { className: 'Czarodziej (Wizard)' }));

test('a rest left behind by a new session or an earlier release is void', () => {
  for (const change of [
    f => f.db.exec('UPDATE game_sessions SET started_at = started_at + 1 WHERE id = 1'),
    f => { for (const id of [1, 2]) { const state = f.state(id); state.lastRest = state.rest.at + 1; saveResources(f.db, id, state); } },
    f => f.db.prepare('INSERT INTO session_battles (session_id, data) VALUES (1, ?)').run(JSON.stringify({ sessionId: 1, active: false, startedAt: Date.now() + 1000, fighters: [], version: 1 })),
  ]) using(f => {
    f.start('long');
    const { rest } = f.game();
    change(f);
    assert.deepEqual([f.game().rest, f.own().spellcasting.resting], [null, null]);
    assert.equal(f.send({ rest: 'finish', restId: rest.id, step: rest.step, version: f.game().longRest.version }).status, 409);
    f.start('short');
  });
});
