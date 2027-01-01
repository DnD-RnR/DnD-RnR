import { classLevel, subclassLevel } from './class-levels.mjs';
export const psiWarrior = c => subclassLevel(c, 'Psi Warrior') >= 3;
export function psiResources(c, state) {
  // Only the level-three feature is implemented; its resource table still scales.
  const level = classLevel(c, 'Fighter');
  const max = !psiWarrior(c) ? 0 : level >= 17 ? 12 : level >= 13 ? 10 : level >= 9 ? 8 : level >= 5 ? 6 : 4;
  return { psiMax: max, psiSides: level >= 17 ? 12 : level >= 11 ? 10 : level >= 5 ? 8 : 6,
    psiUses: Math.max(0, Math.min(max, state.psiUses ?? max)), telekineticMovementAvailable: max > 0 && state.telekineticMovementAvailable !== false };
}
export function restPsi(c, state, rest) {
  const p = psiResources(c, state);
  if (!p.psiMax) return;
  state.psiUses = rest === 'long' ? p.psiMax : Math.min(p.psiMax, p.psiUses + 1);
  state.telekineticMovementAvailable = true;
}
