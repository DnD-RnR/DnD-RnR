import { test } from 'node:test';
import assert from 'node:assert/strict';
import { battleFixture } from './test-fixtures/battle.mjs';
import { restRequestWithRations } from './test-fixtures/rest.mjs';
import { handleSpellResources, resourceState, saveResources } from './spell-resources.mjs';
import { exportRows, hydrate } from './firestore.mjs';
import { removeItemQuantity } from './items.mjs';
import { handleStatistics } from './statistics.mjs';
import { fastCrafting } from '../shared/crafter.mjs';

function crafter({ tools = ["Smith's Tools", "Woodcarver's Tools", "Weaver's Tools"], owned = ['smiths-tools', 'woodcarvers-tools'], background = 'Rzemieślnik (Artisan)' } = {}) {
  const f = battleFixture({});
  f.db.prepare('UPDATE characters SET background = ? WHERE id = 1').run(background);
  f.db.prepare("UPDATE character_statistics SET data = json_set(data, '$.traits', json(?)) WHERE character_id = 1").run(JSON.stringify({ crafter: tools }));
  const give = id => Number(f.db.prepare(`INSERT INTO character_items (character_id, name, quantity, slot, source_id, catalog_item_id)
    SELECT 1, name, 1, 'backpack', source_id, id FROM item_catalog WHERE source_id = ?`).run(id).lastInsertRowid);
  owned.forEach(give);
  const post = (path, body, user = f.player) => { let result; handleSpellResources(f.db, user, path, 'POST', body, (status, data) => { result = { status, ...data }; }); return result; };
  const rest = type => { const result = post('/api/games/1/spell-rest', type === 'time' ? { rest: 'time', seconds: 60 } : restRequestWithRations(f.db, type, [1, 2]), f.gm); assert.equal(result.status, 200, result.error); };
  const craft = (option, version = resourceState(f.db, 1).version) => post('/api/characters/1/spell-resources', { kind: 'fast-craft', option, version });
  const choices = body => { let result; handleStatistics(f.db, f.player, '/api/characters/1/choices', body ? 'POST' : 'GET', body, (status, data) => { result = { status, ...data }; }); return result; };
  const items = name => f.db.prepare('SELECT * FROM character_items WHERE name = ?').all(name);
  const crafted = () => f.db.prepare('SELECT * FROM crafted_items').all().map(row => ({ ...row }));
  return { ...f, give, rest, craft, choices, items, crafted };
}
const using = (options, check) => { const f = crafter(options); try { check(f); } finally { f.db.close(); } };

test('one item can be crafted after each Long Rest and falls apart after the next one', () => {
  using({}, f => {
    assert.match(f.craft('item:bucket').error, /po długim odpoczynku/);
    f.rest('long');
    assert.equal(f.choices().crafting.open, true);
    const version = resourceState(f.db, 1).version;
    const made = f.craft('item:bucket');
    assert.equal(made.status, 200, made.error);
    assert.equal(made.crafted, 'Wiadro');
    assert.equal(f.craft('item:bucket', version).status, 409);
    assert.match(f.craft('weapon:club').error, /raz/);
    assert.equal(f.items('Wiadro').length, 1);
    f.rest('short');
    assert.equal(f.items('Wiadro').length, 1);
    f.rest('long');
    assert.equal(f.items('Wiadro').length, 0);
    assert.equal(f.craft('weapon:club').status, 200);
    assert.deepEqual(f.db.prepare('SELECT weapon_id, quantity FROM character_items WHERE id = ?').get(f.crafted()[0].item_id), Object.assign(Object.create(null), { weapon_id: 'club', quantity: 1 }));
  });
});

test('crafting needs the feat, the proficiency and the tools', () => {
  using({}, f => {
    f.rest('long');
    assert.match(f.craft('item:rope').error, /Nie masz w ekwipunku: Narzędzia tkackie/);
    f.give('carpenters-tools');
    assert.match(f.craft('item:ladder').error, /Nie masz biegłości: Narzędzia ciesielskie/);
    for (const option of ['item:acid', 'item', '', null, undefined, {}]) assert.equal(f.craft(option).status, 409);
    f.give('weavers-tools');
    assert.equal(f.craft('item:rope').status, 200);
  });
  using({ background: 'Żołnierz (Soldier)' }, f => {
    f.rest('long');
    assert.equal(f.choices().crafting, null);
    assert.match(f.craft('item:bucket').error, /Crafter/);
  });
});

test('the opportunity passes with a Short Rest, time, combat and is closed during combat', () => {
  for (const event of [f => f.rest('short'), f => f.rest('time'), f => { f.start(); f.call('end'); }]) using({}, f => {
    f.rest('long'); event(f);
    assert.match(f.craft('item:bucket').error, /po długim odpoczynku/);
  });
  using({}, f => { f.rest('long'); f.start(); assert.match(f.craft('item:bucket').error, /walki/); });
});

