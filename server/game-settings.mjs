// Settings of a campaign, kept in their own table: a release from before the
// table ignores it. A campaign without a row was created earlier and keeps the
// rules it was played with, so it still needs rations for a Long Rest.
export function gameSettings(db, gameId) {
  const row = db.prepare('SELECT data FROM game_settings WHERE game_id = ?').get(gameId);
  return { rationsRequired: true, ...(row && JSON.parse(row.data)) };
}

export function saveGameSettings(db, gameId, { rationsRequired }) {
  db.prepare('INSERT OR REPLACE INTO game_settings (game_id, data) VALUES (?, ?)').run(gameId, JSON.stringify({ rationsRequired }));
}

export const newGameSettings = { rationsRequired: false };
