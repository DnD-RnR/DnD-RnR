import { wholeRest } from './test-fixtures/rest.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { openDatabase } from './db.mjs';
import { createApp } from './index.mjs';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { statisticsSummary } from './statistics-summary.mjs';
import { emptyStatistics } from './statistics.mjs';
import { handleSpellResources, resourceState, saveResources } from './spell-resources.mjs';

test('GM numeric summaries match character modifiers, proficiencies and manual overrides', () => {
  const character = { class: 'Bard', species: 'Elf', background: 'Mędrzec (Sage)', level: 1, subclass: '' };
  const statistics = emptyStatistics();
  Object.assign(statistics.values, { str: 10, dex: 16, con: 12, int: 8, wis: 14, cha: 18, hp: 0, ac: 14, tempHp: 3, initiativeBonus: 2, spellBonus: 1, spellDcBonus: 2 });
  statistics.skills.perception = 2;
  const summary = statisticsSummary(character, statistics);
  assert.equal(summary.hp, 0);
  assert.equal(summary.maxHp, 9);
  assert.equal(summary.ac, 13);
  assert.equal(summary.speed, 30);
  assert.equal(summary.initiative, 3);
  assert.equal(summary.proficiency, 2);
  assert.equal(summary.passivePerception, 16);
  assert.equal(summary.savingThrows.dex, 5);
  assert.equal(summary.savingThrows.cha, 6);
  assert.equal(summary.skills.perception, 6);
  assert.equal(summary.spellAttack, 6);
  assert.equal(summary.spellDc, 14);
  assert.deepEqual(summary.abilities.int, { score: 8, modifier: -1 });
  assert.equal(summary.notes, undefined);
  statistics.values.maxHp = 24; statistics.values.speed = 0;
  const overridden = statisticsSummary(character, statistics);
  assert.equal(overridden.maxHp, 24);
  assert.equal(overridden.speed, 0);
  const missing = statisticsSummary(character, null);
  assert.equal(missing.hp, null);
  assert.equal(missing.initiative, null);
  assert.equal(missing.passivePerception, null);
  assert.equal(missing.spellAttack, null);
  assert.equal(missing.spellDc, null);
});

test('initiative follows Dexterity and automatic Alert bonus, ignoring legacy manual values', () => {
  const character = { class: 'Bard', species: 'Elf', background: 'Przestępca (Criminal)', level: 1, subclass: '' };
  const statistics = emptyStatistics();
  assert.equal(Object.hasOwn(statistics.values, 'initiativeBonus'), false);
  Object.assign(statistics.values, { dex: 16, initiativeBonus: 12 });
  assert.equal(statisticsSummary(character, statistics).initiative, 5);
  statistics.values.dex = 8;
  assert.equal(statisticsSummary(character, statistics).initiative, 1);
  statistics.values.dex = null;
  assert.equal(statisticsSummary(character, statistics).initiative, null);
});

function seed(db) {
  for (const [id, role] of [[1, 'gm'], [2, 'gm'], [3, 'player'], [4, 'player'], [5, 'player'], [6, 'admin']]) {
    db.prepare('INSERT INTO users (id, username, name, password, role) VALUES (?, ?, ?, ?, ?)').run(id, `user${id}`, `User ${id}`, 'unused', role);
    db.prepare('INSERT INTO sessions (token, user_id, expires) VALUES (?, ?, ?)').run(createHash('sha256').update(`test-${id}`).digest('hex'), id, Date.now() + 60000);
  }
  db.exec(`INSERT INTO games (id, gm_id, name) VALUES (1, 1, 'First game'), (2, 2, 'Second game');
    INSERT INTO characters (id, user_id, name, class) VALUES (1, 3, 'Hero', 'Bard'), (2, 4, 'Invited', 'Bard'), (3, 3, 'Second hero', 'Bard'), (4, 3, 'Unassigned', 'Bard'), (5, 4, 'Other hero', 'Bard');
    INSERT INTO game_members (id, game_id, character_id, status) VALUES (1, 1, 1, 'accepted'), (2, 1, 2, 'pending'), (3, 2, 3, 'accepted'), (4, 1, 5, 'accepted');`);
}

