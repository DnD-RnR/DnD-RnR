import { knockedOut } from '../../shared/knockout.mjs';
import { syncKnockouts } from '../knockout.mjs';
import { check as requireValue } from '../../shared/errors.mjs';
import { syncTurnUndead } from '../cleric.mjs';
import { endEpicInvisible } from '../epic-boons.mjs';
import { syncBarbarianFeatures } from '../barbarian-features.mjs';
import { syncSpecies, releaseSpecies } from '../species.mjs';
import { syncFallingChecks } from '../falling.mjs';
import { advanceRetaliations } from '../protective-spells.mjs';
import { temporalSnapshot, validateSlowActions } from '../temporal-actions.mjs';
import { syncSourceConditions } from '../source-conditions.mjs';
import { isIncapacitated } from '../../shared/conditions.mjs';
import { syncConditionConsequences } from '../conditions.mjs';
import { timedAc } from '../../shared/timed-effects.mjs';
import { releaseTimedEffects, syncTimedEffects } from '../timed-effects.mjs';
import { syncSpellConditions } from '../spell-conditions.mjs';
import { syncHex } from '../warlock-features.mjs';
import { syncDivineSense, syncVows } from '../paladin.mjs';
import { syncWildShapes, syncNatureSanctuary } from '../druid.mjs';
import { recordFiendDefeats } from '../warlock.mjs';
import { startFighterTurn, clearMasterySource } from '../fighter.mjs';
import { syncRage, extendRage, rageEnemy } from '../barbarian.mjs';
import { inspirationKinds } from '../inspiration.mjs';
import { syncDelayedSpellDamage } from '../delayed-spells.mjs';
import { syncSpellZones } from '../spell-zones.mjs';
import { syncRepeatSpells } from '../repeat-spells.mjs';
import { log, reconcileAttackMiss } from '../battle-log.mjs';
import { changeCombatGear, persistVitals } from './fighters.mjs';
import { finishSparing } from './damage.mjs';
import { removeDeadMonsters } from './turns.mjs';

// Work done around every action, in a fixed order. The order matters: an effect
// ends before the ones that depend on it are checked. Keep it when adding a step.

// What the later steps compare with, and what an action leaves behind for the next one.
export function beginAction(db, b, action, body) {
  if (b) syncSpecies(db, b);
  if (b && !['epic-fate', 'epic-prowess', 'bard-use', 'bard-peerless', 'bard-cutting', 'bard-countercharm', 'graze', 'species-inspiration', 'award-inspiration', ...inspirationKinds].includes(body.kind)) b.lastRoll = null;
  if (b?.cleave && !(action === 'act' && (body.kind === 'attack' && body.cleave === true
    || ['concentration', 'spell-defense', 'spell-save', 'spell-effect'].includes(body.kind)))) b.cleave = null;
  if (b && body.kind !== 'species-storm') b.fighters.forEach(f => { f.speciesDamageEvent = null; });
  if (b && (action === 'next' || action === 'act' && !(body.kind === 'attack' && body.slot === 'reaction') && !['concentration', 'relentless-rage', 'barb-fanatical', 'barb-fanatical-check'].includes(body.kind))) b.fighters.forEach(f => { f.barbarianDamageEvent = null; });
  const pending = b?.pending, fighters = b?.fighters ?? [];
  const damageSourceId = ['damage', 'spell-effect', 'resolve'].includes(body.kind) ? pending?.sourceId ?? pending?.actorId ?? null
    : body.kind === 'graze' ? b?.lastRoll?.actorId ?? null : null;
  return { damageSourceId, pending, pendingStage: pending?.stage, temporal: b ? temporalSnapshot(b) : new Map(),
    damage: new Map(fighters.map(f => [f.id, f.damageTaken ?? 0])), hp: new Map(fighters.map(f => [f.id, f.hp])),
    slots: new Map(fighters.map(f => [f.id, [f.action, f.bonus, f.reaction]])) };
}

// Before an action: whatever ran out since the last one ends now.
export function synchronize({ db, b, action, body }) {
  syncTurnUndead(b);
  syncNatureSanctuary(b);
  syncSourceConditions(db, b);
  syncRage(db, b); syncBarbarianFeatures(db, b, persistVitals);
  syncSpellConditions(b, db);
  syncTimedEffects(db, b, persistVitals);
  if (syncConditionConsequences(db, b)) { syncSpellConditions(b, db); syncTimedEffects(db, b, persistVitals); }
  syncWildShapes(db, b);
  syncDivineSense(db, b);
  requireValue(!b.fighters.some(f => f.relentlessRagePending) || action === 'act' && body.kind === 'relentless-rage', 'Najpierw rozstrzygnij Relentless Rage.');
  syncDelayedSpellDamage(b);
  syncSpellZones(db, b);
  syncRepeatSpells(db, b);
}

