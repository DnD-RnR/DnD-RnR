import { createHash } from 'node:crypto';
import { itemDefinition } from './items.mjs';
import { formatRationUnits, RATION_UNITS_PER_RATION } from '../shared/equipment.mjs';

const planVersion = (sessionId, characterIds, food) =>
  createHash('sha256').update(JSON.stringify([sessionId, [...characterIds].sort((a, b) => a - b), food])).digest('base64url');

// Food can come from any backpack in the session, but only those who rest eat it.
export function longRestPlan(db, sessionId, characterIds, rationsRequired = true, eaters = characterIds) {
  if (!rationsRequired) return { rationsRequired, food: [], requiredUnits: 0, availableUnits: 0, version: planVersion(sessionId, characterIds, null) };
  // Older inventory rows can still refer to a catalog source or carry only a copied name.
  const food = db.prepare(`SELECT i.id, i.name, i.quantity, c.id AS characterId, c.name AS characterName,
    catalog.ration_units AS rationUnits, catalog.source_id AS sourceId
    FROM character_items i JOIN characters c ON c.id = i.character_id
    LEFT JOIN item_catalog source ON source.source_id = i.source_id
    JOIN item_catalog catalog ON catalog.id = COALESCE(i.catalog_item_id, source.id, (
      SELECT MIN(legacy.id) FROM item_catalog legacy
      WHERE i.source_id IS NULL AND i.weapon_id IS NULL AND i.armor_id IS NULL
        AND (legacy.name = i.name OR (legacy.source_id = 'rations' AND i.name = 'Rations'))
      HAVING COUNT(*) = 1
    ))
    WHERE i.character_id IN (SELECT value FROM json_each(?)) AND i.equipped = 0 AND catalog.ration_units > 0
    ORDER BY i.character_id, i.id`).all(JSON.stringify(characterIds))
    .map(({ sourceId, ...item }) => ({ ...item, quantityUnit: itemDefinition(sourceId)?.quantityUnit }));
  const requiredUnits = eaters.length * RATION_UNITS_PER_RATION;
  const availableUnits = food.reduce((total, item) => total + item.quantity * item.rationUnits, 0);
  return { rationsRequired, food, requiredUnits, availableUnits, version: planVersion(sessionId, characterIds, food) };
}

export function selectLongRestFood(plan, { food, version }) {
  if (!plan.rationsRequired) {
    if (version !== plan.version) return { status: 409, error: 'Skład drużyny lub zasady kampanii się zmieniły. Sprawdź odpoczynek po odświeżeniu.' };
    return { items: [] };
  }
  if (plan.availableUnits < plan.requiredUnits) {
    return { status: 409, error: `Drużynie brakuje ${formatRationUnits(plan.requiredUnits - plan.availableUnits)} racji.` };
  }
  if (version !== plan.version) return { status: 409, error: 'Skład drużyny lub zapasy się zmieniły. Sprawdź wybór jedzenia.' };
  if (!Array.isArray(food)) return { status: 400, error: 'Wybierz jedzenie na długi odpoczynek.' };
  const available = new Map(plan.food.map(item => [item.id, item]));
  const selected = new Set();
  const items = [];
  let consumedUnits = 0;
  for (const entry of food) {
    const { itemId, quantity } = entry ?? {};
    if (!Number.isSafeInteger(itemId) || itemId < 1 || !Number.isSafeInteger(quantity) || quantity < 1 || selected.has(itemId)) {
      return { status: 400, error: 'Podaj jedną całkowitą ilość dla każdego wybranego przedmiotu.' };
    }
    const item = available.get(itemId);
    if (!item || quantity > item.quantity) return { status: 409, error: 'Wybrane jedzenie nie jest dostępne w tej ilości w plecakach drużyny.' };
    selected.add(itemId);
    items.push({ item, quantity });
    consumedUnits += quantity * item.rationUnits;
  }
  if (consumedUnits < plan.requiredUnits) {
    return { status: 409, error: `Wybierz jeszcze ${formatRationUnits(plan.requiredUnits - consumedUnits)} racji.` };
  }
  return { items, consumedUnits };
}
