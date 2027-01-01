import { characterClasses, classKey } from '../shared/class-levels.mjs';
import { randomUUID } from 'node:crypto';

// The row of a character holds its first class with the level in that class. Other
// classes have their own table, which earlier versions neither read nor change:
// after a withdrawn deployment they see a character of the first class only, and
// what they save cannot destroy the rest.
//
// An earlier version can also delete a character and give its number to a new one.
// The classes therefore carry a mark, repeated in the resources of the character,
// which every version keeps as they are.
const markOf = (db, id) => db.prepare("SELECT json_extract(data, '$.classesMark') AS mark FROM character_spell_resources WHERE character_id = ?").get(id)?.mark;

function otherClasses(db, row) {
  const stored = db.prepare('SELECT data FROM character_classes WHERE character_id = ?').get(row.id);
  if (!stored) return [];
  const { mark, classes } = JSON.parse(stored.data);
  return mark && mark === markOf(db, row.id) ? classes.filter(entry => classKey(entry.class) !== classKey(row.class)) : [];
}

// Every character read for the rules goes through here, so that "level" is its total.
export function withClasses(db, row) {
  const others = row ? otherClasses(db, row) : [];
  if (!others.length) return row;
  const classes = [{ class: row.class, level: row.level, subclass: row.subclass }, ...others.map(({ class: name, level, subclass }) => ({ class: name, level, subclass }))];
  return { ...row, level: Math.min(20, classes.reduce((sum, entry) => sum + entry.level, 0)), classes };
}
export const characterById = (db, id) => withClasses(db, db.prepare('SELECT * FROM characters WHERE id = ?').get(id));

// Saves the levels and subclasses. What else is stored with a class stays.
export function saveClasses(db, character) {
  const [first, ...others] = characterClasses(character);
  db.prepare('UPDATE characters SET level = ?, subclass = ? WHERE id = ?').run(first.level, first.subclass, character.id);
  const row = db.prepare('SELECT data FROM character_classes WHERE character_id = ?').get(character.id);
  if (!others.length) { if (row) db.prepare('DELETE FROM character_classes WHERE character_id = ?').run(character.id); return; }
  const previous = row ? JSON.parse(row.data) : null, known = markOf(db, character.id);
  const mark = known ?? randomUUID(), kept = previous && previous.mark === known ? previous.classes : [];
  if (!known) db.prepare(`INSERT INTO character_spell_resources (character_id, data) VALUES (?, json_object('classesMark', ?))
    ON CONFLICT(character_id) DO UPDATE SET data = json_set(data, '$.classesMark', ?)`).run(character.id, mark, mark);
  const classes = others.map(entry => ({ ...kept.find(old => old.class === entry.class), ...entry }));
  db.prepare('INSERT OR REPLACE INTO character_classes (character_id, data) VALUES (?, ?)').run(character.id, JSON.stringify({ mark, classes }));
}