// An action interrupted by another one comes back once that one is settled.
function resumeSuspended(b) {
  if (!b.active || b.pending || !b.suspendedAction) return;
  const p = b.suspendedAction;
  const targetId = p.kind === 'damage' ? p.targetId : p.kind === 'spell' ? p.targets[0]?.id : null;
  const target = b.fighters.find(f => f.id === targetId);
  if (target?.shieldAC && !p.peerless && !p.critical && p.attackTotal != null && p.attackTotal < timedAc(target)) {
    log(b, `${target.name}: Shield blokuje trafienie.`);
    if (p.kind === 'spell' && p.spec.missHalf) {
      p.missed = true; p.targets[0].saved = true; p.stage = 'effect'; p.critical = false; p.hexDice = 0;
      b.pending = p;
    }
  }
  else b.pending = p;
  b.suspendedAction = null;
}

// After an action: the consequences for everybody in the battle.
export function settle({ db, b, action, body, before, damageSourceId, activeMember }) {
  resumeSuspended(b);
  if (action === 'act') validateSlowActions(b, before.temporal, body);
  const save = b.pending;
  if (save?.kind === 'spell' && save.stage === 'save' && (save !== before.pending || before.pendingStage !== 'save')) {
    const source = b.fighters.find(f => f.id === (save.sourceId ?? save.actorId));
    if (source?.rage && save.targets.some(t => rageEnemy(source, b.fighters.find(f => f.id === t.id)))) extendRage(b, source);
  }
  finishSparing(b);
  syncFallingChecks(b);
  syncSourceConditions(db, b);
  syncRage(db, b);
  syncWildShapes(db, b);
  syncDivineSense(db, b);
  syncVows(b);
  syncSpecies(db, b);
  syncBarbarianFeatures(db, b, persistVitals);
  for (const f of b.fighters) { const slots = before.slots.get(f.id); if (slots && f.epicNightInvisible && body.kind !== 'epic-shadows' && ([f.action, f.bonus, f.reaction].some((value, i) => value && value !== slots[i]) && f.action !== 'Atak' || f.action === 'Atak' && !f.attacksLeft && !b.pending)) endEpicInvisible(db, f); }
  if (damageSourceId) for (const target of b.fighters) if ((target.damageTaken ?? 0) > (before.damage.get(target.id) ?? 0)) { target.speciesDamageEvent = { sourceId: damageSourceId, amount: target.lastDamage.amount }; target.barbarianDamageEvent = { sourceId: damageSourceId, amount: target.lastDamage.amount }; }
  if (action === 'act') recordFiendDefeats({ db, b, before: before.hp, sourceId: damageSourceId, activeMember, persistVitals, log });
  syncHex(db, b);
  syncSpellConditions(b, db);
  syncTimedEffects(db, b, persistVitals);
  if (syncConditionConsequences(db, b)) { syncSpellConditions(b, db); syncTimedEffects(db, b, persistVitals); }
  if (!b.active) { b.legendaryWindow = null; for (const f of b.fighters) { f.rage = null; f.divineForm = null; } syncBarbarianFeatures(db, b, persistVitals); releaseTimedEffects(db, b); releaseSpecies(db, b); }
  syncTurnUndead(b);
  syncNatureSanctuary(b);
  advanceRetaliations(b);
  if (!b.pending && !b.suspendedAction && b.weaponAfterAttack) {
    const { actorId, plan } = b.weaponAfterAttack;
    const actor = b.fighters.find(f => f.id === actorId);
    if (actor?.hp > 0 && !isIncapacitated(actor) && !actor.wildShape) changeCombatGear(db, b, actor, plan, 'po ataku');
    delete b.weaponAfterAttack;
  }
  const previousCurrent = b.fighters[b.turn]?.id;
  if (!b.legendaryWindow || !b.active) removeDeadMonsters(b);
  const newCurrent = b.fighters[b.turn];
  if (b.active && newCurrent.id !== previousCurrent) {
    clearMasterySource(b, newCurrent);
    startFighterTurn(db, b, newCurrent, persistVitals, log);
  }
  syncDelayedSpellDamage(b);
  syncSpellZones(db, b);
  syncRepeatSpells(db, b);
  if (!b.active && !b.summary) b.summary = {
    endedAt: Date.now(), rounds: b.round,
    defeatedMonsterCount: b.defeatedMonsters?.length ?? 0,
    remainingMonsterCount: b.fighters.filter(f => !f.characterId).length,
    knockedOutMonsterCount: b.fighters.filter(f => !f.characterId && knockedOut(f)).length,
  };
  if (!b.pending) b.fighters.forEach(f => { f.psiReduction = 0; });
  reconcileAttackMiss(b);
  syncKnockouts(db, b, log, persistVitals);
}
