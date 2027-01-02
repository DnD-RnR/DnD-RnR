import { hasCondition, isIncapacitated } from '../shared/conditions.mjs';
import { endConcentration } from './concentration.mjs';
import { resourceState, saveResources } from './spell-resources.mjs';
import { own } from './shapes.mjs';

export function persistConditionState(db, fighter) {
  if (!fighter.characterId) return;
  const state = resourceState(db, fighter.characterId);
  state.manualConditions = fighter.manualConditions ?? [];
  state.prone = fighter.prone === true;
  state.conditionSources = (fighter.conditionSources ?? []).filter(effect => !effect.turnUndead);
  state.exhaustion = fighter.exhaustion ?? 0;
  saveResources(db, fighter.characterId, state);
}
export function syncConditionConsequences(db, b) {
  let concentrationEnded = false;
  for (const f of b.fighters) {
    if (hasCondition(f, 'unconscious') && !f.prone) { f.prone = true; persistConditionState(db, f); }
    if (isIncapacitated(f) && f.concentration) { endConcentration(db, f); concentrationEnded = true; }
    const self = own(f);
    if (self.rage && (hasCondition(f, 'unconscious') || isIncapacitated(f) && !self.rageProfile?.persistent)) self.rage = null;
  }
  return concentrationEnded;
}
export function endCondition(db, fighter, kind) {
  fighter[kind] = false;
  if (kind === 'unconscious') fighter.knockedOut = null;
  fighter.conditionSources = (fighter.conditionSources ?? []).filter(e => e.kind !== kind);
  if (kind === 'exhaustion') fighter.exhaustion = 0;
  fighter.manualConditions = (fighter.manualConditions ?? []).filter(c => c !== kind);
  fighter.spellConditions = (fighter.spellConditions ?? []).filter(c => c.kind !== kind);
  fighter.timedEffects = (fighter.timedEffects ?? []).filter(e => e.modifiers.condition !== kind);
  if (fighter.characterId) {
    const state = resourceState(db, fighter.characterId);
    state.activeEffects = (state.activeEffects ?? []).filter(e => e.modifiers.condition !== kind);
    state.manualConditions = fighter.manualConditions;
    state.conditionSources = fighter.conditionSources.filter(effect => !effect.turnUndead);
    state.exhaustion = fighter.exhaustion ?? 0;
    state.prone = fighter.prone === true;
  state.conditionSources = (fighter.conditionSources ?? []).filter(effect => !effect.turnUndead);
  state.exhaustion = fighter.exhaustion ?? 0;
    saveResources(db, fighter.characterId, state);
  }
}
export function endTimedCondition(db, fighter, effectId) {
  fighter.timedEffects = (fighter.timedEffects ?? []).filter(e => e.id !== effectId);
  if (fighter.characterId) {
    const state = resourceState(db, fighter.characterId);
    state.activeEffects = (state.activeEffects ?? []).filter(e => e.id !== effectId);
    saveResources(db, fighter.characterId, state);
  }
}
