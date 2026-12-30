import { test } from 'node:test';
import assert from 'node:assert/strict';
import { battleFixture } from './test-fixtures/battle.mjs';
import { restRequestWithRations } from './test-fixtures/rest.mjs';
import { handleSpellResources, resourceState, saveResources } from './spell-resources.mjs';
import { handleGames } from './games.mjs';
import { handleStatistics } from './statistics.mjs';

// Fighter, level 5, d10 Hit Dice, Constitution +2, 30 maximum Hit Points.
function restFixture(values = {}) {
  const f = battleFixture({});
  const stored = id => JSON.parse(f.db.prepare('SELECT data FROM character_statistics WHERE character_id = ?').get(id).data);
  const edit = (id, patch) => { const stats = stored(id); Object.assign(stats.values, patch); f.db.prepare('UPDATE character_statistics SET data = ? WHERE character_id = ?').run(JSON.stringify(stats), id); };
  edit(1, { hitDice: 5, deathSuccesses: 0, deathFailures: 0, ...values });
  const post = (path, body, user) => { let result; handleSpellResources(f.db, user, path, 'POST', body, (status, data) => { result = { status, ...data }; }); return result; };
  const rest = type => post('/api/games/1/spell-rest', type === 'time' ? { rest: 'time', seconds: 60 } : restRequestWithRations(f.db, type, [1, 2]), f.gm);
  const spend = (roll, { user = f.player, version = resourceState(f.db, 1).version } = {}) => post('/api/characters/1/spell-resources', { kind: 'spend-hit-die', roll, version }, user);
  return { ...f, stored, edit, rest, spend, vitals: () => stored(1).values };
}
const using = (values, check) => { const f = restFixture(values); try { check(f); } finally { f.db.close(); } };

test('a Long Rest restores Hit Points and all Hit Dice, ends temporary Hit Points and lowers Exhaustion', () => {
  using({ hp: 4, tempHp: 9, hitDice: 1, exhaustion: 2 }, f => {
    saveResources(f.db, 1, { ...resourceState(f.db, 1), exhaustion: 2 });
    const before = f.stored(1);
    assert.equal(f.rest('long').status, 200);
    const after = f.stored(1);
    assert.deepEqual(after, { ...before, values: { ...before.values, hp: 30, tempHp: 0, hitDice: 5, exhaustion: 1 } });
    assert.equal(resourceState(f.db, 1).exhaustion, 1);
  });
});

test('a rest never fills in empty Hit Points or Hit Dice and the GM sees what is missing', () => {
  const cases = [
    [{ hp: null }, { hp: null, hitDice: 5, tempHp: 0 }, ['aktualne PW']],
    [{ hp: 4, maxHp: null }, { hp: 4, maxHp: null, tempHp: 0 }, ['maksymalne PW']],
    [{ hp: 4, hitDice: null }, { hp: 30, hitDice: null, tempHp: 0 }, ['pozostałe Kości Wytrzymałości']],
    [{ hp: null, maxHp: null, tempHp: null, hitDice: null }, { hp: null, maxHp: null, tempHp: null, hitDice: null }, ['aktualne PW', 'maksymalne PW', 'pozostałe Kości Wytrzymałości']],
  ];
  for (const [values, expected, missing] of cases) using(values, f => {
    const before = f.vitals();
    let view;
    handleGames(f.db, f.gm, '/api/games/1', 'GET', undefined, (status, data) => { view = data; });
    assert.deepEqual(view.longRest.incomplete.find(entry => entry.characterId === 1).missing, missing);
    assert.equal(f.rest('short').status, 200);
    assert.deepEqual(f.vitals(), before);
    assert.match(f.spend(5).error, new RegExp(missing[0]));
    assert.equal(f.rest('long').status, 200);
    assert.deepEqual(f.vitals(), { ...before, ...expected });
  });
});

test('a character without a statistics record can rest and gets no invented values', () => {
  using({}, f => {
    f.db.prepare('DELETE FROM character_statistics WHERE character_id = 1').run();
    for (const type of ['short', 'long']) assert.equal(f.rest(type).status, 200);
    assert.equal(f.db.prepare('SELECT 1 FROM character_statistics WHERE character_id = 1').get(), undefined);
  });
});

test('a Long Rest keeps values above the maximum and skips characters at 0 Hit Points', () => {
  using({ hp: 35, hitDice: 7 }, f => {
    assert.equal(f.rest('long').status, 200);
    assert.deepEqual([f.vitals().hp, f.vitals().hitDice], [35, 7]);
  });
  using({ hp: 0, hitDice: 1, deathFailures: 2 }, f => {
    assert.equal(f.rest('long').status, 200);
    assert.deepEqual([f.vitals().hp, f.vitals().hitDice, f.vitals().deathFailures], [0, 1, 2]);
    f.rest('short');
    assert.equal(f.spend(5).status, 409);
  });
});

