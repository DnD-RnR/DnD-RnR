import { classLevel, proficiencyBonus, subclassLevel } from './class-levels.mjs';
import { rageProfile } from './barbarian.mjs';
import { druidProfile } from './druid.mjs';
import { psiResources } from './psi-warrior.mjs';

// Uses of abilities that have a maximum and come back after a rest. Each entry
// says who has it, how much and when it returns. The number already spent is kept
// in the resources of the character, under "pools".
//
// Counters from before this list keep their own fields, which the previous
// version also reads: "spent" holds the uses taken, "left" the uses that remain
// (none stored means all), "used" a mark of the only use.
//
// "short": how much a Short Rest gives back, true for everything. A Long Rest
// always gives back everything.
const is = (name, level, subclass) => ({ character }) => (subclass ? subclassLevel(character, subclass) : classLevel(character, name)) >= level;
const feat = name => ({ feats }) => feats.includes(name);
const atLeastOne = ability => ({ modifiers }) => Math.max(1, modifiers[ability] ?? 0);
const proficiency = ({ character }) => proficiencyBonus(character.level);
// The value for a level, from the first step that it reaches: [[17, 3], [9, 1]].
const by = (name, steps) => ({ character }) => { const level = classLevel(character, name); return steps.find(([from]) => level >= from)?.[1] ?? 0; };