test('an item given to another player also falls apart, while bought items and reused numbers stay', () => {
  using({}, f => {
    f.rest('long'); f.craft('item:bucket');
    f.db.prepare('UPDATE character_items SET character_id = 2 WHERE id = ?').run(f.crafted()[0].item_id);
    const bought = f.give('bucket');
    f.rest('long');
    assert.deepEqual(f.items('Wiadro').map(item => item.id), [bought]);
  });
  using({}, f => {
    // A link left behind by a version that does not know the table.
    const bought = f.give('bucket');
    f.db.prepare("INSERT INTO crafted_items VALUES ('old', ?)").run(bought);
    saveResources(f.db, 1, { ...resourceState(f.db, 1), craftedItem: 'old' });
    assert.equal(f.choices().crafting.crafted, null);
    f.rest('long');
    assert.equal(f.items('Wiadro').length, 1);
    assert.deepEqual(f.crafted(), []);
  });
});

test('a crafted item has a permanent id that never passes to another item with the same number', () => using({}, f => {
  f.rest('long'); f.craft('item:bucket');
  const [first] = f.crafted();
  assert.match(first.id, /^[0-9a-f-]{36}$/);
  assert.equal(resourceState(f.db, 1).craftedItem, first.id);
  // Thrown away: SQLite gives its number to the next item.
  f.db.prepare('DELETE FROM character_items WHERE id = ?').run(first.item_id);
  assert.deepEqual(f.crafted(), []);
  assert.equal(f.give('bucket'), first.item_id);
  f.rest('long');
  assert.deepEqual(f.items('Wiadro').map(item => item.id), [first.item_id]);
  // The next crafted item gets a new id.
  f.craft('item:bucket');
  assert.notEqual(f.crafted()[0].id, first.id);
}));

test('the link follows the item through a transfer, a change of equipment, saving and loading', () => using({}, f => {
  f.rest('long'); f.craft('weapon:club');
  const [link] = f.crafted();
  f.db.prepare("UPDATE character_items SET character_id = 2, equipped = 1, slot = 'main-hand' WHERE id = ?").run(link.item_id);
  assert.equal(f.choices().crafting.crafted, f.items(f.choices().crafting.crafted)[0].name);
  const loaded = hydrate(exportRows(f.db));
  try { assert.deepEqual(loaded.prepare('SELECT * FROM crafted_items').all().map(row => ({ ...row })), [link]); } finally { loaded.close(); }
  f.rest('long');
  assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM character_items WHERE id = ?').get(link.item_id).n, 0);
}));

test('removing the item by the GM or deleting a character leaves no link', () => {
  using({}, f => {
    f.rest('long'); f.craft('item:bucket');
    removeItemQuantity(f.db, f.items('Wiadro')[0], 1);
    assert.deepEqual(f.crafted(), []);
  });
  // The holder disappears with the item, the crafter only with the link.
  for (const [characterId, left] of [[2, 0], [1, 1]]) using({}, f => {
    f.rest('long'); f.craft('item:bucket');
    f.db.prepare('UPDATE character_items SET character_id = 2 WHERE id = ?').run(f.crafted()[0].item_id);
    f.db.exec('DELETE FROM session_participants; DELETE FROM game_members');
    f.db.prepare('DELETE FROM characters WHERE id = ?').run(characterId);
    assert.deepEqual(f.crafted(), []);
    assert.equal(f.items('Wiadro').length, left);
  });
});

test('saving choices no longer creates items, and earlier crafted items and choices stay', () => {
  using({}, f => {
    f.db.prepare("UPDATE character_statistics SET data = json_set(data, '$.choices.fastCrafting', 'item:bucket') WHERE character_id = 1").run();
    f.db.prepare("INSERT INTO character_items (character_id, name, quantity, slot) VALUES (1, 'Wiadro', 1, 'backpack')").run();
    const before = f.db.prepare('SELECT COUNT(*) AS n FROM character_items').get().n;
    const saved = { weaponMastery: [], fightingStyle: 'defense' };
    assert.equal(f.choices(saved).status, 200);
    assert.equal(f.choices({ ...saved, fastCrafting: 'item:bucket' }).choices.fastCrafting, 'item:bucket');
    assert.match(f.choices({ ...saved, fastCrafting: 'weapon:club' }).error, /Odśwież/);
    assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM character_items').get().n, before);
    f.rest('long');
    assert.equal(f.items('Wiadro').length, 1);
  });
});

test('the GM can award every tool of the Fast Crafting table and every result exists in the catalog', () => {
  using({}, f => {
    for (const { id, options } of fastCrafting) {
      assert.ok(f.db.prepare('SELECT 1 FROM item_catalog WHERE source_id = ?').get(id), id);
      for (const option of options) assert.ok(f.db.prepare(option.kind === 'item' ? 'SELECT 1 FROM item_catalog WHERE source_id = ?' : 'SELECT 1 FROM weapon_catalog WHERE id = ?').get(option.id), option.id);
    }
  });
});

test('a new character with the number of the deleted crafter does not take over the item', () => using({}, f => {
  f.rest('long'); f.craft('item:bucket');
  f.db.prepare('UPDATE character_items SET character_id = 2 WHERE id = ?').run(f.crafted()[0].item_id);
  // What an older version leaves: the item with its link, a new character without memory of it.
  f.db.exec("UPDATE character_spell_resources SET data = json_remove(data, '$.craftedItem') WHERE character_id = 1");
  assert.equal(f.choices().crafting.crafted, null);
  f.rest('long');
  assert.equal(f.items('Wiadro').length, 1);
}));
