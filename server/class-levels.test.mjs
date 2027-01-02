import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { openDatabase } from './db.mjs';
import { characterById, saveClasses } from './characters.mjs';
import { resourceState, saveResources, secondWindMaximum, speciesResourceState } from './spell-resources.mjs';
import { emptyStatistics } from './statistics.mjs';
import { statisticsSummary } from './statistics-summary.mjs';
import { fighterProfile } from './fighter.mjs';
import { clericResources } from './cleric.mjs';
import { paladinResources } from './paladin.mjs';
import { bardResources } from './bard.mjs';
import { rogueSneakDice } from './battle/fighters.mjs';
import { characterTraits } from '../shared/character-traits.mjs';
import { poolsOf } from '../shared/class-pools.mjs';
import { rageProfile } from '../shared/barbarian.mjs';
import { druidProfile } from '../shared/druid.mjs';
import { invocationCount } from '../shared/warlock-invocations.mjs';
import { maneuverCount } from '../shared/maneuvers.mjs';
import { weaponMasteryCount } from '../shared/weapon-mastery.mjs';
import { classLevel, classesLabel, firstClass, subclassLevel } from '../shared/class-levels.mjs';

const Fighter = 'Wojownik (Fighter)', Wizard = 'Czarodziej (Wizard)';
const make = (...classes) => ({ id: 1, name: 'Hero', species: 'Ork (Orc)', background: 'Żołnierz (Soldier)', class: classes[0][0], subclass: classes[0][2] ?? '',
  level: classes.reduce((sum, entry) => sum + entry[1], 0), ...(classes.length > 1 && { classes: classes.map(([name, level, subclass = '']) => ({ class: name, level, subclass })) }) });

test('a character of one class has the same level in the class and in total', () => {
  const one = make([Fighter, 5, 'Champion']);
  assert.deepEqual([classLevel(one, 'Fighter'), classLevel(one, 'Wizard'), subclassLevel(one, 'Champion'), one.level], [5, 0, 5, 5]);
  assert.equal(subclassLevel(make([Fighter, 2, 'Champion']), 'Champion'), 0);
  assert.equal(subclassLevel(make([Wizard, 5, 'Champion']), 'Champion'), 0, 'a subclass works only in its own class');
  assert.equal(classesLabel(one), Fighter);
});

test('features and their uses follow the class, proficiency and species the total', () => {
  const mixed = make([Fighter, 5, 'Battle Master'], ['Barbarzyńca (Barbarian)', 2], ['Łotrzyk (Rogue)', 3, 'Thief']);
  assert.equal(mixed.level, 10);
  assert.equal(fighterProfile(mixed).surgeMax, 1);
  assert.equal(fighterProfile(mixed).tacticalMaster, false, 'not the 10 levels in total');
  assert.equal(secondWindMaximum(mixed), 3);
  assert.equal(maneuverCount(mixed), 3);
  assert.equal(rogueSneakDice(mixed), 2);
  assert.equal(rageProfile(mixed).max, rageProfile(make(['Barbarzyńca (Barbarian)', 2])).max);
  const pool = poolsOf({ character: mixed, modifiers: {}, feats: [] }).find(entry => entry.id === 'superiority');
  assert.deepEqual([pool.max, pool.die], [4, 8]);
  const stats = emptyStatistics();
  Object.assign(stats.values, { str: 16, dex: 14, con: 14, int: 10, wis: 10, cha: 10, hp: 50, maxHp: 50 });
  assert.equal(statisticsSummary(mixed, stats, []).proficiency, 4);
  assert.equal(characterTraits(mixed, stats).hitDiceTotal, 10);
  assert.equal(weaponMasteryCount(mixed), weaponMasteryCount(make([Fighter, 5])) + weaponMasteryCount(make(['Barbarzyńca (Barbarian)', 2])) + 2);
});

test('every class resource reads the level of its own class', () => {
  const mixed = make(['Kleryk (Cleric)', 2], ['Paladyn (Paladin)', 3, 'Oath of Vengeance'], ['Bard', 5, 'College of Lore'], ['Druid', 4, 'Circle of the Moon'], ['Czarnoksiężnik (Warlock)', 2], ['Zaklinacz (Sorcerer)', 3]);
  assert.equal(clericResources(mixed, {}).channelMax, 2);
  assert.equal(clericResources(mixed, {}).interventionAvailable, false);
  assert.equal(paladinResources(mixed, {}).layOnHandsMax, 15);
  assert.deepEqual([bardResources(mixed, 3, {}).die, bardResources(mixed, 3, {}).peerlessSkill], [8, false]);
  assert.equal(druidProfile(mixed).max, druidProfile(make(['Druid', 4, 'Circle of the Moon'])).max);
  assert.equal(invocationCount(mixed), 3);
  assert.equal(poolsOf({ character: mixed, modifiers: {}, feats: [] }).find(entry => entry.id === 'sorcery').max, 3);
});

