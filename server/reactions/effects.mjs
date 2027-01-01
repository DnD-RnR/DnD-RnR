import { strongestEffects } from '../../shared/timed-effects.mjs';
import { context } from './flow.mjs';
import { resources } from './world.mjs';

// Effects of spells that last in the time of the world and hold something that
// can be used up. A character keeps them between battles.
export const timed = (f, spellId) => strongestEffects(f?.timedEffects).find(effect => effect.spellId === spellId) ?? null;
export function changeTimed(f, spellId, change) {
  const id = timed(f, spellId)?.id;
  const update = effects => (effects ?? []).flatMap(effect => effect.id !== id ? [effect] : change(effect) === false ? [] : [effect]);
  f.timedEffects = update(f.timedEffects);
  if (f.characterId) resources(f, state => { state.activeEffects = update(state.activeEffects); });
}

const spheres = 'elminster-s-effulgent-spheres';
export const spheresOf = f => timed(f, spheres)?.remaining ?? 0;
// The spell ends with the last sphere.
export function spendSphere(f) { changeTimed(f, spheres, effect => --effect.remaining > 0); }

// Hit Points that will be lost at the end of the next turns, see Time Dilation.
export function addDebt(f, rolls) {
  f.hpDebts = [...(f.hpDebts ?? []), rolls];
  keepDebts(f);
}
const keepDebts = f => { if (f.characterId) resources(f, state => { if (f.hpDebts?.length) state.hpDebts = f.hpDebts; else delete state.hpDebts; }); };
export function payDebts(f) {
  if (!f.hpDebts?.length) return;
  const { b, log, loseHp } = context();
  const due = f.hpDebts.reduce((sum, rolls) => sum + rolls[0], 0);
  f.hpDebts = f.hpDebts.map(rolls => rolls.slice(1)).filter(rolls => rolls.length);
  keepDebts(f);
  loseHp(f, due);
  log(b, `${f.name}: Time Dilation — traci ${due} PW (to nie obrażenia).`);
}
