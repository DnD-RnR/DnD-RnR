import { canWithdraw } from './reactions/flow.mjs';

// The only place that decides whether a battle is running. A battle counts only
// while its session is open, so a record left behind by a finished session can
// never block spells, resources, equipment or advancement.
const parse = row => row ? JSON.parse(row.data) : null;

export function activeBattleForCharacter(db, characterId) {
  return parse(db.prepare(`SELECT b.data FROM session_battles b JOIN game_sessions s ON s.id = b.session_id
    WHERE s.ended_at IS NULL AND json_extract(b.data, '$.active') = 1
      AND EXISTS (SELECT 1 FROM json_each(b.data, '$.fighters') f WHERE json_extract(f.value, '$.characterId') = ?) LIMIT 1`).get(characterId));
}
// A scene without turns lets its own work use the sheets, see server/battle/sheet.mjs.
let sheetsOpen = false;
export function whileSheetsAreOpen(work) {
  sheetsOpen = true;
  try { return work(); } finally { sheetsOpen = false; }
}
export const inActiveCombat = (db, characterId) => !sheetsOpen && Boolean(activeBattleForCharacter(db, characterId));

// Dice have been thrown and somebody still decides about them. A sheet changed now
// could take back a choice whose result is already known.
export const diceOnTable = (db, characterId) => { const flow = activeBattleForCharacter(db, characterId)?.flow; return Boolean(flow) && !canWithdraw(flow); };

export function activeBattleInGame(db, gameId) {
  return parse(db.prepare(`SELECT b.data FROM session_battles b JOIN game_sessions s ON s.id = b.session_id
    WHERE s.game_id = ? AND s.ended_at IS NULL AND json_extract(b.data, '$.active') = 1 LIMIT 1`).get(gameId));
}

// Explains why an account cannot be deleted now, or returns null.
export function accountInBattle(db, userId) {
  const fighting = db.prepare('SELECT id, name FROM characters WHERE user_id = ?').all(userId).find(({ id }) => inActiveCombat(db, id));
  if (fighting) return `Postać „${fighting.name}” bierze udział w trwającej walce. Najpierw zakończcie walkę.`;
  const led = db.prepare('SELECT id, name FROM games WHERE gm_id = ?').all(userId).find(({ id }) => activeBattleInGame(db, id));
  return led ? `W grze „${led.name}” trwa walka. Najpierw zakończcie walkę.` : null;
}

// Whether anybody is fighting right now. A battle left open for days does not count.
export const battleUnderWay = (db, since) => Boolean(db.prepare(`SELECT 1 FROM session_battles b JOIN game_sessions s ON s.id = b.session_id
  WHERE s.ended_at IS NULL AND json_extract(b.data, '$.active') = 1 AND json_extract(b.data, '$.startedAt') > ? LIMIT 1`).get(since));