export const classPools = [
  { id: 'second-wind', label: 'Second Wind', owner: is('Fighter', 1), max: by('Fighter', [[10, 4], [4, 3], [1, 2]]), left: 'secondWindUses', short: () => 1 },
  { id: 'action-surge', label: 'Action Surge', owner: is('Fighter', 2), max: by('Fighter', [[17, 2], [2, 1]]), left: 'actionSurgeUses', short: () => true },
  { id: 'indomitable', label: 'Indomitable', owner: is('Fighter', 9), max: by('Fighter', [[17, 3], [13, 2], [9, 1]]), spent: 'fighterIndomitableSpent' },
  { id: 'psionic-energy', label: 'Kości Psionic Energy', owner: is('Fighter', 3, 'Psi Warrior'), max: ({ character }) => psiResources(character, {}).psiMax, left: 'psiUses', short: () => 1, die: ({ character }) => psiResources(character, {}).psiSides },
  { id: 'rage', label: 'Szał (Rage)', owner: is('Barbarian', 1), max: ({ character }) => rageProfile(character).max, left: 'rageUses', short: () => 1 },
  { id: 'warrior-of-the-gods', label: 'Warrior of the Gods', owner: is('Barbarian', 3, 'Path of the Zealot'), max: by('Barbarian', [[17, 7], [12, 6], [6, 5], [3, 4]]), spent: 'zealotDiceSpent', die: () => 12 },
  { id: 'bardic-inspiration', label: 'Bardic Inspiration', owner: is('Bard', 1), max: atLeastOne('cha'), spent: 'bardicSpent', short: ({ character }) => classLevel(character, 'Bard') >= 5, die: by('Bard', [[15, 12], [10, 10], [5, 8], [1, 6]]) },
  { id: 'focus', label: 'Punkty skupienia (Focus Points)', owner: is('Monk', 2), max: ({ character }) => classLevel(character, 'Monk'), spent: 'monkFocusSpent', short: () => true },
  { id: 'lay-on-hands', label: 'Lay on Hands (PW)', owner: is('Paladin', 1), max: ({ character }) => 5 * classLevel(character, 'Paladin'), spent: 'layOnHandsSpent' },
  { id: 'paladin-smite', label: 'Paladin’s Smite bez miejsca', owner: is('Paladin', 2), max: () => 1, used: 'paladinSmiteUsed' },
  { id: 'paladin-channel', label: 'Channel Divinity (Paladyn)', owner: is('Paladin', 3), max: by('Paladin', [[11, 3], [3, 2]]), spent: 'channelDivinitySpent', short: () => 1 },
  { id: 'cleric-channel', label: 'Channel Divinity (Kleryk)', owner: is('Cleric', 2), max: by('Cleric', [[18, 4], [6, 3], [2, 2]]), spent: 'clericChannelSpent', short: () => 1 },
  { id: 'wild-shape', label: 'Wild Shape', owner: is('Druid', 2), max: ({ character }) => druidProfile(character).max, left: 'wildShapeUses', storedMax: 'wildShapeMax', short: () => 1 },
  { id: 'moonlight-step', label: 'Moonlight Step', owner: is('Druid', 10, 'Circle of the Moon'), max: atLeastOne('wis'), spent: 'moonlightStepSpent' },
  { id: 'tireless', label: 'Tireless', owner: is('Ranger', 10), max: atLeastOne('wis'), spent: 'tirelessSpent' },
  { id: 'dark-ones-luck', label: 'Dark One’s Own Luck', owner: is('Warlock', 6, 'Fiend Patron'), max: atLeastOne('cha'), spent: 'darkLuckSpent' },
  { id: 'magical-cunning', label: 'Magical Cunning', owner: is('Warlock', 2), max: () => 1, used: 'magicalCunningUsed' },
  { id: 'contact-patron', label: 'Contact Patron', owner: is('Warlock', 9), max: () => 1, used: 'contactPatronUsed' },
  { id: 'clairvoyant-combatant', label: 'Clairvoyant Combatant', owner: is('Warlock', 6, 'Great Old One Patron'), max: () => 1, used: 'clairvoyantUsed', short: () => true },
  { id: 'arcane-recovery', label: 'Arcane Recovery', owner: is('Wizard', 1), max: () => 1, used: 'arcaneRecoveryUsed' },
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

const entry = id => classPools.find(pool => pool.id === id);
function remaining(pool, max, state) {
  if (pool.used) return state[pool.used] ? 0 : max;
  if (pool.spent) return Math.max(0, max - (state[pool.spent] ?? 0));
  if (!pool.left) return Math.max(0, max - (state.pools?.[pool.id] ?? 0));
  // Uses gained with a level since the number was stored are not spent.
  const gained = pool.storedMax ? Math.max(0, max - (state[pool.storedMax] ?? max)) : 0;
  return Math.max(0, Math.min(max, (state[pool.left] ?? max) + gained));
}

// "subject": the character, its ability modifiers and the names of its feats.
export const poolMax = (id, character, modifiers = {}, feats = []) => entry(id).owner({ character, feats }) ? entry(id).max({ character, modifiers }) : 0;
export const poolLeft = (id, character, state, modifiers) => remaining(entry(id), poolMax(id, character, modifiers), state ?? {});
export function poolsOf(subject, state = {}) {
  return classPools.filter(pool => pool.owner(subject)).map(pool => {
    const max = pool.max(subject);
    return { id: pool.id, label: pool.label, max, remaining: remaining(pool, max, state),
      rest: pool.short?.(subject) ? 'short' : 'long', ...(Number.isInteger(pool.short?.(subject)) && { regain: pool.short(subject) }),
      ...(pool.die && { die: pool.die(subject) }), ...(pool.manual && { manual: true }) };
  });
}
export function changePool(state, id, spent) {
  state.pools = { ...state.pools, [id]: Math.max(0, (state.pools?.[id] ?? 0) + spent) };
}
export function restPools(character, state, kind) {
  if (kind === 'long') delete state.pools;
  for (const pool of classPools) {
    const back = kind === 'long' || pool.short?.({ character });
    if (!back) continue;
    if (pool.used) { if (state[pool.used]) state[pool.used] = false; }
    else if (pool.spent) { if (state[pool.spent]) state[pool.spent] = back === true ? 0 : Math.max(0, state[pool.spent] - back); }
    else if (!pool.left) { if (state.pools?.[pool.id]) delete state.pools[pool.id]; }
    else if (pool.owner({ character, feats: [] })) {
      const max = pool.max({ character });
      state[pool.left] = back === true ? max : Math.min(max, remaining(pool, max, state) + back);
      if (pool.storedMax) state[pool.storedMax] = max;
    }
  }
}
