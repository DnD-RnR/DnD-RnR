import { hashPassword } from '../../server/db.mjs';
import { firestoreLayout, openFirestoreDatabase } from '../../server/firestore.mjs';
import { requireEmulator } from '../../server/firestore-target.mjs';
import { emptyStatistics } from '../../server/statistics.mjs';

// Public, synthetic credentials. They exist only inside the emulator.
export const localPassword = 'lokalne-haslo-123';
export const localUsers = [
  { username: 'test-admin', name: 'Testowy Administrator', role: 'admin' },
  { username: 'test-gm', name: 'Testowy MG', role: 'gm' },
  { username: 'test-gracz1', name: 'Testowy Gracz 1', role: 'player' },
  { username: 'test-gracz2', name: 'Testowy Gracz 2', role: 'player' },
];
const heroes = [
  { owner: 'test-gracz1', name: 'Testowy Wojownik', class: 'Wojownik (Fighter)', values: { str: 16, dex: 14, con: 14, int: 10, wis: 12, cha: 10, hp: 12, maxHp: 12 } },
  { owner: 'test-gracz2', name: 'Testowa Czarodziejka', class: 'Czarodziej (Wizard)', spells: ['witch-bolt', 'magic-missile'], values: { str: 8, dex: 14, con: 14, int: 16, wis: 12, cha: 10, hp: 8, maxHp: 8 } },
];

// Creates the empty root document and test data. Refuses anything but the emulator.
export async function seedEmulator(firestore) {
  requireEmulator();
  const { root } = firestoreLayout(firestore);
  if (!(await root.get()).exists) await root.create({ revision: 1, schemaVersion: 1 });
  const password = await hashPassword(localPassword);
  const db = await openFirestoreDatabase(firestore);
  await db.run(() => {
    if (db.prepare('SELECT COUNT(*) AS count FROM users').get().count) return;
    const ids = {};
    for (const user of localUsers) {
      ids[user.username] = Number(db.prepare('INSERT INTO users (username, name, password, role) VALUES (?, ?, ?, ?)')
        .run(user.username, user.name, password, user.role).lastInsertRowid);
    }
    const game = Number(db.prepare('INSERT INTO games (name, description, gm_id) VALUES (?, ?, ?)')
      .run('Testowa kampania', 'Dane syntetyczne', ids['test-gm']).lastInsertRowid);
    for (const hero of heroes) {
      const id = Number(db.prepare('INSERT INTO characters (user_id, name, class, level, species, background, subclass) VALUES (?, ?, ?, 1, ?, ?, ?)')
        .run(ids[hero.owner], hero.name, hero.class, 'Człowiek (Human)', 'Żołnierz (Soldier)', '').lastInsertRowid);
      const statistics = emptyStatistics();
      Object.assign(statistics.values, { tempHp: 0, speed: 30, deathSuccesses: 0, deathFailures: 0, hitDice: 1 }, hero.values);
      if (hero.spells) statistics.spells.selections = { book: hero.spells, prepared: hero.spells };
      db.prepare('INSERT INTO character_statistics (character_id, data) VALUES (?, ?)').run(id, JSON.stringify(statistics));
      db.prepare("INSERT INTO game_members (game_id, character_id, status) VALUES (?, ?, 'accepted')").run(game, id);
    }
  });
  return db;
}