test('GM can award the ring and dagger, and their effects follow equipment ownership', async () => {
  const db = openDatabase(':memory:');
  seed(db);
  const stats = emptyStatistics();
  Object.assign(stats.values, { str: 10, dex: 12, con: 14, int: 10, wis: 10, cha: 16, hp: 24, maxHp: 24 });
  for (const id of [1, 5]) db.prepare('INSERT INTO character_statistics VALUES (?, ?)').run(id, JSON.stringify(stats));
  db.prepare('INSERT INTO game_monster_entries VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(1, 'dummy', 'Dummy', 30, 11, 30, '', '{}');
  const app = createApp(db);
  await new Promise(resolve => app.listen(0, '127.0.0.1', resolve));
  async function request(path, userId, body) {
    const response = await fetch(`http://127.0.0.1:${app.address().port}/api${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { Origin: 'http://127.0.0.1:5173', 'Content-Type': 'application/json', Cookie: `session=test-${userId}` },
      body: JSON.stringify(body),
    });
    const data = await response.json();
    assert.ok(response.ok, `${path}: ${JSON.stringify(data)}`);
    return data;
  }
  try {
    const { items: catalog } = await request('/items', 1);
    const ring = catalog.find(item => item.name === 'Ring of Protection');
    const dagger = catalog.find(item => item.name === 'Dagger of Gleaming');
    assert.ok(ring && dagger);
    await request('/games/1/equipment', 1, { characterId: 1, itemId: ring.id, quantity: 1 });
    await request('/games/1/equipment', 1, { characterId: 1, itemId: dagger.id, quantity: 2 });
    const { items } = await request('/characters/1/inventory', 3);
    const ringPath = `/characters/1/inventory/${items.find(item => item.name === ring.name).id}`;
    assert.equal((await request('/characters/1/statistics', 3)).effective.ac, 11);
    await request(`${ringPath}/equip`, 3, { slot: 'ring-right' });
    assert.equal((await request('/characters/1/statistics', 3)).effective.ac, 12);
    assert.equal((await request('/games/1', 1)).members.find(member => member.characterId === 1).statistics.ac, 12);

    const daggerId = items.find(item => item.name === dagger.name).id;
    await request(`/characters/1/inventory/${daggerId}/transfer`, 3, { recipientId: 5, quantity: 1 });
    const { items: received } = await request('/characters/5/inventory', 4);
    const [receivedDagger] = received;
    assert.equal(receivedDagger.weapon.id, 'dagger');
    assert.deepEqual(receivedDagger.weapon.extraDamage, { dice: 2, sides: 4, type: 'promieniste' });
    await request(`/characters/5/inventory/${receivedDagger.id}/equip`, 4, { slot: 'main-hand' });

    const { sessionId } = await request('/games/1/sessions/start', 1, {});
    for (const [characterId, userId] of [[1, 3], [5, 4]]) await request(`/characters/${characterId}/session/join`, userId, { sessionId });
    const { battle: started } = await request('/games/1/battle/start', 1, { sessionId, version: 0, fighters: [
      { memberId: 4, initiative: 20 }, { memberId: 1, initiative: 10 }, { enemyId: 'dummy', initiative: 5 },
    ] });
    assert.equal(started.fighters.find(f => f.characterId === 1).ac, 12);
    assert.equal(started.fighters[0].attacks[0].name, dagger.name);
    const enemyId = started.fighters.find(f => !f.characterId).id;
    const { battle: hit } = await request('/games/1/battle/act', 4, {
      sessionId, version: started.version, kind: 'attack', slot: 'action', attackId: String(receivedDagger.id), targetId: enemyId, roll: 15,
    });
    await request('/games/1/battle/act', 4, { sessionId, version: hit.version, kind: 'damage', rolls: [3], extraDamageRolls: [2, 4] });
    const { battle: afterDamage } = await request('/games/1/battle', 1);
    assert.equal(afterDamage.fighters.find(f => f.id === enemyId).hp, 20);

    const blocked = await fetch(`http://127.0.0.1:${app.address().port}/api${ringPath}/unequip`, {
      method: 'POST', headers: { Origin: 'http://127.0.0.1:5173', 'Content-Type': 'application/json', Cookie: 'session=test-3' }, body: '{}',
    });
    assert.equal(blocked.status, 409);
    const { battle: ringTurn } = await request('/games/1/battle/next', 4, { sessionId, version: afterDamage.version });
    await request('/games/1/battle/act', 3, { sessionId, version: ringTurn.version, kind: 'equipment', itemId: Number(ringPath.split('/').at(-1)), change: 'unequip', mode: 'interact' });
    assert.equal((await request('/characters/1/statistics', 3)).effective.ac, 11);
    const { battle: afterUnequip } = await request('/games/1/battle', 1);
    assert.equal(afterUnequip.fighters.find(f => f.characterId === 1).ac, 11);
  } finally {
    app.closeAllConnections();
    await new Promise(resolve => app.close(resolve));
    db.close();
  }
});