test('Hit Points restored by a Long Rest do not include a bonus that ended during the rest', () => {
  using({ hp: 12 }, f => {
    saveResources(f.db, 1, { ...resourceState(f.db, 1), activeHpBonus: 5, activeEffects: [{ id: 'a', castingId: 'c', spellId: 'aid', name: 'Aid', level: 2, sourceCharacterId: 1, remainingSeconds: 600, expiresAt: Date.now() + 600000, modifiers: { hpBonus: 5 } }] });
    assert.equal(f.rest('long').status, 200);
    assert.equal(f.vitals().hp, 30);
  });
});

test('after a Short Rest the player spends Hit Dice one by one', () => {
  using({ hp: 5, tempHp: 3, hitDice: 3 }, f => {
    assert.match(f.spend(8).error, /po krótkim odpoczynku/);
    assert.equal(f.rest('short').status, 200);
    assert.deepEqual([f.vitals().hp, f.vitals().tempHp, f.vitals().hitDice], [5, 3, 3]);
    for (const roll of [0, 11, 2.5, '8', null, undefined]) assert.equal(f.spend(roll).status, 409, String(roll));
    const version = resourceState(f.db, 1).version;
    const first = f.spend(8);
    assert.equal(first.status, 200, first.error);
    assert.equal(first.healed, 10);
    assert.deepEqual([f.vitals().hp, f.vitals().hitDice], [15, 2]);
    assert.equal(first.spellcasting.hitDice.remaining, 2);
    // A repeated request from a slow connection cannot spend a second die.
    assert.equal(f.spend(8, { version }).status, 409);
    assert.equal(f.spend(10).healed, 12);
    // Never above the maximum.
    assert.equal(f.spend(10).healed, 3);
    assert.match(f.spend(10).error, /nie masz już/i);
    assert.deepEqual([f.vitals().hp, f.vitals().tempHp, f.vitals().hitDice], [30, 3, 0]);
  });
  using({ hp: 30 }, f => { f.rest('short'); assert.match(f.spend(5).error, /pełne PW/); assert.equal(f.vitals().hitDice, 5); });
});

test('a Hit Die restores at least 1 Hit Point despite a low Constitution', () => {
  using({ hp: 5, con: 3 }, f => { f.rest('short'); assert.equal(f.spend(2).healed, 1); });
});

test('Hit Dice stay closed to other players, during combat and after later events', () => {
  const later = [f => f.rest('time'), f => f.rest('long'), f => { f.start(); f.call('end'); }];
  for (const event of later) using({ hp: 5 }, f => {
    f.rest('short');
    assert.equal(f.spend(5, { user: f.other }).status, 404);
    assert.equal(f.spend(5, { user: f.gm }).status, 404);
    event(f);
    f.edit(1, { hp: 5 });
    assert.match(f.spend(5).error, /po krótkim odpoczynku/);
  });
  using({ hp: 5 }, f => {
    f.rest('short'); f.start();
    assert.match(f.spend(5).error, /walki/);
    assert.equal(f.rest('short').status, 409);
  });
});

test('a statistics form opened before the rest cannot overwrite the restored values', () => {
  using({ hp: 5 }, f => {
    const statistics = (method, body) => { let result; handleStatistics(f.db, f.player, '/api/characters/1/statistics', method, body, (status, data) => { result = { status, ...data }; }); return result; };
    const opened = statistics('GET');
    f.rest('long');
    assert.equal(statistics('POST', { ...opened.statistics, expectedRevision: opened.revision }).status, 409);
    assert.equal(f.vitals().hp, 30);
  });
});

test('Tireless lowers a level 10 Ranger’s Exhaustion after a Short Rest', () => {
  for (const [name, level, after] of [['Łowca (Ranger)', 10, 1], ['Łowca (Ranger)', 9, 2], ['Wojownik (Fighter)', 10, 2]]) using({ exhaustion: 2 }, f => {
    f.db.prepare('UPDATE characters SET class = ?, level = ? WHERE id = 1').run(name, level);
    saveResources(f.db, 1, { ...resourceState(f.db, 1), exhaustion: 2 });
    f.rest('short');
    assert.deepEqual([resourceState(f.db, 1).exhaustion, f.vitals().exhaustion], [after, after], `${name} ${level}`);
  });
});
