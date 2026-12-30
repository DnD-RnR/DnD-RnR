import { randomBytes } from 'node:crypto';

// Settings of a campaign, kept in their own table: a release from before the
// table ignores it. A campaign without a row was created earlier and keeps the
// rules it was played with, so it still needs rations for a Long Rest.
//
// That release also leaves the row behind when it deletes a campaign, and SQLite
// gives the number to a new one. The settings therefore name their campaign by a
// permanent mark. A new column would not do: the earlier release drops unknown
// fields when it starts. It does keep the old monster list of a campaign as it is
// and deletes it with the campaign, so the mark is written there as white space
// before the JSON, which every version reads as the same list.
const blanks = [' ', '\t', '\n', '\r'];
const newMark = () => [...randomBytes(16)].flatMap(byte => [0, 2, 4, 6].map(shift => blanks[byte >> shift & 3])).join('');
export const listMark = data => data.match(/^\s*/)[0];
const campaignMark = (db, gameId) => listMark(db.prepare('SELECT data FROM game_monsters WHERE game_id = ?').get(gameId)?.data ?? '');

export function gameSettings(db, gameId) {
  const row = db.prepare('SELECT data FROM game_settings WHERE game_id = ?').get(gameId);
  const { campaign, ...settings } = row ? JSON.parse(row.data) : {};
  return { rationsRequired: true, ...(campaign && campaign === campaignMark(db, gameId) && settings) };
}

export function saveGameSettings(db, gameId, { rationsRequired }) {
  let campaign = campaignMark(db, gameId);
  if (!campaign) {
    campaign = newMark();
    db.prepare("INSERT INTO game_monsters (game_id, data) VALUES (?, ? || '[]') ON CONFLICT(game_id) DO UPDATE SET data = ? || data").run(gameId, campaign, campaign);
  }
  db.prepare('INSERT OR REPLACE INTO game_settings (game_id, data) VALUES (?, ?)').run(gameId, JSON.stringify({ rationsRequired, campaign }));
}

export const newGameSettings = { rationsRequired: false };