test('GM removes selected inventory quantities only from accepted members of their game', async () => {
  const db = openDatabase(':memory:'); seed(db);
  db.exec(`INSERT INTO character_items (id, character_id, name, quantity, slot, equipped) VALUES
    (1, 1, 'Arrows', 10, 'backpack', 0), (2, 1, 'Rings', 2, 'ring-left', 1),
    (3, 2, 'Pending item', 3, 'backpack', 0), (4, 3, 'Other game', 3, 'backpack', 0);`);
  const app = createApp(db);
  await new Promise(resolve => app.listen(0, '127.0.0.1', resolve));
  async function remove(body, userId = 1, gameId = 1) {
    return fetch(`http://127.0.0.1:${app.address().port}/api/games/${gameId}/equipment/remove`, { method: 'POST', headers: { Origin: 'http://127.0.0.1:5173', 'Content-Type': 'application/json', Cookie: userId ? `session=test-${userId}` : '' }, body: JSON.stringify(body) });
  }
  const body = { characterId: 1, itemId: 1, quantity: 3 };
  try {
    assert.equal((await remove(body, null)).status, 401);
    for (const userId of [2, 3, 4, 6]) assert.equal((await remove(body, userId)).status, 404);
    for (const quantity of [0, -1, 1.5, '1', null, 10000]) assert.equal((await remove({ ...body, quantity })).status, 400);
    assert.equal((await remove({ ...body, quantity: 11 })).status, 409);
    assert.equal((await remove({ ...body, characterId: 5 })).status, 404);
    assert.equal((await remove({ ...body, characterId: 2, itemId: 3 })).status, 404);
    assert.equal((await remove({ ...body, characterId: 3, itemId: 4 })).status, 404);
    assert.equal((await remove(body)).status, 200);
    assert.equal(db.prepare('SELECT quantity FROM character_items WHERE id = 1').get().quantity, 7);
    assert.equal((await remove({ ...body, quantity: 8 })).status, 409);
    assert.equal((await remove({ ...body, quantity: 7 })).status, 200);
    assert.equal(db.prepare('SELECT id FROM character_items WHERE id = 1').get(), undefined);
    assert.equal((await remove(body)).status, 404);
    assert.equal((await remove({ ...body, itemId: 2, quantity: 1 })).status, 200);
    assert.equal(db.prepare('SELECT equipped FROM character_items WHERE id = 2').get().equipped, 1);
    assert.equal((await remove({ ...body, itemId: 2, quantity: 1 })).status, 200);
    assert.equal(db.prepare('SELECT id FROM character_items WHERE id = 2').get(), undefined);
    db.prepare('DELETE FROM game_members WHERE id = 3').run();
    assert.equal((await remove({ characterId: 3, itemId: 4, quantity: 1 }, 2, 2)).status, 404);
    assert.equal(db.prepare('SELECT quantity FROM character_items WHERE id = 4').get().quantity, 3);
  } finally { await new Promise(resolve => app.close(resolve)); db.close(); }
});

