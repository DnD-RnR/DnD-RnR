import { handleFirstAid } from '../knockout.mjs';
import { check as requireValue, RuleError } from '../../shared/errors.mjs';
import { resolveOnBehalf } from '../on-behalf.mjs';
import { handleCleric } from '../cleric.mjs';
import { handleBard } from '../bard.mjs';
import { handleEpicBoons } from '../epic-boons.mjs';
import { handleBarbarianFeatures } from '../barbarian-features.mjs';
import { handleSpecies } from '../species.mjs';
import { handleFalling } from '../falling.mjs';
import { interceptSanctuary } from '../protective-spells.mjs';
import { prepareHasteAction, finishHasteAction } from '../temporal-actions.mjs';
import { hasTimedModifier } from '../../shared/timed-effects.mjs';
import { handleSourceConditions } from '../source-conditions.mjs';
import { cannotHarm, conditionSourcesOf, isIncapacitated } from '../../shared/conditions.mjs';
import { hasSpellCondition } from '../spell-conditions.mjs';
import { handleWarlock } from '../warlock-features.mjs';
import { handlePsi } from '../psi-warrior.mjs';
import { handlePaladin, syncVows } from '../paladin.mjs';
import { handleDruid } from '../druid.mjs';
import { handleFiend } from '../warlock.mjs';
import { handleManeuver } from '../reactions/maneuvers.mjs';
import { handleCompanion } from '../reactions/companions.mjs';
import { handleMantle } from '../reactions/mobility.mjs';
import { handleReady } from '../reactions/ready.mjs';
import { handleReactionSettings } from '../reactions/window.mjs';
import { handleReport } from '../reactions/reports.mjs';
import { handleLasting } from '../reactions/lasting.mjs';
import { handleClassAbility } from '../class-abilities.mjs';
import { applyTimedEffect } from '../timed-effects.mjs';
import { handleFighter, prepareSurgeAction, finishSurgeAction } from '../fighter.mjs';
import { handleBarbarian } from '../barbarian.mjs';
import { inspirationKinds } from '../inspiration.mjs';
import { handleMonsterUsage } from '../monster-usage.mjs';
import { casterData, saveResources } from '../spell-resources.mjs';
import { handleCombatSpell } from '../spell-combat.mjs';
import { handleSpellZone } from '../spell-zones.mjs';
import { handleRepeatSpell } from '../repeat-spells.mjs';
import { log } from '../battle-log.mjs';
import { persistVitals, takesPart } from './fighters.mjs';
import { setAuraMembers } from '../passives.mjs';
import { confirmSpellInForm, possibleInForm, refusedInForm, sheetDecisions, spellInForm } from '../transformations.mjs';
import { endHide, hide, search } from '../stealth.mjs';
import { damage, spare } from './damage.mjs';
import { rollDamage, monsterMultiattackAction, monsterMultiattackStep, attack, graze } from './attack.mjs';
import { deathSave, monkBonusAttacks, pactWeapon, standUp, move, equipment, secondWind, adrenalineRush, breathWeapon, draconicFlight, request, simpleAction } from './basic.mjs';
import { inspirationChoice, monsterDamageOrigin, reducedValues, grantInspiration, tempHpChoice, resolve } from './ruling.mjs';
import { requireAllowed, requireSettled } from './waiting.mjs';

// Rolls, facts and rulings that need no action, so they are possible also for a
// creature that is incapacitated or has ended its turn.
const withoutActing = new Set([
  'species-inspiration', 'award-inspiration', ...inspirationKinds, 'zone-start', 'zone-free', 'zone-fire', 'zone-fire-members', 'flight-state',
  'fall-start', 'fall-stop', 'fall-land', 'base-size', 'condition-source', 'condition-sight', 'exhaustion', 'heat-save', 'repeat-contacts',
  'repeat-end', 'zone-update', 'zone-wall-enter', 'zone-wall-leave', 'zone-enter', 'zone-leave', 'zone-move', 'zone-place', 'zone-end', 'zone-end-turn',
  'delayed-spell', 'condition-save', 'spell-save', 'dispel-check', 'concentration',
  'saving-throw', 'condition', 'reduced-values', 'temp-hp-choice', 'resolve', 'spell-defense', 'death', 'bard-font', 'end-concentration',
  'dismiss-effect', 'relentless-rage', 'event-report', 'companion-give', 'companion-call', 'ready-trigger', 'reaction-settings', 'block-reactions', 'close-together', 'restore-reaction', 'pool-change', 'aura-members', 'hide-end',
]);

