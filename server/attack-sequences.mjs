import { classLevel, subclassLevel } from '../shared/class-levels.mjs';
export const isMonk = character => classLevel(character, 'Monk') > 0;
export const martialArtsDie = level => level >= 17 ? 12 : level >= 11 ? 10 : level >= 5 ? 8 : 6;
const extraAttack = ['Fighter', 'Barbarian', 'Monk', 'Paladin', 'Ranger'];

// Extra Attack of several classes does not add up: the best one counts.
export function attackSequenceProfile(character, stats, resources) {
  const fighter = classLevel(character, 'Fighter'), monk = classLevel(character, 'Monk'), warlock = classLevel(character, 'Warlock');
  const valor = subclassLevel(character, 'College of Valor') >= 6;
  const knight = subclassLevel(character, 'Eldritch Knight');
  const feats = warlock ? stats.traits?.invocations ?? [] : [];
  const canBondPact = feats.includes('pact-of-the-blade');
  const thirsting = canBondPact && warlock >= 5 && feats.includes('thirsting-blade');
  const monkFocusMax = monk >= 2 ? monk : 0;
  return {
    maxAttacks: fighter >= 20 ? 4 : fighter >= 11 ? 3
      : valor || extraAttack.some(name => classLevel(character, name) >= 5) ? 2 : 1,
    attackSpellLevel: knight >= 18 ? 2 : valor || knight >= 7 ? 0 : null,
    attackSpellWizard: knight >= 7,
    canBondPact,
    pactAttackLimit: thirsting ? warlock >= 12 && feats.includes('devouring-blade') ? 3 : 2 : 1,
    monkFocusMax, monkFocus: Math.max(0, monkFocusMax - (resources.monkFocusSpent ?? 0)),
    monkFlurryAttacks: monkFocusMax ? monk >= 10 ? 3 : 2 : 0,
  };
}
