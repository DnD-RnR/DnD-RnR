import { test } from 'node:test';
import assert from 'node:assert/strict';
import { battleFixture } from './test-fixtures/battle.mjs';
import { completeRest, restRequestWithRations } from './test-fixtures/rest.mjs';
import { handleGmVitals } from './gm-vitals.mjs';
import { resourceState, saveResources } from './spell-resources.mjs';
import { handleStatistics } from './statistics.mjs';
import { handleGames } from './games.mjs';

function using(check) {
  const f = battleFixture({});
  const call = (handler, path, method, body, user) => { let result; assert.equal(handler(f.db, user, path, method, body, (status, data) => { result = { status, ...data }; }), true); return result; };
  const vitals = (body, user = f.gm) => call(handleGmVitals, '/api/games/1/vitals', 'POST', { characterId: 1, version: resourceState(f.db, 1).version, ...body }, user);
  const rest = type => call(completeRest, '/api/games/1/spell-rest', 'POST', restRequestWithRations(f.db, type, [1, 2]), f.gm);
  const sheet = body => call(handleStatistics, '/api/characters/1/statistics', body ? 'POST' : 'GET', body, f.player);
  const values = () => JSON.parse(f.db.prepare('SELECT data FROM character_statistics WHERE character_id = 1').get().data).values;
  const set = change => f.db.prepare('UPDATE character_statistics SET data = json_patch(data, ?) WHERE character_id = 1').run(JSON.stringify({ values: change }));
  try { check({ ...f, vitals, rest, sheet, values, set, games: () => call(handleGames, '/api/games/1', 'GET', undefined, f.gm) }); } finally { f.db.close(); }
}

test('a Long Rest restores a lowered Hit Point maximum and ability scores, a Short Rest does not', () => using(({ vitals, rest, sheet, values, games }) => {
  assert.equal(vitals({ stat: 'maxHp', amount: 6 }).status, 200);
  assert.equal(vitals({ stat: 'maxHp', amount: 4 }).status, 200);
  assert.deepEqual(vitals({ stat: 'str', amount: 3 }).reductions, [{ stat: 'maxHp', label: 'Maksimum PW', amount: 10 }, { stat: 'str', label: 'Siła', amount: 3 }]);
  assert.deepEqual([values().hp, values().maxHp, values().str], [20, 20, 13]);
  assert.equal(sheet().effective.reductions.length, 2);
  assert.equal(games().members[0].reductions.length, 2);

  assert.equal(rest('short').status, 200);
  assert.deepEqual([values().hp, values().maxHp, values().str], [20, 20, 13]);
  assert.equal(rest('long').status, 200);
  assert.deepEqual([values().hp, values().maxHp, values().str], [30, 30, 16]);
  assert.deepEqual(sheet().effective.reductions, []);
  // Nothing is given back twice.
  rest('long');
  assert.deepEqual([values().maxHp, values().str], [30, 16]);
}));

test('restoring keeps empty values empty and skips a character at 0 Hit Points', () => {
  using(({ vitals, rest, values, set }) => {
    vitals({ stat: 'maxHp', amount: 5 });
    set({ hp: null });
    rest('long');
    assert.deepEqual([values().hp ?? null, values().maxHp], [null, 30]);
    set({ con: null });
    assert.match(vitals({ stat: 'con', amount: 1 }).error, /uzupełnij.*Kondycja/);
  });
  using(({ vitals, rest, values, set }) => {
    vitals({ stat: 'maxHp', amount: 5 });
    set({ hp: 0 });
    rest('long');
    assert.deepEqual([values().hp, values().maxHp], [0, 25]);
  });
});

test('a value typed in by the player becomes the new normal value', () => using(({ vitals, rest, sheet, values, db }) => {
  // The sheet form also needs complete choices, so check the stored effect directly.
  vitals({ stat: 'maxHp', amount: 5 }); vitals({ stat: 'dex', amount: 2 });
  const { statistics, revision } = sheet();
  statistics.values.maxHp = 28;
  const saved = sheet({ ...statistics, expectedRevision: revision });
  assert.equal(saved.status, 200, saved.error);
  assert.deepEqual(resourceState(db, 1).reductions, { dex: 2 });
  rest('long');
  assert.deepEqual([values().maxHp, values().hp, values().dex], [28, 28, 12]);
}));

