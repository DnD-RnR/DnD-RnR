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
import { handleFighter, prepareSurgeAction, finishSurgeAction } from '../fighter.mjs';
import { handleBarbarian } from '../barbarian.mjs';
import { inspirationKinds } from '../inspiration.mjs';
import { handleMonsterUsage } from '../monster-usage.mjs';
import { casterData } from '../spell-resources.mjs';
import { handleCombatSpell } from '../spell-combat.mjs';
import { dueStartZoneEvents, handleSpellZone, zoneMovementDue } from '../spell-zones.mjs';
import { handleRepeatSpell } from '../repeat-spells.mjs';
import { log } from '../battle-log.mjs';
import { persistVitals, takesPart } from './fighters.mjs';
import { damage, spare } from './damage.mjs';
import { rollDamage, monsterMultiattackAction, monsterMultiattackStep, attack, graze } from './attack.mjs';
import { deathSave, protection, monkBonusAttacks, pactWeapon, standUp, move, equipment, secondWind, adrenalineRush, breathWeapon, draconicFlight, request, simpleAction } from './basic.mjs';
import { inspirationChoice, monsterDamageOrigin, reducedValues, grantInspiration, tempHpChoice, resolve } from './ruling.mjs';

// Switched off until reactions are complete, see issue #29.
const reactionActions = new Set([
  'protection', 'protective-field', 'barb-branches', 'barb-revivification', 'species-stone', 'species-storm',
  'fall-water', 'bard-cutting', 'bard-countercharm', 'casting-pass', 'monster-counterspell-config',
]);

// Asked in this order. Each one recognises its own actions and returns true once
// it has performed one. All share the transaction of the battle.
const features = [
  ({ b, body, gm }) => handleMonsterUsage(b, body, gm, log),
  handleFalling, handleSourceConditions, handleFirstAid, handleRepeatSpell, handleSpellZone, handleWarlock, handleFiend, handlePsi, handleSpecies, handleFighter,
  handlePaladin, handleDruid, handleCleric, handleBard, handleEpicBoons, handleBarbarianFeatures, handleBarbarian, handleCombatSpell,
];
const rulings = { 'monster-damage-origin': monsterDamageOrigin, 'reduced-values': reducedValues, 'award-inspiration': grantInspiration, 'temp-hp-choice': tempHpChoice,
  ...Object.fromEntries(inspirationKinds.map(kind => [kind, inspirationChoice])) };
// What a creature does on its turn, once nothing else is waiting for a decision.
const ownTurn = {
  attack, graze, move, equipment, request, 'stand-up': standUp, 'second-wind': secondWind, 'adrenaline-rush': adrenalineRush, 'breath-weapon': breathWeapon,
  'draconic-flight': draconicFlight, 'monk-bonus-attacks': monkBonusAttacks, 'pact-weapon': pactWeapon,
  'monster-multiattack': monsterMultiattackAction, 'monster-multiattack-step': monsterMultiattackStep,
};
const handlerIn = (table, kind) => Object.hasOwn(table, kind) ? table[kind] : undefined;

