import { knockedOut } from '../../shared/knockout.mjs';
import { syncKnockouts } from '../knockout.mjs';
import { check as requireValue } from '../../shared/errors.mjs';
import { syncTurnUndead } from '../cleric.mjs';
import { endEpicInvisible } from '../epic-boons.mjs';
import { syncBarbarianFeatures } from '../barbarian-features.mjs';
import { syncSpecies, releaseSpecies } from '../species.mjs';
import { advanceRetaliations } from '../protective-spells.mjs';
import { temporalSnapshot, validateSlowActions } from '../temporal-actions.mjs';
import { syncSourceConditions } from '../source-conditions.mjs';
import { isIncapacitated } from '../../shared/conditions.mjs';
import { syncConditionConsequences } from '../conditions.mjs';
import { releaseTimedEffects, syncTimedEffects } from '../timed-effects.mjs';
import { syncSpellConditions } from '../spell-conditions.mjs';
import { syncForms } from '../transformations.mjs';
import { syncPassives } from '../passives.mjs';
import { syncHex } from '../warlock-features.mjs';
import { syncDivineSense, syncVows } from '../paladin.mjs';
import { syncWildShapes, syncNatureSanctuary } from '../druid.mjs';
import { recordFiendDefeats } from '../warlock.mjs';
import { startFighterTurn, clearMasterySource } from '../fighter.mjs';
import { endRage, syncRage, extendRage, rageEnemy } from '../barbarian.mjs';
import { inspirationKinds } from '../inspiration.mjs';
import { syncDelayedSpellDamage } from '../delayed-spells.mjs';
import { syncSpellZones } from '../spell-zones.mjs';
import { releaseRepeatSpells, syncRepeatSpells } from '../repeat-spells.mjs';
import { dropReady, syncReady } from '../reactions/ready.mjs';
import { log, reconcileAttackMiss } from '../battle-log.mjs';
import { changeCombatGear, persistVitals } from './fighters.mjs';
import { finishSparing } from './damage.mjs';
import { syncCompanions } from './companions.mjs';
import { isParty } from '../../shared/sides.mjs';
import { timedFlySpeed } from '../../shared/timed-effects.mjs';
import { own } from '../shapes.mjs';
import { removeDeadMonsters } from './turns.mjs';

// Work done around every action, in a fixed order. The order matters: an effect
// ends before the ones that depend on it are checked. Keep it when adding a step.

// What the later steps compare with, and what an action leaves behind for the next one.
export function beginAction(db, b, action, body) {
  // Who flies is asked first: wings that ran out since the last action end right after.
  const flying = new Set((b?.fighters ?? []).filter(f => f.aloft && timedFlySpeed(f) > 0).map(f => f.id));
  if (b) syncSpecies(db, b);
  // An event continues the action that has caused it, so it clears nothing.
  const acts = b && action !== 'event' && !['event-report', 'ready-trigger', 'reaction-settings', 'block-reactions', 'close-together', 'restore-reaction', 'pool-change', 'aura-members', 'hide-end'].includes(body.kind);
  if (acts && !['graze', 'species-inspiration', 'award-inspiration', ...inspirationKinds].includes(body.kind)) b.lastRoll = null;
  if (acts && b.cleave && !(action === 'act' && (body.kind === 'attack' && body.cleave === true
    || ['concentration', 'spell-defense', 'spell-save', 'spell-effect'].includes(body.kind)))) b.cleave = null;
  const pending = b?.pending, fighters = b?.fighters ?? [];
  const damageSourceId = ['damage', 'spell-effect', 'resolve'].includes(body.kind) ? pending?.sourceId ?? pending?.actorId ?? null
    : body.kind === 'graze' ? b?.lastRoll?.actorId ?? null : null;
  return { damageSourceId, pending, flying, pendingStage: pending?.stage, temporal: b ? temporalSnapshot(b) : new Map(),
    damage: new Map(fighters.map(f => [f.id, f.damageTaken ?? 0])), hp: new Map(fighters.map(f => [f.id, f.hp])),
    slots: new Map(fighters.map(f => [f.id, [f.action, f.bonus, f.reaction]])) };
}