test('a long rest consumes the GM’s selection of shared food only when it covers every participant', async () => {
  const db = openDatabase(':memory:');
  seed(db);
  db.exec(`INSERT INTO game_members (id, game_id, character_id, status) VALUES (5, 1, 4, 'accepted');
    INSERT INTO character_items (id, character_id, name, quantity, slot, equipped) VALUES
      (1, 1, 'Rations', 1, 'backpack', 0), (2, 4, 'Rations', 10, 'backpack', 0), (3, 1, 'Rations', 10, 'belt', 1);`);
  for (const id of [1, 5]) {
    const state = resourceState(db, id);
    state.spent[0] = 1;
    saveResources(db, id, state);
  }
  const app = createApp(db);
  await new Promise(resolve => app.listen(0, '127.0.0.1', resolve));
  async function request(path, body, userId = 1) {
    const response = await fetch(`http://127.0.0.1:${app.address().port}/api${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { Origin: 'http://127.0.0.1:5173', 'Content-Type': 'application/json', Cookie: `session=test-${userId}` },
      body: JSON.stringify(body),
    });
    return { status: response.status, ...await response.json() };
  }
  const plan = async () => (await request('/games/1')).longRest;
  const rest = (body, userId) => wholeRest(request, body, userId);
  const itemQuantity = id => db.prepare('SELECT quantity FROM character_items WHERE id = ?').get(id)?.quantity;
  try {
    const { sessionId } = await request('/games/1/sessions/start', {});
    assert.equal((await request('/characters/1/session/join', { sessionId }, 3)).status, 200);
    assert.equal((await request('/characters/5/session/join', { sessionId }, 4)).status, 200);
    const scarce = await plan();
    assert.equal(scarce.requiredUnits, 2000);
    assert.equal(scarce.availableUnits, 1000);
    const ration = { itemId: 1, quantity: 1 };
    assert.equal((await rest({ rest: 'long', intervalConfirmed: true, version: scarce.version, food: [ration] })).status, 409);
    assert.equal(resourceState(db, 1).spent[0], 1);
    assert.equal(itemQuantity(1), 1);
    assert.equal((await rest({ rest: 'short' })).status, 200);
    assert.equal((await plan()).version, scarce.version);

    const loaf = await request('/items', { name: 'Chleb', slot: 'backpack', rationUnits: 250 }, 6);
    assert.equal(loaf.status, 201);
    assert.equal((await request('/games/1/equipment', { itemId: loaf.id, characterId: 1, quantity: 32 })).status, 201);
    const stocked = await plan();
    const bread = stocked.food.find(item => item.name === 'Chleb');
    assert.equal(bread.rationUnits, 250);
    assert.equal((await request(`/characters/1/inventory/${bread.id}/transfer`, { recipientId: 5, quantity: 1 }, 3)).status, 200);
    assert.equal((await request(`/items/${loaf.id}/rations`, { rationUnits: 100 })).status, 403);
    assert.equal((await request(`/items/${loaf.id}/rations`, { rationUnits: -1 }, 6)).status, 400);
    assert.equal((await request(`/items/${loaf.id}/rations`, { rationUnits: 100 }, 6)).status, 200);
    const current = await plan();
    assert.equal(current.availableUnits, 4200);
    assert.equal(current.food.find(item => item.characterId === 5).rationUnits, 100);
    const selectedBread = { itemId: bread.id, quantity: 10 };
    const body = { rest: 'long', intervalConfirmed: true, version: current.version, food: [ration, selectedBread] };
    assert.equal((await rest(body, 3)).status, 404);
    assert.equal((await rest({ ...body, food: [ration, { ...selectedBread, quantity: 9 }] })).status, 409);
    assert.equal((await rest({ ...body, food: [ration, { ...selectedBread, quantity: 32 }] })).status, 409);
    assert.equal((await rest({ ...body, food: [ration, selectedBread, selectedBread] })).status, 400);
    assert.equal((await rest({ ...body, food: [ration, selectedBread, { itemId: 2, quantity: 1 }] })).status, 409);
    assert.equal((await plan()).version, current.version);
    assert.deepEqual([1, 5].map(id => resourceState(db, id).spent[0]), [1, 1]);

    const { restId, step } = await request('/games/1/spell-rest', { rest: 'start', kind: 'long', intervalConfirmed: true });
    const before = [1, 5].map(id => resourceState(db, id));
    db.exec(`CREATE TRIGGER fail_rest BEFORE UPDATE ON character_spell_resources WHEN NEW.character_id = 5
      BEGIN SELECT RAISE(ABORT, 'rest write failed'); END;`);
    assert.throws(() => handleSpellResources(db, { id: 1, role: 'gm' }, '/api/games/1/spell-rest', 'POST', { ...body, rest: 'finish', restId, step }, () => {}), /rest write failed/);
    db.exec('DROP TRIGGER fail_rest');
    assert.deepEqual([1, 5].map(id => resourceState(db, id)), before);
    assert.equal((await plan()).version, current.version);

    assert.equal((await request('/games/1/spell-rest', { rest: 'abandon', restId, step })).status, 200);
    assert.deepEqual(await rest(body), { status: 200, restored: 2, consumedUnits: 2000 });
    assert.deepEqual([1, 5].map(id => resourceState(db, id).spent[0]), [0, 0]);
    assert.equal(itemQuantity(1), undefined);
    assert.equal(itemQuantity(bread.id), 21);
    assert.equal(itemQuantity(2), 10);
    assert.equal(itemQuantity(3), 10);
    assert.equal((await plan()).availableUnits, 2200);
    assert.match((await rest(body)).error, /zapasy się zmieniły/);
    assert.equal(itemQuantity(bread.id), 21);
  } finally { app.closeAllConnections(); await new Promise(resolve => app.close(resolve)); db.close(); }
});

test('dry corn is granted, transferred and spent on a long rest in kilograms', async () => {
  const db = openDatabase(':memory:'); seed(db);
  const app = createApp(db);
  await new Promise(resolve => app.listen(0, '127.0.0.1', resolve));
  async function request(path, body, userId = 1) {
    const response = await fetch(`http://127.0.0.1:${app.address().port}/api${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { Origin: 'http://127.0.0.1:5173', 'Content-Type': 'application/json', Cookie: `session=test-${userId}` },
      body: JSON.stringify(body),
    });
    return { status: response.status, ...await response.json() };
  }
  try {
    const { items: catalog } = await request('/items');
    const corn = catalog.find(item => item.name === 'Ziarno kukurydzy');
    assert.equal(corn.quantityUnit, 'kg');
    assert.equal(corn.cost, '2 CP/kg');
    assert.equal(corn.rationUnits, 250);

    const { sessionId } = await request('/games/1/sessions/start', {});
    assert.equal((await request('/characters/1/session/join', { sessionId }, 3)).status, 200);
    assert.equal((await request('/games/1/equipment/batch', { characterIds: [1], items: [{ itemId: corn.id, quantity: 5 }] })).status, 201);
    const inventoryPath = '/characters/1/inventory';
    const { items: [stack] } = await request(inventoryPath, undefined, 3);
    assert.equal(stack.quantity, 5);
    assert.equal(stack.quantityUnit, 'kg');
    assert.equal((await request(`${inventoryPath}/${stack.id}/transfer`, { recipientId: 5, quantity: 1 }, 3)).status, 200);
    const { items: [received] } = await request('/characters/5/inventory', undefined, 4);
    assert.equal(received.quantity, 1);
    assert.equal(received.quantityUnit, 'kg');

    const { longRest, members } = await request('/games/1');
    const gmInventory = members.find(member => member.characterId === 1).items[0];
    assert.equal(gmInventory.quantityUnit, 'kg');
    assert.equal(gmInventory.cost, '2 CP/kg');
    assert.equal(longRest.availableUnits, 1000);
    assert.equal(longRest.food[0].quantityUnit, 'kg');
    const rest = quantity => wholeRest(request, { rest: 'long', intervalConfirmed: true, version: longRest.version, food: [{ itemId: stack.id, quantity }] });
    assert.equal((await rest(3)).status, 409);
    assert.deepEqual(await rest(4), { status: 200, restored: 1, consumedUnits: 1000 });
    assert.deepEqual((await request(inventoryPath, undefined, 3)).items, []);
  } finally { app.closeAllConnections(); await new Promise(resolve => app.close(resolve)); db.close(); }
});