function stored() {
  const db = openDatabase();
  db.exec(`INSERT INTO users (id, username, name, password, role) VALUES (1,'ania','Ania','x','player');
    INSERT INTO characters (id,user_id,name,class,level,species,background,subclass) VALUES (1,1,'Hero','${Fighter}',3,'Ork (Orc)','','Champion');`);
  db.prepare('INSERT INTO character_statistics VALUES (1, ?)').run(JSON.stringify(emptyStatistics()));
  return db;
}

test('further classes are kept apart from the row, and one class adds no record', () => {
  const db = stored();
  try {
    assert.equal(Object.hasOwn(characterById(db, 1), 'classes'), false);
    saveClasses(db, characterById(db, 1));
    assert.equal(db.prepare('SELECT count(*) AS n FROM character_classes').get().n, 0);
    saveClasses(db, { ...characterById(db, 1), level: 5, classes: [{ class: Fighter, level: 3, subclass: 'Champion' }, { class: Wizard, level: 2, subclass: '', spells: { selections: { book: ['shield'] } } }] });
    assert.deepEqual({ ...db.prepare('SELECT class, level, subclass FROM characters').get() }, { class: Fighter, level: 3, subclass: 'Champion' });
    const hero = characterById(db, 1);
    assert.deepEqual([hero.level, classesLabel(hero), firstClass(hero).level], [5, `${Fighter} 3 / ${Wizard} 2`, 3]);
    assert.equal(speciesResourceState(db, 1).maxAdrenalineRush, 3, 'proficiency of level 5');
    // Ordinary saves of resources keep the mark, and a new level keeps what is stored with the class.
    saveResources(db, 1, { ...resourceState(db, 1), secondWindUses: 1 });
    saveClasses(db, { ...hero, level: 6, classes: [hero.classes[0], { ...hero.classes[1], level: 3, subclass: 'Evoker' }] });
    assert.equal(characterById(db, 1).level, 6);
    assert.deepEqual(JSON.parse(db.prepare('SELECT data FROM character_classes').get().data).classes[0].spells, { selections: { book: ['shield'] } });
  } finally { db.close(); }
});

test('a new character does not inherit classes left by a deleted one', () => {
  const db = stored();
  try {
    saveClasses(db, { ...characterById(db, 1), level: 5, classes: [{ class: Fighter, level: 3, subclass: 'Champion' }, { class: Wizard, level: 2, subclass: '' }] });
    const left = db.prepare('SELECT * FROM character_classes').get();
    db.exec('DELETE FROM characters');
    assert.equal(db.prepare('SELECT count(*) AS n FROM character_classes').get().n, 0);
    // An earlier version has no trigger, so the record stays and the number is used again.
    db.exec(`INSERT INTO characters (id,user_id,name,class,level) VALUES (1,1,'Other','${Fighter}',1)`);
    db.prepare('INSERT INTO character_classes VALUES (?, ?)').run(left.character_id, left.data);
    assert.equal(characterById(db, 1).level, 1);
    assert.equal(Object.hasOwn(characterById(db, 1), 'classes'), false);
  } finally { db.close(); }
});

// Reading a row directly gives the level of the first class as if it were the total.
test('the server reads the class and level of a character in one place', () => {
  // The administrator edits the first class, and a list for the players adds the rest itself.
  const allowed = { 'index.mjs': 4, 'inspiration.mjs': 1 }, found = {};
  const files = dir => readdirSync(new URL(dir, import.meta.url), { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? files(`${dir}${entry.name}/`) : [`${dir}${entry.name}`]);
  for (const file of files('./').filter(name => name.endsWith('.mjs') && !name.endsWith('.test.mjs'))) {
    const source = readFileSync(new URL(file, import.meta.url), 'utf8');
    for (const query of source.match(/(?<!withClasses\(db, )db\.prepare\((['"`])(?:(?!\1)[\s\S])*?\1\)/g) ?? []) {
      if (/FROM characters|JOIN characters/.test(query) && /SELECT (?:\*|c\.\*)|[ ,.]level\b/.test(query)) found[file.slice(2)] = (found[file.slice(2)] ?? 0) + 1;
    }
  }
  assert.deepEqual(found, allowed);
});
