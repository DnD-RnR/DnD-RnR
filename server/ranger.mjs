import { poolMax, poolLeft } from '../shared/class-pools.mjs';
import { classLevel } from '../shared/class-levels.mjs';
// SRD 5.2.1, Ranger level 10, Tireless: a Magic action gives the ranger 1d8 + Wisdom
// Temporary Hit Points, as many times per Long Rest as the Wisdom modifier. The
// lower Exhaustion after a Short Rest is part of the rest itself.
export const isTireless = character => classLevel(character, 'Ranger') >= 10;

export function tirelessProfile(character, wisdom, state) {
  if (!isTireless(character)) return null;
  const bonus = wisdom == null ? null : Math.floor((wisdom - 10) / 2), modifiers = { wis: bonus };
  return { bonus, max: poolMax('tireless', character, modifiers), remaining: poolLeft('tireless', character, state, modifiers) };
}