// Asked in this order. Each one recognises its own actions and returns true once
// it has performed one. All share the transaction of the battle.
// Outside a battle nobody has a turn: only events, facts and what they lead to.
const inScene = new Set([...withoutActing, 'damage', 'spell-effect', 'graze', 'monster-feature', 'companion-senses']);
const features = [
  ({ b, body, gm, canControl }) => handleMonsterUsage(b, body, gm, log, canControl),
  handleReactionSettings, handleReport, handleReady, handleManeuver, handleCompanion, handleMantle, handleLasting, turn => handleClassAbility(turn, { saveResources, applyTimedEffect }), handleFalling, handleSourceConditions, handleFirstAid, handleRepeatSpell, handleSpellZone, handleWarlock, handleFiend, handlePsi, handleSpecies, handleFighter,
  handlePaladin, handleDruid, handleCleric, handleBard, handleEpicBoons, handleBarbarianFeatures, handleBarbarian, handleCombatSpell,
];
const rulings = { 'aura-members': setAuraMembers, 'hide-end': endHide, 'monster-damage-origin': monsterDamageOrigin, 'reduced-values': reducedValues, 'award-inspiration': grantInspiration, 'temp-hp-choice': tempHpChoice,
  ...Object.fromEntries(inspirationKinds.map(kind => [kind, inspirationChoice])) };
// What a creature does on its turn, once nothing else is waiting for a decision.
const ownTurn = {
  attack, graze, move, hide, search, equipment, request, 'stand-up': standUp, 'second-wind': secondWind, 'adrenaline-rush': adrenalineRush, 'breath-weapon': breathWeapon,
  'draconic-flight': draconicFlight, 'monk-bonus-attacks': monkBonusAttacks, 'pact-weapon': pactWeapon,
  'monster-multiattack': monsterMultiattackAction, 'monster-multiattack-step': monsterMultiattackStep,
};
const handlerIn = (table, kind) => Object.hasOwn(table, kind) ? table[kind] : undefined;

function takeTurn(turn) {
  const { db, b, body, current, canControl, activeMember } = turn, { kind } = body;
  const actor = kind === 'damage' ? b.fighters.find(f => f.id === b.pending?.actorId) : (kind === 'request' && body.slot === 'reaction') ? b.fighters.find(f => f.id === body.actorId) : current;
  requireSettled(b, ['concentration']);
  requireValue(actor && activeMember(db, b.sessionId, actor) && canControl(actor), 'Nie możesz sterować tym uczestnikiem.');
  const own = { ...turn, actor };
  if (kind === 'death') return deathSave(own);
  const dealing = kind === 'damage' && b.pending.landed;
  requireValue((actor.hp > 0 || dealing) && (actor.deathFailures < 3 || dealing) && (dealing || !isIncapacitated(actor) || ['move', 'stand-up'].includes(kind)), 'Ten uczestnik nie może teraz działać.');
  if (kind === 'damage') return rollDamage(own);
  requireValue(!b.pending, 'Najpierw rozstrzygnij rozpoczęte działanie.');
  (handlerIn(ownTurn, kind) ?? simpleAction)(own);
}

