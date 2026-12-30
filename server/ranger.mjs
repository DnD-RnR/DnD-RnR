// SRD 5.2.1, Ranger level 10, Tireless: a Magic action gives the ranger 1d8 + Wisdom
// Temporary Hit Points, as many times per Long Rest as the Wisdom modifier. The
// lower Exhaustion after a Short Rest is part of the rest itself.
export const isTireless = character => Boolean(character.class?.includes('Ranger') && character.level >= 10);

export function tirelessProfile(character, wisdom, state) {
  if (!isTireless(character)) return null;
  const bonus = wisdom == null ? null : Math.floor((wisdom - 10) / 2), max = Math.max(1, bonus ?? 0);
  return { bonus, max, remaining: Math.max(0, max - (state.tirelessSpent ?? 0)) };
}
