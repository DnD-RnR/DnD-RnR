import { openDatabase } from '../../server/db.mjs';
import { createSession } from '../../server/accounts.mjs';
import { exportRows } from '../../server/firestore.mjs';
import { emptyStatistics } from '../../server/statistics.mjs';

// Synthetic rows of `campaigns` parties. Only the first has a running session; the
// others hold a finished battle, as records of a group that played before.
export function syntheticRows({ campaigns = 1, players = 6, items = 12, logEntries = 400 } = {}) {
  const db = openDatabase(':memory:');
  const insert = (table, row) => Number(db.prepare(`INSERT INTO ${table} (${Object.keys(row).join(',')}) VALUES (${Object.keys(row).map(() => '?').join(',')})`).run(...Object.values(row)).lastInsertRowid);
  const password = 'x'.repeat(161), tokens = [];
  const classes = ['Wojownik (Fighter)', 'Bard', 'Łotrzyk (Rogue)', 'Kleryk (Cleric)', 'Paladyn (Paladin)', 'Mnich (Monk)'];
  db.exec('BEGIN');
  for (let c = 0; c < campaigns; c++) {
    const user = (name, role) => insert('users', { username: `${name}-${c}`, name, password, role });
    const gm = user('mg', 'gm'), game = insert('games', { gm_id: gm, name: `Kampania ${c}`, description: 'Dane syntetyczne '.repeat(10) });
    const session = insert('game_sessions', { game_id: game, started_at: 1000 + c, ...(c && { ended_at: 2000 + c }) });
    if (!c) tokens.push(createSession(db, gm).token);
    const members = [];
    for (let p = 0; p < players; p++) {
      const owner = user(`gracz${p}`, 'player');
      const id = insert('characters', { user_id: owner, name: `Bohater ${c}-${p}`, class: classes[p % classes.length], level: 5, species: 'Ork (Orc)', background: 'Żołnierz (Soldier)' });
      const statistics = emptyStatistics();
      Object.assign(statistics.values, { str: 16, dex: 14, con: 14, int: 10, wis: 12, cha: 14, hp: 400, maxHp: 400, tempHp: 0, ac: 16, speed: 30, hitDice: 5, deathSuccesses: 0, deathFailures: 0 });
      insert('character_statistics', { character_id: id, data: JSON.stringify(statistics) });
      insert('character_spell_resources', { character_id: id, data: JSON.stringify({ version: 1, spent: {}, note: 'x'.repeat(600) }) });
      for (let i = 0; i < items; i++) insert('character_items', { character_id: id, name: `Przedmiot ${i}`, quantity: 1, slot: 'backpack', description: 'Opis przedmiotu '.repeat(6) });
      const member = insert('game_members', { game_id: game, character_id: id, status: 'accepted' });
      members.push({ id: member, characterId: id });
      if (!c) { insert('session_participants', { session_id: session, member_id: member, joined_at: 1 }); tokens.push(createSession(db, owner).token); }
    }
    if (c) {
      insert('session_battles', { session_id: session, data: JSON.stringify({ sessionId: session, version: 90, active: false, round: 9, turn: 0, pending: null, fighters: [], archive: 'x'.repeat(30_000) }) });
      for (let chunk = 0; chunk < logEntries / 100; chunk++) insert('session_battle_logs', { session_id: session, chunk, data: JSON.stringify(Array.from({ length: 100 }, (_, i) => `Bohater ${i} → Goblin Boss: trafienie, 7 obrażeń (sieczne).`)) });
    }
    if (!c) var active = { gameId: game, sessionId: session, members };
  }
  db.exec('COMMIT');
  const rows = exportRows(db);
  db.close();
  return { rows, tokens, ...active };
}
