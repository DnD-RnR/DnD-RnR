import { check } from '../shared/errors.mjs';
import { characterTraits } from '../shared/character-traits.mjs';
import { fastCrafting } from '../shared/crafter.mjs';

// Player's Handbook 2024, Crafter: one item after a Long Rest, made with owned
// Artisan's Tools the character is proficient with. It lasts until the next one.
const lifetimeNote = 'Szybkie wytwarzanie: rozpadnie się po następnym długim odpoczynku twórcy.';

const hasCrafter = (character, stats) => characterTraits(character, stats).feats.includes('Crafter');

function craftingOptions(db, character, stats) {
  const { tools } = characterTraits(character, stats);
  const items = db.prepare(`SELECT i.name, COALESCE(i.source_id, c.source_id) AS sourceId FROM character_items i
    LEFT JOIN item_catalog c ON c.id = i.catalog_item_id WHERE i.character_id = ?`).all(character.id);
  return fastCrafting.flatMap(entry => {
    const proficient = tools.includes(entry.tool);
    const owned = items.some(item => item.sourceId === entry.id || [entry.tool, entry.toolLabel].includes(item.name));
    return entry.options.flatMap(option => {
      const item = option.kind === 'item'
        ? db.prepare('SELECT id, name, description, weight, cost FROM item_catalog WHERE source_id = ?').get(option.id)
        : db.prepare("SELECT id, name, '' AS description, weight, cost FROM weapon_catalog WHERE id = ?").get(option.id);
      return item ? [{ value: `${option.kind}:${option.id}`, kind: option.kind, item, toolLabel: entry.toolLabel, proficient, owned }] : [];
    });
  });
}

const craftedItem = (db, state) => state.fastCrafted == null ? null
  // SQLite may give the number of a deleted item to a new one, so check the note too.
  : db.prepare("SELECT id, name, character_id AS characterId FROM character_items WHERE id = ? AND description LIKE '%' || ?").get(state.fastCrafted, lifetimeNote) ?? null;

export function craftingView(db, character, stats, state) {
  if (!hasCrafter(character, stats)) return null;
  return { open: state.fastCraftOpen === true, version: state.version, crafted: craftedItem(db, state)?.name ?? null,
    options: craftingOptions(db, character, stats).map(({ value, item, toolLabel, proficient, owned }) => ({ value, name: item.name, toolLabel, proficient, owned })) };
}

export function finishLongRestCrafting(db, character, stats, state) {
  const item = craftedItem(db, state);
  if (item) db.prepare('DELETE FROM character_items WHERE id = ?').run(item.id);
  delete state.fastCrafted;
  if (stats && hasCrafter(character, stats)) state.fastCraftOpen = true;
}

export function craftItem(db, character, stats, state, value) {
  check(hasCrafter(character, stats), 'Szybkie wytwarzanie wymaga atutu Crafter.');
  check(state.fastCraftOpen === true, 'Przedmiot wytworzysz raz, zaraz po długim odpoczynku zatwierdzonym przez MG.');
  const option = craftingOptions(db, character, stats).find(entry => entry.value === value);
  check(option, 'Wybierz przedmiot z tabeli Szybkie wytwarzanie.');
  check(option.proficient, `Nie masz biegłości: ${option.toolLabel}.`);
  check(option.owned, `Nie masz w ekwipunku: ${option.toolLabel}.`);
  const { item, kind } = option;
  const { lastInsertRowid } = db.prepare(`INSERT INTO character_items
    (character_id, name, description, quantity, slot, equipped, weapon_id, weight, cost, catalog_item_id)
    VALUES (?, ?, ?, 1, 'backpack', 0, ?, ?, ?, ?)`).run(character.id, item.name, `${item.description ? `${item.description} ` : ''}${lifetimeNote}`,
    kind === 'weapon' ? item.id : null, item.weight, item.cost, kind === 'item' ? item.id : null);
  state.fastCrafted = Number(lastInsertRowid);
  delete state.fastCraftOpen;
  return item.name;
}