function takeTurn(turn) {
  const { db, b, body, current, canControl, activeMember } = turn, { kind } = body;
  const actor = kind === 'damage' ? b.fighters.find(f => f.id === b.pending?.actorId) : (kind === 'request' && body.slot === 'reaction' || kind === 'protection' || kind === 'attack' && body.slot === 'reaction') ? b.fighters.find(f => f.id === body.actorId) : current;
  requireValue(!b.fighters.some(f => f.concentrationDC), 'Najpierw rozstrzygnij rzuty koncentracji.');
  requireValue(actor && activeMember(db, b.sessionId, actor) && canControl(actor), 'Nie możesz sterować tym uczestnikiem.');
  const own = { ...turn, actor };
  if (kind === 'death') return deathSave(own);
  requireValue(actor.hp > 0 && actor.deathFailures < 3 && (!isIncapacitated(actor) || ['move', 'stand-up'].includes(kind)), 'Ten uczestnik nie może teraz działać.');
  if (kind === 'protection') return protection(own);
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
  requireValue(reactionsEnabled || body.slot !== 'reaction' && !reactionActions.has(body.kind), 'Reakcje są tymczasowo wyłączone.');
  if (body.onBehalf === true) {
    const behalf = resolveOnBehalf(b, body, gm, f => takesPart(db, b.sessionId, f));
    canControl = f => f.id === behalf.id || owns(f);
    activeMember = (db, sessionId, f) => f.id === behalf.id || takesPart(db, sessionId, f);
    log(b, behalf.note);
  }
  requireValue(!b.legendaryWindow || ['monster-feature', 'resolve', 'concentration', 'relentless-rage', 'condition', 'condition-source'].includes(body.kind), 'Najpierw rozstrzygnij akcje legendarne.');
  const ward = interceptSanctuary({ db, b, body, canControl, activeMember, log });
  if (ward.waiting) return { body, activeMember, damageSourceId: before.damageSourceId };
  body = ward.body;
  const kind = body.kind;
  if (b.pending?.kind === 'casting') requireValue(['casting-pass', 'casting-continue', 'counterspell-save'].includes(kind) || ['cast', 'monster-cast'].includes(kind) && body.spellId === 'counterspell', 'Najpierw rozstrzygnij rzucany czar.');
  requireValue(!dueStartZoneEvents(b, current).length || ['zone-start', 'zone-place', 'zone-leave', 'zone-end', 'zone-free', 'zone-fire-members', 'spell-save', 'spell-defense', 'spell-effect', 'condition', 'condition-source', 'condition-sight', 'exhaustion', 'flight-state', 'base-size', 'concentration', 'end-concentration', 'death', 'relentless-rage', 'resolve'].includes(kind), 'Najpierw rozlicz wyzwalacze początku tury w Web.');
  requireValue(!zoneMovementDue(b) || ['flight-state', 'base-size', 'condition-source', 'condition-sight', 'exhaustion', 'zone-move', 'zone-place', 'zone-end', 'end-concentration', 'concentration', 'spell-defense', 'spell-save', 'spell-effect', 'relentless-rage', 'condition', 'resolve'].includes(kind), 'MG musi odtworzyć położenie stref lub potwierdzić przesunięcie chmury na początku tury.');
  const acting = b.fighters.find(f => f.id === (body.actorId ?? (['spell-effect', 'spell-attack'].includes(kind) ? b.pending?.actorId : null) ?? current.id));
  if (!(kind === 'spell-effect' && (b.pending?.delayedDamageId || b.pending?.zoneEvent || b.pending?.reactive)) && !['species-inspiration', 'award-inspiration', ...inspirationKinds, 'zone-start', 'zone-free', 'zone-fire', 'zone-fire-members', 'flight-state', 'fall-start', 'fall-stop', 'fall-land', 'fall-water', 'base-size', 'condition-source', 'condition-sight', 'exhaustion', 'heat-save', 'repeat-contacts', 'repeat-end', 'zone-update', 'zone-wall-enter', 'zone-wall-leave', 'zone-enter', 'zone-leave', 'zone-move', 'zone-place', 'zone-end', 'zone-end-turn', 'delayed-spell', 'condition-save', 'spell-save', 'casting-pass', 'casting-continue', 'counterspell-save', 'dispel-check', 'concentration', 'saving-throw', 'condition', 'reduced-values', 'temp-hp-choice', 'resolve', 'spell-defense', 'death', 'bard-use', 'bard-font', 'end-concentration', 'dismiss-effect', 'relentless-rage'].includes(kind)) requireValue(!acting || (!isIncapacitated(acting) || ['move', 'stand-up'].includes(kind)) && (acting.id !== current.id || acting.spellTurnEnded !== b.round), 'Paraliż lub zakończenie tury uniemożliwia działanie.');
  if (kind === 'attack') requireValue(!cannotHarm(acting, b.fighters.find(f => f.id === body.targetId)), 'Charmed: nie możesz atakować sprawcy.');
  if (kind === 'move' && conditionSourcesOf(acting, 'frightened').length) requireValue(body.confirmedFearSafe === true, 'Frightened: MG musi potwierdzić, że dobrowolny ruch nie zbliża do żadnego źródła strachu.');
  syncVows(b);
  if (!['tactical-mind', 'bard-use', 'bard-cutting', 'bard-peerless', 'species-inspiration', 'award-inspiration', ...inspirationKinds].includes(kind)) b.fighters.forEach(f => { f.lastAbilityCheck = null; });
  if (acting && (body.slot === 'reaction' || ['protection', 'protective-field'].includes(kind)) && hasSpellCondition(acting, 'no-reactions')) throw new RuleError('Arms of Hadar: reakcje są zablokowane.');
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
  finishSurgeAction(current, surgeState);
  finishHasteAction(current, hasteState);
  return { body, activeMember, damageSourceId };
}