// Performs one action. Returns what the steps after it need to know: the request
// as it was carried out, and the creature that caused damage.
export function performAction({ db, user, gm, b, body, before, owns, reactionsEnabled }) {
  const current = b.fighters[b.turn];
  // Widened below only when the GM finishes a roll for an absent player.
  let canControl = owns, activeMember = takesPart;
  requireValue(reactionsEnabled || body.slot !== 'reaction', 'Reakcje są wyłączone.');
  // Only a window of reactions may allow an attack outside the ordinary rules.
  if (body.reactionAttack !== undefined || body.byReaction !== undefined) body = { ...body, reactionAttack: undefined, byReaction: undefined };
  if (body.onBehalf === true) {
    const behalf = resolveOnBehalf(b, body, gm, f => takesPart(db, b.sessionId, f));
    canControl = f => f.id === behalf.id || owns(f);
    activeMember = (db, sessionId, f) => f.id === behalf.id || takesPart(db, sessionId, f);
    log(b, behalf.note);
  }
  requireValue(!b.scene || inScene.has(body.kind), 'W scenie poza walką nie ma tur. MG zgłasza zdarzenia, a czarów i zdolności używaj z karty postaci.');
  requireAllowed(b, ['legendary'], body);
  const ward = interceptSanctuary({ db, b, body, canControl, activeMember, log });
  if (ward.waiting) return { body, activeMember, damageSourceId: before.damageSourceId };
  body = ward.body;
  const kind = body.kind;
  requireAllowed(b, ['zoneStart', 'zonePosition'], body);
  const acting = b.fighters.find(f => f.id === (body.actorId ?? (['spell-effect', 'spell-attack'].includes(kind) ? b.pending?.actorId : null) ?? current.id));
  const automatic = kind === 'damage' && b.pending?.landed || kind === 'spell-effect' && (b.pending?.delayedDamageId || b.pending?.zoneEvent || b.pending?.reactive);
  if (!automatic && !withoutActing.has(kind)) requireValue(!acting || (!isIncapacitated(acting) || ['move', 'stand-up'].includes(kind)) && (acting.id !== current.id || acting.spellTurnEnded !== b.round), 'Paraliż lub zakończenie tury uniemożliwia działanie.');
  if (kind === 'attack') requireValue(!cannotHarm(acting, b.fighters.find(f => f.id === body.targetId)), 'Charmed: nie możesz atakować sprawcy.');
  if (kind === 'move' && conditionSourcesOf(acting, 'frightened').length) requireValue(body.confirmedFearSafe === true, 'Frightened: MG musi potwierdzić, że dobrowolny ruch nie zbliża do żadnego źródła strachu.');
  // In the shape of a beast nothing of the sheet works. Every handler asks who controls
  // the creature that really acts, so the same question stops it there: the sender
  // cannot get around it by naming somebody else.
  const inShape = f => requireValue(!f?.form || !f.characterId || (withoutActing.has(kind) ? !sheetDecisions.has(kind) : possibleInForm(body)), refusedInForm(f?.form?.name));
  const controlled = canControl;
  inShape(acting);
  canControl = f => { inShape(f); return controlled(f); };
  const spellGoesOn = spellInForm(b, current, body);
  syncVows(b);
  if (!['tactical-mind', 'species-inspiration', 'award-inspiration', ...inspirationKinds].includes(kind)) b.fighters.forEach(f => { f.lastAbilityCheck = null; });
  if (acting && body.slot === 'reaction' && hasSpellCondition(acting, 'no-reactions')) throw new RuleError('Arms of Hadar: reakcje są zablokowane.');
  if (acting && body.kind === 'request' && body.slot === 'reaction' && hasSpellCondition(acting, 'shocking-grasp') && body.opportunityAttack) throw new RuleError('Shocking Grasp: brak ataków okazyjnych.');
  if (acting && hasTimedModifier(acting, 'slow') && ['action-surge'].includes(kind)) throw new RuleError('Slow blokuje dodatkowe akcje.');
  const hasteState = prepareHasteAction(b, body, canControl);
  const surgeState = prepareSurgeAction(b, body, canControl);
  const turn = { db, user, gm, b, body, before, current, acting, canControl, activeMember, damage, persistVitals, casterData, spare, log };
  let { damageSourceId } = before;
  const ruling = handlerIn(rulings, kind);
  if (ruling) ruling(turn);
  else if (features.some(handle => handle(turn))) {
    // Performed by the module of a class, a species, a spell or a condition.
  } else if (kind === 'resolve') damageSourceId = resolve(turn) ?? damageSourceId;
  else takeTurn(turn);
  // Asked last, so nobody is asked about something that the rules refuse anyway.
  if (spellGoesOn) confirmSpellInForm(current, spellGoesOn);
  finishSurgeAction(current, surgeState);
  finishHasteAction(current, hasteState);
  return { body, activeMember, damageSourceId };
}
