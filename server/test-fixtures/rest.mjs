import { longRestPlan } from '../rest-food.mjs';

export function restRequestWithRations(db, rest, characterIds) {
  if (rest !== 'long') return { rest };
  const quantity = characterIds.length;
  const { lastInsertRowid } = db.prepare(`INSERT INTO character_items (character_id, name, quantity, slot, source_id)
    VALUES (?, 'Rations', ?, 'backpack', 'rations')`).run(characterIds[0], quantity);
  const { version } = longRestPlan(db, 1, characterIds);
  return { rest, intervalConfirmed: true, version, food: [{ itemId: Number(lastInsertRowid), quantity }] };
}
