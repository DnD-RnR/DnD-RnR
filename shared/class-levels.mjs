// A character has one level in total and a level in every class it took. Features,
// their uses and their dice follow the level of the class that gives them. Species,
// proficiency, cantrips and feats follow the total.
//
// "level", "class" and "subclass" of a character mean the total and its first class.
// "classes" is present only when there is more than one:
// [{ class: 'Wojownik (Fighter)', level: 3, subclass: 'Champion' }, …], first class first.
import options from './character-options.json' with { type: 'json' };

export const classKey = name => name?.match(/\((\w+)\)/)?.[1] ?? name ?? '';

export const characterClasses = character => character?.classes
  ?? (character?.class ? [{ class: character.class, level: character.level ?? 1, subclass: character.subclass ?? '' }] : []);
export const firstClass = character => characterClasses(character)[0] ?? { class: '', level: character?.level ?? 1, subclass: '' };

// The level in one class, 0 without it: classLevel(character, 'Monk').
export const classLevel = (character, name) => characterClasses(character).find(entry => classKey(entry.class) === name)?.level ?? 0;

const classOfSubclass = new Map(options.classes.flatMap(entry => entry.subclasses.map(name => [name, classKey(entry.name)])));
// The level in the class of this subclass, 0 before the subclass is taken.
export function subclassLevel(character, subclass) {
  const level = characterClasses(character).find(entry => entry.subclass === subclass && classKey(entry.class) === classOfSubclass.get(subclass))?.level ?? 0;
  return level >= 3 ? level : 0;
}

// The same character seen as a member of one class only, for tables of that class.
export function asClass(character, name) {
  const entry = characterClasses(character).find(candidate => classKey(candidate.class) === name);
  return entry && { ...character, ...entry, classes: undefined };
}

// A participant of a battle carries its total as "level", and the levels in its
// classes only when they differ from it.
export const fighterClassLevel = (fighter, name) => fighter?.classLevels ? fighter.classLevels[name] ?? 0 : fighter?.level ?? 0;
export const battleClassLevels = character => character?.classes
  && Object.fromEntries(character.classes.map(entry => [classKey(entry.class), entry.level]));

export const proficiencyBonus = level => 2 + Math.floor((level - 1) / 4);

// "Wojownik (Fighter) 3 / Czarodziej (Wizard) 2"; one class keeps its bare name.
export const classesLabel = character => character?.classes
  ? character.classes.map(entry => `${entry.class} ${entry.level}`).join(' / ') : character?.class ?? '';
