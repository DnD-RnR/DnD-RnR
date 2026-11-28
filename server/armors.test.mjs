import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase, hashPassword } from './db.mjs';
import { createApp } from './index.mjs';
import { armorClassFromEquipment, armorTrainingEffects, equipmentAcBonus, hasStealthDisadvantage, speedFromEquipment } from './armor-class.mjs';
import { timedAc } from '../shared/timed-effects.mjs';
import { handleItems } from './items.mjs';

test('the GM equipment browser reads the combined catalog and rejects writes and player access', () => {
  const db = openDatabase();
  const request = (role, method) => {
    let result;
    assert.equal(handleItems(db, { role }, '/api/equipment-catalog', method, {}, (status, data) => { result = { status, ...data }; }), true);
    return result;
  };
  try {
    db.exec("INSERT INTO item_catalog (name, slot) VALUES ('Shared test item', 'backpack')");
    const catalog = request('gm', 'GET');
    assert.equal(catalog.status, 200);
    assert.ok(catalog.items.some(item => item.name === 'Shared test item'));
    assert.ok(catalog.armors.some(armor => armor.id === 'plate'));
    assert.ok(catalog.weapons.some(weapon => weapon.id === 'longsword'));
    assert.equal(request('gm', 'POST').status, 405);
    assert.equal(request('player', 'GET').status, 403);
  } finally { db.close(); }
});

test('AC is derived from one base, abilities and equipped armor rather than stored AC', () => {
  const stats = { values: { ac: 99, dex: 16, con: 14, wis: 18 } };
  const shield = { equipped: 1, armorCategory: 'shield', armorClass: '+2' };
  const plate = { equipped: 1, armorCategory: 'heavy', armorClass: '18' };
  assert.equal(armorClassFromEquipment(stats), 13);
  assert.equal(armorClassFromEquipment(stats, [shield]), 15);
  assert.equal(armorClassFromEquipment(stats, [], { class: 'Barbarian' }), 15);
  assert.equal(armorClassFromEquipment(stats, [shield], { class: 'Barbarian' }), 17);
  assert.equal(armorClassFromEquipment(stats, [], { class: 'Monk' }), 17);
  assert.equal(armorClassFromEquipment(stats, [shield], { class: 'Monk' }), 15);
  assert.equal(armorClassFromEquipment({ ...stats, armorClassBase: 'standard' }, [], { class: 'Barbarian' }), 13);
  assert.equal(armorClassFromEquipment(stats, [plate, shield], { class: 'Barbarian' }), 20);
  assert.equal(armorClassFromEquipment({ values: { dex: 8 } }), 9);
  assert.equal(armorClassFromEquipment({ values: { dex: null } }), null);
  assert.equal(armorClassFromEquipment({ values: { dex: null } }, [plate]), 18);
  assert.equal(armorClassFromEquipment({ values: { dex: 16 } }, [], { class: 'Barbarian' }), null);
});

test('one worn Ring of Protection adds one AC across armor and Mage Armor calculations', () => {
  const stats = { values: { dex: 16 } };
  const ring = { equipped: 1, sourceId: 'ring-of-protection' };
  const shield = { equipped: 1, armorCategory: 'shield', armorClass: '+2' };
  const plate = { equipped: 1, armorCategory: 'heavy', armorClass: '18' };
  assert.equal(armorClassFromEquipment(stats, [{ ...ring, equipped: 0 }]), 13);
  assert.equal(armorClassFromEquipment(stats, [ring, ring]), 14);
  assert.equal(armorClassFromEquipment(stats, [ring, plate, shield]), 21);
  assert.equal(timedAc({
    ac: armorClassFromEquipment(stats, [ring, shield]),
    dexModifier: 3,
    equipmentShieldBonus: 2,
    equipmentAcBonus: equipmentAcBonus([ring, shield]),
    timedEffects: [{ spellId: 'mage-armor', modifiers: { mageArmor: true } }],
  }), 19);
});