test('GM snapshot matches separate endpoints and preserves ownership restrictions', async () => {
  const db = openDatabase(':memory:'); seed(db);
  const app = createApp(db);
  await new Promise(resolve => app.listen(0, '127.0.0.1', resolve));
  const request = (path, id = 1) => fetch(`http://127.0.0.1:${app.address().port}/api${path}`, {
    headers: { Cookie: `session=test-${id}` },
  });
  try {
    const snapshot = await (await request('/games/1/snapshot')).json();
    const game = await (await request('/games/1')).json();
    assert.deepEqual(snapshot, { ...game,
      ...await (await request('/items')).json(), ...await (await request('/armors')).json() });
    for (const id of [2, 3, 6]) assert.equal((await request('/games/1/snapshot', id)).status, 404);
    assert.equal((await request('/games/999/snapshot')).status, 404);
  } finally { app.closeAllConnections(); await new Promise(resolve => app.close(resolve)); db.close(); }
});

test('GM awards several catalog entries and splits a gold pool among selected characters', async () => {
  const db = openDatabase(':memory:'); seed(db);
  const app = createApp(db);
  await new Promise(resolve => app.listen(0, '127.0.0.1', resolve));
  const request = (path, userId = 1, body) => fetch(`http://127.0.0.1:${app.address().port}/api${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { Origin: 'http://127.0.0.1:5173', 'Content-Type': 'application/json', Cookie: `session=test-${userId}` },
    body: JSON.stringify(body),
  });
  const equipmentPath = '/games/1/equipment';
  const award = (body, userId) => request(`${equipmentPath}/batch`, userId, body);
  try {
    const start = await request('/games/1/sessions/start', 1, {});
    assert.equal(start.status, 201);
    const { sessionId } = await start.json();
    assert.equal((await request('/characters/1/session/join', 3, { sessionId })).status, 200);
    const response = await request(equipmentPath);
    assert.equal(response.status, 200);
    const catalog = await response.json();
    assert.deepEqual(catalog.members.map(member => [member.characterId, member.participating]), [[1, 1], [5, 0]]);
    assert.ok(catalog.weapons.some(weapon => weapon.id === 'shortbow'));
    assert.ok(catalog.armors.some(armor => armor.id === 'shield'));
    const acid = catalog.items.find(item => item.name === 'Kwas');
    const body = { characterIds: [5, 1], items: [
      { itemId: acid.id, quantity: 2 }, { weaponId: 'shortbow', quantity: 1 }, { armorId: 'shield', quantity: 1 },
    ], gold: 101 };

    for (const userId of [2, 3, 6]) {
      assert.equal((await request(equipmentPath, userId)).status, 404);
      assert.equal((await award(body, userId)).status, 404);
    }
    assert.equal((await award({ ...body, characterIds: [1, 2] })).status, 404);
    assert.equal((await award({ ...body, characterIds: [1, 3] })).status, 404);
    assert.equal((await award({ ...body, items: [...body.items, { weaponId: 'missing', quantity: 1 }] })).status, 404);
    assert.equal((await award({ ...body, characterIds: [1, 1] })).status, 400);
    assert.equal((await award({ ...body, gold: 20_000 })).status, 400);
    assert.equal((await award({ ...body, gold: 1.5 })).status, 400);
    assert.equal((await award({ characterIds: [1] })).status, 400);
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM character_items').get().count, 0);

    assert.equal((await award(body)).status, 201);
    for (const [characterId, playerId, share] of [[1, 3, 50], [5, 4, 51]]) {
      const inventoryPath = `/characters/${characterId}/inventory`;
      const { items } = await (await request(inventoryPath, playerId)).json();
      assert.equal(items.length, 4);
      assert.ok(items.every(item => item.equipped === 0));
      assert.equal(items.find(item => item.name === acid.name).quantity, 2);
      assert.equal(items.find(item => item.armor?.id === 'shield').slot, 'off-hand');
      assert.equal(items.find(item => item.name === 'Złoto (GP)').quantity, share);
      const bow = items.find(item => item.weapon?.id === 'shortbow');
      assert.equal(bow.weapon.damage, '1d6');
      assert.equal((await request(`${inventoryPath}/${bow.id}/equip`, playerId, {})).status, 200);
      assert.equal(db.prepare('SELECT equipped FROM character_items WHERE id = ?').get(bow.id).equipped, 1);
    }

    assert.equal((await award({ characterIds: [5, 1], gold: 1 })).status, 201);
    const gold = db.prepare("SELECT character_id, quantity FROM character_items WHERE source_id = 'gold-piece' ORDER BY character_id, id");
    assert.deepEqual(gold.all().map(row => [row.character_id, row.quantity]), [[1, 50], [5, 52]]);
    assert.equal((await award({ characterIds: [1], gold: 9999 })).status, 201);
    assert.deepEqual(gold.all().map(row => [row.character_id, row.quantity]), [[1, 50], [1, 9999], [5, 52]]);
  } finally { app.closeAllConnections(); await new Promise(resolve => app.close(resolve)); db.close(); }
});

test('the Dungeoneer’s Pack grants its individual items in both equipment routes', async () => {
  const db = openDatabase(':memory:'); seed(db);
  const app = createApp(db);
  await new Promise(resolve => app.listen(0, '127.0.0.1', resolve));
  const request = (path, body) => fetch(`http://127.0.0.1:${app.address().port}/api/games/1/equipment${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { Origin: 'http://127.0.0.1:5173', 'Content-Type': 'application/json', Cookie: 'session=test-1' },
    body: JSON.stringify(body),
  });
  try {
    const { items } = await (await request('')).json();
    const pack = items.find(item => item.name === 'Zestaw jaskiniołaza');
    const contents = [
      ['backpack', 1], ['caltrops', 1], ['crowbar', 1], ['oil', 2], ['rations', 10],
      ['rope', 1], ['tinderbox', 1], ['torch', 10], ['waterskin', 1],
    ];
    assert.deepEqual(pack.contents, contents.map(([sourceId, quantity]) => ({ sourceId, quantity })));
    const batch = { characterIds: [1, 5], items: [{ itemId: pack.id, quantity: 2 }] };
    assert.equal((await request('/batch', { ...batch, items: Array(26).fill(batch.items[0]) })).status, 400);
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM character_items').get().count, 0);

    assert.equal((await request('/batch', batch)).status, 201);
    const inventory = db.prepare(`SELECT i.source_id, i.quantity, c.source_id AS catalog_source_id FROM character_items i
      JOIN item_catalog c ON c.id = i.catalog_item_id WHERE i.character_id = ? ORDER BY i.id`);
    for (const id of batch.characterIds) {
      assert.deepEqual(inventory.all(id).map(row => [row.source_id, row.quantity, row.catalog_source_id]),
        contents.map(([sourceId, quantity]) => [sourceId, 2 * quantity, sourceId]));
    }

    assert.equal((await request('', { characterId: 1, itemId: pack.id, quantity: 1000 })).status, 201);
    const rations = inventory.all(1).filter(row => row.source_id === 'rations');
    assert.deepEqual(rations.map(row => row.quantity), [20, 9999, 1]);
  } finally { app.closeAllConnections(); await new Promise(resolve => app.close(resolve)); db.close(); }
});

