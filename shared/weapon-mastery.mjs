import data from './trait-data.json' with { type: 'json' };
import weapons from './weapon-catalog.json' with { type: 'json' };

export const masteryProperties = {
  Cleave: 'Po trafieniu atakiem wręcz możesz wykonać atak przeciwko drugiej istocie w zasięgu.',
  Graze: 'Przy chybieniu zadajesz obrażenia równe modyfikatorowi cechy użytej do ataku.',
  Nick: 'Dodatkowy atak bronią lekką może być częścią akcji Atak zamiast akcji bonusowej.',
  Push: 'Po trafieniu możesz odepchnąć istotę do 10 stóp.',
  Sap: 'Po trafieniu istota ma utrudnienie do następnego rzutu na atak.',
  Slow: 'Po zadaniu obrażeń zmniejszasz szybkość istoty o 10 stóp.',
  Topple: 'Po trafieniu możesz zmusić istotę do rzutu obronnego na Kondycję; przy porażce pada.',
  Vex: 'Po zadaniu obrażeń masz ułatwienie do następnego rzutu na atak przeciwko tej istocie.',
};

// These classes always know two kinds, so the source tables have no column for them.
const fixedCounts = { 'Paladyn (Paladin)': 2, 'Łowca (Ranger)': 2, 'Łotrzyk (Rogue)': 2 };
const classEntry = character => Object.values(data.classes).find(entry => entry.name === character.class);

export function weaponMasteryCount(character) {
  if (Object.hasOwn(fixedCounts, character.class)) return character.level >= 1 ? fixedCounts[character.class] : 0;
  const resource = classEntry(character)?.resources?.find(entry => entry.name === 'Weapon Mastery');
  return Number(resource?.levels.find(entry => entry.level === character.level)?.value ?? 0);
}

export function weaponProficient(proficiencies, weapon) {
  return proficiencies.some(entry => {
    const text = entry.toLowerCase();
    return text.includes(weapon.category) && (weapon.category !== 'martial' || !text.includes('that have')
      || text.includes('finesse') && weapon.properties.includes('finezyjna') || text.includes('light') && weapon.properties.includes('lekka'));
  });
}

export function weaponMasteryEligible(character, weapon) {
  return weaponProficient([classEntry(character)?.core['Weapon Proficiencies'] ?? ''], weapon)
    && (!character.class?.includes('Barbarian') || weapon.type !== 'dystansowa');
}

// Barbarian and Fighter swap one kind per Long Rest; the others may change all of them.
export const weaponMasterySwapsOne = character => !Object.hasOwn(fixedCounts, character.class);

export function weaponMasteryChoicesValid(character, values) {
  const count = weaponMasteryCount(character);
  return Array.isArray(values) && values.length <= count && new Set(values).size === values.length &&
    values.every(id => weapons.some(weapon => weapon.id === id && weaponMasteryEligible(character, weapon)));
}

export function weaponMasteryReplacementCount(previous, selected) {
  return previous.filter(id => !selected.includes(id)).length;
}

export function weaponById(id) {
  return weapons.find(weapon => weapon.id === id);
}

export { weapons };
export const weaponsSortedByName = [...weapons].sort((first, second) => first.name.localeCompare(second.name, 'pl'));
