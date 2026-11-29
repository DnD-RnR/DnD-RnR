export const isMonk = character => character.class?.includes('Monk') === true;
export const martialArtsDie = level => level >= 17 ? 12 : level >= 11 ? 10 : level >= 5 ? 8 : 6;

export function attackSequenceProfile(character, stats, resources) {
  const { class: className, subclass, level } = character;
  const fighter = className.includes('Fighter');
  const valor = className === 'Bard' && subclass === 'College of Valor' && level >= 6;
  const knight = fighter && subclass === 'Eldritch Knight' && level >= 7;
  const feats = className === 'Warlock' ? stats.traits?.invocations ?? [] : [];
  const canBondPact = feats.includes('pact-of-the-blade');
  const thirsting = canBondPact && level >= 5 && feats.includes('thirsting-blade');
  const monkFocusMax = isMonk(character) && level >= 2 ? level : 0;
  return {
    maxAttacks: fighter && level >= 20 ? 4 : fighter && level >= 11 ? 3
      : valor || level >= 5 && /Fighter|Barbarian|Monk|Paladin|Ranger/.test(className) ? 2 : 1,
    attackSpellLevel: knight && level >= 18 ? 2 : valor || knight ? 0 : null,
    attackSpellWizard: knight,
    canBondPact,
    pactAttackLimit: thirsting ? level >= 12 && feats.includes('devouring-blade') ? 3 : 2 : 1,
    monkFocusMax, monkFocus: Math.max(0, monkFocusMax - (resources.monkFocusSpent ?? 0)),
    monkFlurryAttacks: monkFocusMax ? level >= 10 ? 3 : 2 : 0,
  };
}