test('GM event stream reports relevant mutations and stops after logout', async () => {
  const db = openDatabase(':memory:'); seed(db);
  const app = createApp(db);
  await new Promise(resolve => app.listen(0, '127.0.0.1', resolve));
  const controller = new AbortController();
  async function request(path, body, userId) {
    if (/\/statistics$/.test(path) && body && typeof body === 'object') {
      const current = await (await request(path, undefined, userId)).json();
      body = { ...body, expectedRevision: current.revision };
    }
    return fetch(`http://127.0.0.1:${app.address().port}/api${path}`, {
      method: body === undefined ? 'GET' : 'POST', signal: controller.signal,
      headers: { Origin: 'http://127.0.0.1:5173', 'Content-Type': 'application/json', Cookie: userId ? `session=test-${userId}` : '' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }
  const timeout = (ms, value) => new Promise(resolve => { const timer = setTimeout(() => resolve(value), ms); timer.unref(); });
  async function expectChange(read) {
    const chunk = await Promise.race([read, timeout(3000, null)]);
    assert.ok(chunk, 'Expected a server event after mutation');
    assert.match(new TextDecoder().decode(chunk.value), /event: change/);
    assert.doesNotMatch(new TextDecoder().decode(chunk.value), /Hero|hp|Private/);
  }
  try {
    assert.equal((await request('/games/1/events')).status, 401);
    for (const id of [2, 3, 6]) assert.equal((await request('/games/1/events', undefined, id)).status, 404);
    const response = await request('/games/1/events', undefined, 1);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /text\/event-stream/);
    const reader = response.body.getReader();
    assert.match(new TextDecoder().decode((await reader.read()).value), /retry:/);
    const firstChange = reader.read();
    assert.equal((await request('/games/2/sessions/start', {}, 2)).status, 201);
    assert.equal(await Promise.race([firstChange, timeout(50, 'unchanged')]), 'unchanged');
    const stats = emptyStatistics(); stats.values.hp = 7;
    assert.equal((await request('/characters/1/statistics', stats, 3)).status, 200);
    await expectChange(firstChange);
    const secondChange = reader.read();
    stats.notes.conditions = 'Private note';
    assert.equal((await request('/characters/1/statistics', stats, 3)).status, 200);
    assert.equal(await Promise.race([secondChange, timeout(50, 'unchanged')]), 'unchanged');
    stats.values.hp = 6;
    assert.equal((await request('/characters/1/statistics', stats, 3)).status, 200);
    await expectChange(secondChange);
    const sessionChange = reader.read();
    assert.equal((await request('/games/1/sessions/start', {}, 1)).status, 201);
    await expectChange(sessionChange);
    const ended = reader.read();
    assert.equal((await request('/logout', {}, 1)).status, 200);
    assert.equal((await Promise.race([ended, timeout(3000, {})])).done, true);
  } finally {
    controller.abort();
    app.closeAllConnections();
    await new Promise(resolve => app.close(resolve));
    db.close();
  }
});

test('game membership and session participation have separate, authorized lifecycles', async () => {
  const db = openDatabase(':memory:'); seed(db);
  const app = createApp(db);
  await new Promise(resolve => app.listen(0, '127.0.0.1', resolve));
  async function request(path, body, userId) {
    return fetch(`http://127.0.0.1:${app.address().port}/api${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { Origin: 'http://127.0.0.1:5173', 'Content-Type': 'application/json', Cookie: userId ? `session=test-${userId}` : '' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }
  const json = async (path, userId) => (await request(path, undefined, userId)).json();
  const joinHero = (sessionId, userId = 3, characterId = 1) => request(`/characters/${characterId}/session/join`, { sessionId }, userId);
  try {
    assert.equal((await request('/games/1/sessions/start', {})).status, 401);
    for (const id of [2, 3, 4, 6]) assert.equal((await request('/games/1/sessions/start', {}, id)).status, 404);
    assert.equal((await request('/games/1/sessions/start', undefined, 1)).status, 405);
    assert.deepEqual(await json('/characters/1/session', 3), { game: { id: 1, name: 'First game' }, activeSession: null });
    assert.equal((await joinHero(1)).status, 409);
    const start = await request('/games/1/sessions/start', {}, 1);
    assert.equal(start.status, 201);
    const sessionId = (await start.json()).sessionId;
    assert.equal((await request('/games/1/sessions/start', {}, 1)).status, 409);
    assert.equal((await json('/games/1', 1)).activeSession.id, sessionId);
    assert.equal((await json('/games/1', 1)).members.find(m => m.characterId === 1).participating, false);
    const storedStats = emptyStatistics();
    storedStats.values.hp = 17; storedStats.values.ac = 15;
    storedStats.notes.conditions = 'Private note';
    db.prepare('INSERT INTO character_statistics (character_id, data) VALUES (?, ?)').run(1, JSON.stringify(storedStats));
    const gmMembers = (await json('/games/1', 1)).members;
    assert.equal(gmMembers.find(m => m.characterId === 1).statistics.hp, 17);
    assert.equal(gmMembers.find(m => m.characterId === 1).statistics.ac, null);
    assert.equal(gmMembers.find(m => m.characterId === 1).statistics.notes, undefined);
    assert.equal(gmMembers.find(m => m.characterId === 2).statistics, undefined);
    assert.equal((await request('/games/1', undefined, 2)).status, 404);
    assert.equal((await request('/characters/1/statistics', undefined, 1)).status, 404);
    assert.equal((await request('/characters/1/inventory', undefined, 3)).status, 200);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM session_participants').get().n, 0);
    for (const invalid of [null, '1', 0, -1, 1.5]) assert.equal((await joinHero(invalid)).status, 400);
    assert.equal((await joinHero(sessionId, 4)).status, 404);
    assert.equal((await request('/characters/1/session', undefined, 4)).status, 404);
    assert.equal((await joinHero(sessionId, 4, 2)).status, 409); // Pending membership.
    assert.equal((await joinHero(sessionId, 3, 4)).status, 409); // No membership.
    const secondSessionId = (await (await request('/games/2/sessions/start', {}, 2)).json()).sessionId;
    assert.equal((await joinHero(secondSessionId)).status, 409);
    assert.equal((await joinHero(sessionId)).status, 200);
    assert.equal((await joinHero(sessionId)).status, 200); // Idempotent re-entry.
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM session_participants WHERE member_id = 1').get().n, 1);
    assert.equal((await json('/characters/1/session', 3)).activeSession.participating, true);
    assert.equal((await json('/characters', 3)).characters.find(c => c.id === 1).participating, 1);
    assert.equal((await json('/games/1', 1)).members.find(m => m.characterId === 1).participating, true);
    const kickPath = `/games/1/sessions/${sessionId}/participants/1/kick`;
    assert.equal((await request(kickPath, {})).status, 401);
    for (const id of [2, 3, 4, 6]) assert.equal((await request(kickPath, {}, id)).status, 404);
    assert.equal((await request(kickPath, undefined, 1)).status, 405);
    assert.equal((await request(`/games/1/sessions/${secondSessionId}/participants/1/kick`, {}, 1)).status, 409);
    assert.equal((await request(`/games/1/sessions/${sessionId}/participants/3/kick`, {}, 1)).status, 404);
    assert.equal((await request(`/games/1/sessions/${sessionId}/participants/2/kick`, {}, 1)).status, 404);
    assert.equal((await joinHero(sessionId, 4, 5)).status, 200);
    db.prepare("INSERT INTO character_items (character_id, name, quantity, slot) VALUES (1, 'Rope', 1, 'backpack')").run();
    assert.equal((await request(kickPath, {}, 1)).status, 200);
    assert.equal((await request(kickPath, {}, 1)).status, 404);
    assert.equal((await json('/characters/1/session', 3)).activeSession.participating, false);
    assert.equal((await json('/characters/5/session', 4)).activeSession.participating, true);
    assert.equal((await json('/characters', 3)).characters.find(c => c.id === 1).gameName, 'First game');
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM character_items WHERE character_id = 1').get().n, 1);
    assert.equal((await json('/games/1', 1)).activeSession.id, sessionId);
    assert.equal((await request('/characters/5/session/leave', { sessionId }, 4)).status, 200);
    assert.equal((await joinHero(sessionId)).status, 200);
    assert.equal((await request('/characters/1/session/leave', { sessionId }, 4)).status, 404);
    assert.equal((await request('/characters/1/session/leave', { sessionId }, 3)).status, 200);
    assert.equal((await json('/characters/1/session', 3)).activeSession.participating, false);
    assert.equal((await json('/characters', 3)).characters.find(c => c.id === 1).gameName, 'First game');
    assert.equal((await joinHero(sessionId)).status, 200);
    for (const id of [2, 3, 6]) assert.equal((await request('/games/1/sessions/end', { sessionId }, id)).status, 404);
    assert.equal((await request('/games/1/sessions/end', {}, 1)).status, 400);
    assert.equal((await request('/games/1/sessions/end', { sessionId: secondSessionId }, 1)).status, 409);
    assert.equal((await request('/games/1/sessions/end', { sessionId }, 1)).status, 200);
    assert.equal((await request('/games/1/sessions/end', { sessionId }, 1)).status, 409);
    assert.equal((await joinHero(sessionId)).status, 409);
    const afterEnd = (await json('/characters', 3)).characters.find(c => c.id === 1);
    assert.equal(afterEnd.gameName, 'First game');
    assert.equal(afterEnd.activeSessionId, null);
    assert.equal(afterEnd.participating, 0);
    assert.equal((await json('/games/1', 1)).members.find(m => m.characterId === 1).participating, false);
    const nextId = (await (await request('/games/1/sessions/start', {}, 1)).json()).sessionId;
    assert.notEqual(nextId, sessionId);
    assert.equal((await json('/characters/1/session', 3)).activeSession.participating, false);
    assert.equal((await joinHero(sessionId)).status, 409);
    assert.equal((await request('/games/1/sessions/end', { sessionId }, 1)).status, 409);
    assert.equal((await joinHero(nextId)).status, 200);
    assert.equal((await request(kickPath, {}, 1)).status, 409);
    assert.equal((await json('/characters/1/session', 3)).activeSession.participating, true);
    assert.equal((await request('/characters/1/session/leave', { sessionId }, 3)).status, 409);
    assert.equal((await json('/characters/1/session', 3)).activeSession.participating, true);
    assert.equal((await request('/games/1/members/1/remove', {}, 1)).status, 200);
    assert.deepEqual(await json('/characters/1/session', 3), { game: null, activeSession: null });
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM session_participants WHERE member_id = 1').get().n, 0);
    assert.equal((await joinHero(nextId)).status, 409);
    assert.equal((await request('/games/1/invitations', { characterId: 1 }, 1)).status, 201);
    const invitation = (await json('/invitations', 3)).invitations[0];
    assert.equal((await request(`/invitations/${invitation.id}/accept`, {}, 3)).status, 200);
    assert.equal((await json('/characters/1/session', 3)).activeSession.participating, false);
    assert.equal((await joinHero(nextId)).status, 200);
    db.prepare('DELETE FROM characters WHERE id = 1').run();
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM session_participants').get().n, 0);
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  } finally { await new Promise(resolve => app.close(resolve)); db.close(); }
});

test('migration preserves membership and active sessions survive database reopening', () => {
  const directory = mkdtempSync(join(tmpdir(), 'dnd-game-session-'));
  const path = join(directory, 'game.sqlite');
  let db = openDatabase(path);
  try {
    seed(db);
    db.exec('DROP TABLE session_participants; DROP TABLE game_sessions;');
    db.close(); db = openDatabase(path);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM game_members WHERE status = 'accepted'").get().n, 3);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM game_sessions').get().n, 0);
    db.exec(`INSERT INTO game_sessions (id, game_id, started_at) VALUES (1, 1, 123);
      INSERT INTO session_participants VALUES (1, 1, 124);`);
    assert.throws(() => db.exec('INSERT INTO game_sessions (game_id, started_at) VALUES (1, 125)'), /UNIQUE constraint failed/);
    db.close(); db = openDatabase(path);
    assert.equal(db.prepare('SELECT started_at FROM game_sessions WHERE ended_at IS NULL').get().started_at, 123);
    assert.equal(db.prepare('SELECT member_id FROM session_participants').get().member_id, 1);
    db.prepare('DELETE FROM games WHERE id = 1').run();
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM game_sessions').get().n, 0);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM session_participants').get().n, 0);
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  } finally { db.close(); rmSync(directory, { recursive: true, force: true }); }
});