// Before an action: whatever ran out since the last one ends now.
export function synchronize({ db, b, action, body }) {
  syncTurnUndead(b);
  syncNatureSanctuary(b);
  syncPassives(db, b);
  syncSourceConditions(db, b);
  syncRage(db, b); syncBarbarianFeatures(db, b, persistVitals);
  syncSpellConditions(b, db);
  syncTimedEffects(db, b, persistVitals);
  if (syncConditionConsequences(db, b)) { syncSpellConditions(b, db); syncTimedEffects(db, b, persistVitals); }
  syncForms(db, b, persistVitals, log);
  syncWildShapes(db, b);
  syncDivineSense(db, b);
  requireValue(!b.fighters.some(f => f.relentlessRagePending) || action === 'act' && body.kind === 'relentless-rage', 'Najpierw rozstrzygnij Relentless Rage.');
  syncDelayedSpellDamage(b);
  syncSpellZones(db, b);
  syncRepeatSpells(db, b);
}

// After an action: the consequences for everybody in the battle.
export function settle({ db, b, action, body, before, damageSourceId, activeMember }) {
  if (action === 'act') validateSlowActions(b, before.temporal, body);
  const save = b.pending;
  if (save?.kind === 'spell' && save.stage === 'save' && (save !== before.pending || before.pendingStage !== 'save')) {
    const source = b.fighters.find(f => f.id === (save.sourceId ?? save.actorId));
    if (source && save.targets.some(t => rageEnemy(source, b.fighters.find(f => f.id === t.id)))) extendRage(b, source);
  }
  finishSparing(b);
  syncSourceConditions(db, b);
  syncRage(db, b);
  syncWildShapes(db, b);
  syncDivineSense(db, b);
  syncVows(b);
  syncSpecies(db, b);
  syncBarbarianFeatures(db, b, persistVitals);
  for (const f of b.fighters) { const slots = before.slots.get(f.id); if (slots && f.epicNightInvisible && body.kind !== 'epic-shadows' && ([f.action, f.bonus, f.reaction].some((value, i) => value && value !== slots[i]) && f.action !== 'Atak' || f.action === 'Atak' && !f.attacksLeft && !b.pending)) endEpicInvisible(db, f); }
  if (action === 'act') recordFiendDefeats({ db, b, before: before.hp, sourceId: damageSourceId, activeMember, persistVitals, log });
  syncHex(db, b);
  syncReady(b, log);
  syncSpellConditions(b, db);
  syncTimedEffects(db, b, persistVitals);
  if (syncConditionConsequences(db, b)) { syncSpellConditions(b, db); syncTimedEffects(db, b, persistVitals); }
  syncForms(db, b, persistVitals, log);
  if (!b.active) { b.legendaryWindow = null; for (const f of b.fighters) { endRage(f); own(f).divineForm = null; } syncBarbarianFeatures(db, b, persistVitals); releaseTimedEffects(db, b); releaseRepeatSpells(db, b); releaseSpecies(db, b); }
  syncTurnUndead(b);
  syncNatureSanctuary(b);
  syncPassives(db, b);
  advanceRetaliations(b);
  if (!b.pending && b.weaponAfterAttack && !b.events?.length) {
    const { actorId, plan } = b.weaponAfterAttack;
    const actor = b.fighters.find(f => f.id === actorId);
    if (actor?.hp > 0 && !isIncapacitated(actor) && !actor.wildShape && !actor.form) changeCombatGear(db, b, actor, plan, 'po ataku');
    delete b.weaponAfterAttack;
  }
  const previousCurrent = b.fighters[b.turn]?.id;
  syncCompanions(db, b);
  if (!b.legendaryWindow || !b.active) removeDeadMonsters(b);
  const newCurrent = b.fighters[b.turn];
  if (b.active && !b.scene && newCurrent.id !== previousCurrent) {
    clearMasterySource(b, newCurrent);
    dropReady(db, newCurrent);
    startFighterTurn(db, b, newCurrent, persistVitals, log);
  }
  syncDelayedSpellDamage(b);
  syncSpellZones(db, b);
  syncRepeatSpells(db, b);
  if (!b.active && !b.summary && !b.scene) b.summary = {
    endedAt: Date.now(), rounds: b.round,
    defeatedMonsterCount: b.defeatedMonsters?.length ?? 0,
    remainingMonsterCount: b.fighters.filter(f => !isParty(f)).length,
    knockedOutMonsterCount: b.fighters.filter(f => !isParty(f) && knockedOut(f)).length,
  };
  reconcileAttackMiss(b);
  syncKnockouts(db, b, log, persistVitals);
  // A spell, a form or wings have ended in the air and nothing else gives a Fly Speed:
  // the GM says what happens.
  for (const f of b.fighters) if (f.aloft && before.flying.has(f.id) && !(timedFlySpeed(f) > 0)) f.flightNeedsReview = true;
}
