import { classLevel, subclassLevel, proficiencyBonus } from './class-levels.mjs';
// Uses of abilities that have a maximum and come back after a rest. Each entry
// says who has it, how much and when it returns. The number already spent is kept
// in the resources of the character, under "pools".
const is = (name, level, subclass) => ({ character }) => (subclass ? subclassLevel(character, subclass) : classLevel(character, name)) >= level;
const feat = name => ({ feats }) => feats.includes(name);
const atLeastOne = ability => ({ modifiers }) => Math.max(1, modifiers[ability] ?? 0);
const proficiency = ({ character }) => proficiencyBonus(character.level);

export const classPools = [
  { id: 'superiority', label: 'Kości przewagi (Superiority Dice)', owner: is('Fighter', 3, 'Battle Master'), short: () => true,
    max: ({ character }) => { const level = classLevel(character, 'Fighter'); return level >= 15 ? 6 : level >= 7 ? 5 : 4; },
    die: ({ character }) => { const level = classLevel(character, 'Fighter'); return level >= 18 ? 12 : level >= 10 ? 10 : 8; } },
  { id: 'sorcery', label: 'Punkty czarnoksięstwa (Sorcery Points)', owner: is('Sorcerer', 2), max: ({ character }) => classLevel(character, 'Sorcerer'), manual: true },
  { id: 'warding-flare', label: 'Warding Flare', owner: is('Cleric', 3, 'Light Domain'), max: atLeastOne('wis'), short: ({ character }) => classLevel(character, 'Cleric') >= 6 },
  { id: 'cosmic-omen', label: 'Cosmic Omen', owner: is('Druid', 6, 'Circle of the Stars'), max: atLeastOne('wis') },
  { id: 'restore-balance', label: 'Restore Balance', owner: is('Sorcerer', 3, 'Clockwork Sorcery'), max: atLeastOne('cha') },
  { id: 'glorious-defense', label: 'Glorious Defense', owner: is('Paladin', 15, 'Oath of Glory'), max: atLeastOne('cha') },
  { id: 'living-legend', label: 'Living Legend', owner: is('Paladin', 20, 'Oath of Glory'), max: () => 1 },
  { id: 'illusory-self', label: 'Illusory Self', owner: is('Wizard', 10, 'Illusionist'), max: () => 1, short: () => true },
  { id: 'steps-of-the-fey', label: 'Steps of the Fey (Misty Step bez miejsca)', owner: is('Warlock', 3, 'Archfey Patron'), max: atLeastOne('cha') },
  { id: 'beguiling-defenses', label: 'Beguiling Defenses', owner: is('Warlock', 10, 'Archfey Patron'), max: () => 1 },
  { id: 'spell-thief', label: 'Spell Thief', owner: is('Rogue', 17, 'Arcane Trickster'), max: () => 1 },
  { id: 'arcane-omens', label: 'Arcane Omens (Helpful Premonition)', owner: feat('Arcane Omens'), max: proficiency },
  { id: 'transmuted-anatomy', label: 'Transmuted Anatomy (+1k4 do CON)', owner: feat('Transmuted Anatomy'), max: proficiency },
  { id: 'steel-yourself', label: 'Survivor (Steel Yourself)', owner: feat('Survivor'), max: () => 1 },
  { id: 'helpful-friend', label: 'Familiar Friend (pomoc chowańca)', owner: feat('Familiar Friend'), max: proficiency, manual: true },
];

// "subject": the character, its ability modifiers and the names of its feats.
export function poolsOf(subject, state = {}) {
  return classPools.filter(pool => pool.owner(subject)).map(pool => {
    const max = pool.max(subject);
    return { id: pool.id, label: pool.label, max, remaining: Math.max(0, max - (state.pools?.[pool.id] ?? 0)),
      rest: pool.short?.(subject) ? 'short' : 'long', ...(pool.die && { die: pool.die(subject) }), ...(pool.manual && { manual: true }) };
  });
}
export function changePool(state, id, spent) {
  state.pools = { ...state.pools, [id]: Math.max(0, (state.pools?.[id] ?? 0) + spent) };
}
export function restPools(character, state, kind) {
  if (!state.pools) return;
  if (kind === 'long') { delete state.pools; return; }
  for (const pool of classPools) if (state.pools[pool.id] && pool.short?.({ character })) delete state.pools[pool.id];
}