test('armor catalog is seeded and available to authenticated users', async () => {
  const db = openDatabase(':memory:');
  const password = 'armor-test-password';
  const hash = await hashPassword(password);
  db.prepare("INSERT INTO users (username, name, password, role) VALUES ('player', 'Player', ?, 'player')").run(hash);
  const app = createApp(db);
  await new Promise(resolve => app.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${app.address().port}/api`;
  try {
    const login = await fetch(`${baseUrl}/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'http://127.0.0.1:5173' },
      body: JSON.stringify({ username: 'player', password }),
    });
    assert.equal(login.status, 200);
    const cookie = login.headers.get('set-cookie').split(';')[0];
    const response = await fetch(`${baseUrl}/armors`, {
      headers: { Cookie: cookie, Origin: 'http://127.0.0.1:5173' },
    });
    assert.equal(response.status, 200);
    const { armors } = await response.json();
    assert.equal(armors.length, 13);
    assert.deepEqual(armors.find(armor => armor.id === 'plate'), {
      id: 'plate',
      name: 'Zbroja płytowa',
      category: 'heavy',
      armorClass: '18',
      strength: 15,
      stealthDisadvantage: true,
      weight: 65,
      cost: '1,500 GP',
      donTime: 10,
      doffTime: 5,
    });
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM armor_catalog').get().count, armors.length);
    const userId = db.prepare("SELECT id FROM users WHERE username = 'player'").get().id;
    const characterId = Number(db.prepare("INSERT INTO characters (user_id, name, class) VALUES (?, 'Armor hero', 'Fighter')").run(userId).lastInsertRowid);
    const insertItem = db.prepare(`INSERT INTO character_items (character_id, name, quantity, slot, armor_id)
      VALUES (?, ?, 1, ?, ?)`);
    const plateId = Number(insertItem.run(characterId, 'Zbroja płytowa', 'backpack', 'plate').lastInsertRowid);
    const shieldId = Number(insertItem.run(characterId, 'Tarcza', 'backpack', 'shield').lastInsertRowid);
    const inventoryPath = `/characters/${characterId}/inventory`;
    const equip = (id) => fetch(`${baseUrl}${inventoryPath}/${id}/equip`, {
      method: 'POST',
      headers: { Cookie: cookie, Origin: 'http://127.0.0.1:5173', 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal((await equip(plateId)).status, 200);
    assert.deepEqual({ ...db.prepare('SELECT slot, equipped FROM character_items WHERE id = ?').get(plateId) }, { slot: 'armor', equipped: 1 });
    assert.equal((await equip(shieldId)).status, 200);
    assert.deepEqual({ ...db.prepare('SELECT slot, equipped FROM character_items WHERE id = ?').get(shieldId) }, { slot: 'off-hand', equipped: 1 });
    assert.equal(armorClassFromEquipment({ values: { ac: 10, dex: 18 } }, [
      { equipped: 1, armorCategory: 'medium', armorClass: '14 + modyfikator Zręczności (maks. 2)' },
      { equipped: 1, armorCategory: 'shield', armorClass: '+2' },
    ]), 18);
    assert.equal(armorClassFromEquipment({ values: { ac: 10, dex: 18 } }, [
      { equipped: 1, armorCategory: 'heavy', armorClass: '16' },
    ]), 16);
    assert.equal(armorClassFromEquipment({ values: { ac: 10, dex: 10 }, choices: { fightingStyle: 'defense' } }, [
      { equipped: 1, armorCategory: 'light', armorClass: '11' },
    ]), 12);
    assert.equal(armorClassFromEquipment({ values: { ac: 10, dex: 10 }, choices: { fightingStyle: 'defense' } }, [
      { equipped: 1, armorCategory: 'medium', armorClass: '14' },
    ]), 15);
    assert.equal(armorClassFromEquipment({ values: { ac: 10, dex: 10 }, choices: { fightingStyle: 'defense' } }, [
      { equipped: 1, armorCategory: 'heavy', armorClass: '16' },
    ]), 17);
    assert.equal(armorClassFromEquipment({ values: { ac: 10, dex: 10 }, choices: { fightingStyle: 'defense' } }, [
      { equipped: 1, armorCategory: 'shield', armorClass: '+2' },
    ]), 12);
    assert.equal(speedFromEquipment({ values: { str: 12 } }, [
      { equipped: 1, armorCategory: 'heavy', strength: 13 },
    ], 30), 20);
    assert.equal(speedFromEquipment({ values: { str: 13 } }, [
      { equipped: 1, armorCategory: 'heavy', strength: 13 },
    ], 30), 30);
    assert.equal(hasStealthDisadvantage([{ equipped: 1, stealthDisadvantage: 1 }]), true);
    assert.equal(hasStealthDisadvantage([{ equipped: 0, stealthDisadvantage: 1 }]), false);
    const untrained = armorTrainingEffects({ armor: ['Light armor'] }, [
      { equipped: 1, armorCategory: 'heavy' },
      { equipped: 1, armorCategory: 'shield' },
    ]);
    assert.deepEqual(untrained, {
      untrainedArmor: true,
      untrainedShield: true,
      d20StrengthDexDisadvantage: true,
      spellcastingBlocked: true,
    });
    assert.equal(armorClassFromEquipment({ values: { ac: 10, dex: 10 } }, [
      { equipped: 1, armorCategory: 'light', armorClass: '11', trained: true },
      { equipped: 1, armorCategory: 'shield', armorClass: '+2', trained: false },
    ]), 11);
    db.prepare("UPDATE character_items SET slot = 'head', equipped = 0 WHERE id = ?").run(shieldId);
    assert.equal((await equip(shieldId)).status, 400);
  } finally {
    await new Promise(resolve => app.close(resolve));
    db.close();
  }
});