test('the GM can undo a reduction, and wrong requests change nothing', () => using(({ vitals, values, db, player, start }) => {
  const before = values(), stateBefore = resourceState(db, 1);
  for (const body of [{ stat: 'maxHp', amount: 30 }, { stat: 'maxHp', amount: 0 }, { stat: 'maxHp', amount: -5 }, { stat: 'str', amount: 1.5 }, { stat: 'hp', amount: 1 }, { stat: '__proto__', amount: 1 }, { restore: true }, {}])
    assert.equal(vitals(body).status, 409, JSON.stringify(body));
  assert.equal(vitals({ stat: 'str', amount: 1, version: -1 }).status, 409);
  assert.equal(vitals({ stat: 'str', amount: 1 }, player).status, 404);
  assert.equal(vitals({ stat: 'str', amount: 1 }, { id: 4, role: 'gm' }).status, 404);
  assert.equal(vitals({ stat: 'str', amount: 1, characterId: 99 }).status, 404);
  assert.deepEqual(values(), before);
  assert.deepEqual(resourceState(db, 1), stateBefore);

  vitals({ stat: 'str', amount: 4 });
  assert.deepEqual(vitals({ restore: true }).reductions, []);
  assert.equal(values().str, 16);
  start();
  assert.match(vitals({ stat: 'str', amount: 1 }).error, /walk/);
}));

test('in combat the reduction works at once and only the GM may record it', () => using(({ call, start, player, values, db }) => {
  const [hero, ogre] = start().battle.fighters;
  const reduce = (body, user) => call('act', { kind: 'reduced-values', targetId: hero.id, ...body }, user);
  assert.equal(reduce({ stat: 'str', amount: 4 }, player).status, 409);
  assert.equal(reduce({ stat: 'str', amount: 4, targetId: ogre.id }).status, 409);
  const weaker = reduce({ stat: 'str', amount: 4 }).battle.fighters[0];
  const attack = fighter => fighter.attacks.find(entry => entry.id === '1');
  assert.deepEqual([attack(weaker).bonus, attack(weaker).damageBonus], [attack(hero).bonus - 2, attack(hero).damageBonus - 2]);
  assert.equal(weaker.saves.str, hero.saves.str - 2);
  assert.equal(weaker.ac, hero.ac);
  const drained = reduce({ stat: 'maxHp', amount: 12 }).battle.fighters[0];
  assert.deepEqual([drained.hp, drained.maxHp, drained.reductions.length], [18, 18, 2]);
  assert.deepEqual([values().hp, values().maxHp], [18, 18]);
  const restored = reduce({ restore: true }).battle.fighters[0];
  assert.deepEqual([restored.hp, restored.maxHp, attack(restored).bonus], [18, 30, attack(hero).bonus]);
  assert.equal(resourceState(db, 1).reductions, undefined);
}));

test('Aid does not hide the lowered maximum', () => using(({ vitals, values, db }) => {
  saveResources(db, 1, { ...resourceState(db, 1), activeEffects: [{ id: 'a', castingId: 'c', spellId: 'aid', name: 'Aid', level: 2, remainingSeconds: 600, modifiers: { hpBonus: 5 } }] });
  vitals({ stat: 'maxHp', amount: 10 });
  assert.equal(values().maxHp, 20);
  assert.equal(values().hp, 25);
}));

test('only the GM awards Heroic Inspiration, one at a time, also during a battle', () => using(({ call, start, vitals, player, db }) => {
  const has = () => Boolean(resourceState(db, 1).heroicInspirationAvailable);
  assert.equal(vitals({ inspiration: true }, player).status, 404);
  for (const inspiration of [false, 'tak', 1, null]) assert.equal(vitals({ inspiration }).status, 409, String(inspiration));
  assert.equal(vitals({ inspiration: true, version: -1 }).status, 409);
  assert.equal(has(), false);
  assert.equal(vitals({ inspiration: true }).status, 200);
  assert.match(vitals({ inspiration: true }).error, /ma już/);
  assert.equal(vitals({ inspiration: false }).status, 200);
  const [hero, ogre] = start().battle.fighters;
  const award = (available, user, targetId = hero.id) => call('act', { kind: 'award-inspiration', targetId, available }, user);
  assert.equal(award(true, player).status, 409);
  assert.equal(award(true, undefined, ogre.id).status, 409);
  assert.equal(has(), false);
  assert.equal(award(true).battle.fighters[0].spellcasting.species.heroicInspirationAvailable, true);
  assert.equal(award(true).status, 409);
  assert.equal(award(false).status, 200);
  assert.equal(has(), false);
}));
