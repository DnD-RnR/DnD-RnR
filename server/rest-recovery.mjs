import { classLevel, subclassLevel } from '../shared/class-levels.mjs';
import { isLandDruid } from '../shared/druid.mjs';
import { spellcastingProfile } from '../shared/spellcasting.mjs';

export const isWizard = character => classLevel(character, 'Wizard') > 0;

export function spellRecovery(character, state, kind) {
  const arcane = kind === 'arcaneRecovery';
  const flag = arcane ? 'arcaneRecoveryUsed' : 'naturalRecoverySlotsUsed';
  const eligible = arcane ? isWizard(character) : subclassLevel(character, 'Circle of the Land') >= 6;
  if (!eligible || state[flag]) return null;

  const limit = Math.ceil(classLevel(character, arcane ? 'Wizard' : 'Druid') / 2);
  const slots = spellcastingProfile(character).slots.slice(0, Math.min(5, limit)).flatMap((total, index) => {
    const level = index + 1;
    const spent = Math.min(state.spent?.[index] ?? 0, total + (arcane ? 0 : state.druidCreatedSlots?.[level] ?? 0));
    return spent > 0 ? [{ level, spent }] : [];
  });
  return { flag, limit, slots };
}

export function validRecoveryLevels(recovery, levels) {
  if (!recovery || !Array.isArray(levels) || levels.length === 0 || levels.length > recovery.limit) return false;
  const count = new Map();
  let cost = 0;
  for (const level of levels) {
    const slot = recovery.slots.find(slot => slot.level === level);
    const quantity = (count.get(level) ?? 0) + 1;
    if (!slot || quantity > slot.spent) return false;
    count.set(level, quantity);
    cost += level;
  }
  return cost <= recovery.limit;
}

export const canRest = vitals => vitals?.hp !== 0 && (vitals?.deathFailures ?? 0) < 3;
