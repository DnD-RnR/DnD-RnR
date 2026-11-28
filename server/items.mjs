import slots from '../shared/equipment-slots.json' with { type: 'json' };
import itemCatalog from '../shared/item-catalog.json' with { type: 'json' };
import { MAX_ITEM_QUANTITY, RATION_UNITS_PER_RATION } from '../shared/equipment.mjs';
import { listArmors } from './armors.mjs';
import { listWeapons } from './weapons.mjs';

const itemsBySourceId = new Map(itemCatalog.map(item => [item.id, item]));
export const itemDefinition = sourceId => itemsBySourceId.get(sourceId);

export function listItems(db) {
  return db.prepare(`SELECT i.id, i.name, i.description, i.slot, i.weight, i.cost, i.armor_id AS armorId,
    a.category AS armorCategory, i.weapon_id AS weaponId, COALESCE(i.ration_units, 0) AS rationUnits, i.source_id AS sourceId
    FROM item_catalog i LEFT JOIN armor_catalog a ON a.id = i.armor_id
    ORDER BY i.name, i.id`).all().map(({ sourceId, ...item }) => {
    const definition = itemDefinition(sourceId);
    return { ...item, contents: definition?.contents, quantityUnit: definition?.quantityUnit };
  });
}

export function removeItemQuantity(db, item, quantity) {
  if (quantity === item.quantity) db.prepare('DELETE FROM character_items WHERE id = ?').run(item.id);
  else db.prepare('UPDATE character_items SET quantity = quantity - ? WHERE id = ?').run(quantity, item.id);
}

export function listEquipmentCatalog(db) {
  return { items: listItems(db), armors: listArmors(db), weapons: listWeapons(db) };
}

const validRationUnits = units => Number.isSafeInteger(units) && units >= 0 && units <= MAX_ITEM_QUANTITY * RATION_UNITS_PER_RATION;

export function handleItems(db, user, path, method, body, send) {
  const ration = path.match(/^\/api\/items\/([1-9]\d*)\/rations$/);
  if (path !== '/api/items' && path !== '/api/equipment-catalog' && !ration) return false;
  const reply = (status, data) => { send(status, data); return true; };
  if (path === '/api/equipment-catalog') {
    if (user.role !== 'gm') return reply(403, { error: 'Katalog ekwipunku jest dostępny dla GM.' });
    if (method !== 'GET') return reply(405, { error: 'Niedozwolona metoda.' });
    return reply(200, listEquipmentCatalog(db));
  }
  if (ration) {
    if (method !== 'POST') return reply(405, { error: 'Niedozwolona metoda.' });
    if (user.role !== 'admin') return reply(403, { error: 'Tylko administrator może ustalać wartość racji w katalogu.' });
    if (!validRationUnits(body.rationUnits)) return reply(400, { error: 'Podaj poprawną wartość racji na jednostkę.' });
    const result = db.prepare('UPDATE item_catalog SET ration_units = ? WHERE id = ?').run(body.rationUnits, Number(ration[1]));
    return result.changes ? reply(200, { ok: true }) : reply(404, { error: 'Nie znaleziono przedmiotu w katalogu.' });
  }
  if (method === 'GET') {
    if (!['admin', 'gm'].includes(user.role)) return reply(403, { error: 'Katalog jest dostępny dla administratora i GM.' });
    return reply(200, { items: listItems(db) });
  }
  if (method === 'POST') {
    if (user.role !== 'admin') return reply(403, { error: 'Tylko administrator może dodawać przedmioty do katalogu.' });
    const { name, description = '', slot, weight = null, cost = '', rationUnits = 0 } = body;
    if (typeof name !== 'string' || !name.trim() || name.length > 80 || typeof description !== 'string' || description.length > 2000 ||
      (weight !== null && (typeof weight !== 'number' || !Number.isFinite(weight) || weight < 0)) ||
      typeof cost !== 'string' || cost.length > 40 || !['backpack', ...slots.map(s => s.id)].includes(slot)) {
      return reply(400, { error: 'Podaj nazwę, opis, poprawną wagę, wartość i wybierz slot z listy.' });
    }
    if (!validRationUnits(rationUnits)) return reply(400, { error: 'Podaj poprawną wartość racji na sztukę.' });
    const result = db.prepare('INSERT INTO item_catalog (name, description, slot, weight, cost, ration_units) VALUES (?, ?, ?, ?, ?, ?)')
      .run(name.trim(), description.trim(), slot, weight, cost.trim(), rationUnits || null);
    return reply(201, { id: Number(result.lastInsertRowid) });
  }
  return reply(405, { error: 'Niedozwolona metoda.' });
}
