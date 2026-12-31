import { beforeD20, otherDie, reviewSaves } from '../reactions/d20.mjs';
import { gainTempHp } from '../../shared/temp-hp.mjs';
import { check as requireValue } from '../../shared/errors.mjs';
import { speciesD20 } from '../../shared/species.mjs';
import { hasTimedModifier } from '../../shared/timed-effects.mjs';
import { exhaustionPenalty, conditionSpeedZero, hasCondition } from '../../shared/conditions.mjs';
import { endCondition } from '../conditions.mjs';
import { spellSpeed, spellFlySpeed, spellClimbSpeed, healingBlocked } from '../spell-conditions.mjs';
import { luckBonus } from '../warlock-features.mjs';
import { fighterIndomitable, fighterShift } from '../fighter.mjs';
import { planEquipmentChange } from '../inventory-equipment.mjs';
import { moveCost, turnLimit } from './movement.mjs';
import { arrive, disengages, passReach } from '../reactions/movement.mjs';
import { confirmed, movedAway, other } from '../reactions/facts.mjs';
import { agree, context } from '../reactions/flow.mjs';
import { canReact } from '../reactions/world.mjs';
import { resourceState, saveResources, proficiencyBonus } from '../spell-resources.mjs';
import { log } from '../battle-log.mjs';
import { int, refreshCombatGear, changeCombatGear, persistVitals } from './fighters.mjs';

// Actions of a creature on its turn that are not attacks or spells.
export function deathSave({ db, b, body, actor }) {
  requireValue(!b.pending && actor.characterId && actor.hp === 0 && actor.deathFailures < 3 && actor.deathSuccesses < 3 && !actor.action, 'Rzut przeciw śmierci jest teraz niedostępny.');
  requireValue(int(body.roll, 1, 20), 'Podaj wynik k20 (1–20).');
  const survivor = actor.fighter?.survivor;
  requireValue(!survivor || int(body.roll2, 1, 20), 'Defy Death wymaga dwóch kości k20.');
  const first = speciesD20(actor, body.roll, body.halflingRoll);
  const second = survivor ? speciesD20(actor, body.roll2, body.halflingRoll2) : body.roll2;
  const prepared = beforeD20({ kind: 'save', f: actor, ability: null, death: true, title: `${actor.name}: rzut przeciw śmierci — przed rzutem` }, Boolean(survivor), false);
  const { roll2 } = otherDie(actor, { roll2: second }, prepared);
  body = { ...body, roll: prepared.advantage === prepared.disadvantage ? first : prepared.advantage ? Math.max(first, roll2) : Math.min(first, roll2) };
  const modifier = luckBonus(db, actor.characterId, body.luckRoll) - exhaustionPenalty(actor) + prepared.bonus;
  const revivalRoll = survivor ? 18 : 20;
  const captured = {};
  const original = body.roll >= revivalRoll ? Math.max(10, body.roll + modifier) : body.roll === 1 ? Math.min(9, body.roll + modifier) : body.roll + modifier;
  let total = fighterIndomitable(db, actor, body, original, 10, modifier, Boolean(survivor), false, message => log(b, message), captured);
  body = { ...body, roll: captured.roll ?? body.roll };
  const certain = body.roll >= revivalRoll || body.roll === 1;
  const [result] = reviewSaves([{ f: actor, ability: null, dc: 10, total, success: total >= 10, natural: body.roll, modifier: total - body.roll, settled: certain, conditions: [] }], { title: `${actor.name}: rzut przeciw śmierci` });
  if (!certain) { total = result.total; body = { ...body, roll: result.natural }; }
  if (body.roll >= revivalRoll) { actor.hp = 1; actor.deathSuccesses = 0; actor.deathFailures = 0; }
  else if (body.roll !== 1 && total >= 10) actor.deathSuccesses = Math.min(3, actor.deathSuccesses + 1);
  else actor.deathFailures = Math.min(3, actor.deathFailures + (body.roll === 1 ? 2 : 1));
  actor.action = actor.hp > 0 ? '' : 'Rzut przeciw śmierci'; persistVitals(db, actor); log(b, `${actor.name}: rzut przeciw śmierci ${body.roll}.`);
}

export function monkBonusAttacks({ db, b, body, actor }) {
  const flurry = body.mode === 'flurry';
  requireValue(body.slot === 'bonus' && !actor.bonus && !actor.wildShape && actor.attacks.some(a => a.id === 'unarmed')
    && (flurry ? actor.monkFocus > 0 : body.mode === 'martial-arts' && actor.monkMartialArts), 'Ta akcja dodatkowa mnicha jest niedostępna.');
  actor.bonus = flurry ? 'Grad ciosów' : 'Sztuki walki';
  actor.monkBonusAttacksLeft = flurry ? actor.monkFlurryAttacks : 1;
  if (flurry) {
    const state = resourceState(db, actor.characterId);
    state.monkFocusSpent = (state.monkFocusSpent ?? 0) + 1;
    actor.monkFocus--;
    saveResources(db, actor.characterId, state);
  }
  log(b, `${actor.name}: ${actor.bonus}.`);
}

export function pactWeapon({ db, b, body, actor }) {
  const weapon = actor.attacks.find(a => a.id === body.attackId && a.pactEligible);
  requireValue(body.slot === 'bonus' && actor.canBondPact && !actor.wildShape && !actor.bonus && weapon && !weapon.pact
    && body.confirmedPact === true, 'Pact of the Blade wymaga wolnej akcji dodatkowej i potwierdzonej broni.');
  const state = resourceState(db, actor.characterId);
  state.pactWeaponId = weapon.id;
  saveResources(db, actor.characterId, state);
  refreshCombatGear(db, actor);
  actor.bonus = 'Pact of the Blade';
  log(b, `${actor.name}: Pact of the Blade — ${weapon.name}.`);
}

export function standUp({ db, b, actor }) {
  const cost = Math.floor(spellSpeed(actor) / 2);
  requireValue(hasCondition(actor, 'prone') && !conditionSpeedZero(actor) && spellSpeed(actor) > 0 && actor.moved + cost <= spellSpeed(actor) + actor.extraMove, 'Nie możesz teraz wstać.');
  actor.moved += cost; endCondition(db, actor, 'prone');
  log(b, `${actor.name}: wstaje, koszt ${cost} stóp ruchu.`);
}

// "leaves" and "enters" name the creatures whose reach matters. Their reactions
// come first, and a move that they stop costs nothing.
export function move({ b, body, actor, gm }) {
  const measure = () => {
    const { mode, cost } = moveCost(b, actor, body);
    requireValue(actor.moved + cost <= turnLimit(actor, mode), 'Przekroczono dostępny ruch.');
    return { mode, cost };
  };
  measure();
  if (!passReach(actor, body, { known: gm })) return;
  const { mode, cost } = measure();
  actor.aloft = mode === 'fly';
  actor.moved += cost;
  movedAway(b, actor);
  log(b, `${actor.name}: ruch ${body.feet} stóp.`);
  arrive(actor, body, { known: gm });
}

export function equipment({ db, b, body, actor }) {
  requireValue(actor.characterId && !actor.wildShape, 'Zmiana noszonego ekwipunku wymaga zwykłej postaci w jej turze.');
  const plan = planEquipmentChange(db, actor.characterId, { ...body, slot: body.equipmentSlot ?? body.slot }, { combat: true });
  if (body.mode === 'utilize') {
    requireValue(!actor.action, 'Zmiana wymaga dostępnej akcji Użycie (Utilize).');
    actor.action = 'Użycie (Utilize)';
  } else if (body.mode === 'fast-hands') {
    requireValue(actor.fastHands && !actor.bonus, 'Fast Hands wymaga dostępnej akcji dodatkowej Złodzieja.');
    actor.bonus = 'Fast Hands: Użycie';
  } else {
    requireValue(body.mode === 'interact' && !actor.objectInteractionUsed && plan.item.armorCategory !== 'shield',
      'Masz jedną darmową interakcję na turę. Tarcza zawsze wymaga akcji Użycie (Utilize).');
    actor.objectInteractionUsed = true;
  }
  const reason = body.mode === 'interact' ? 'darmowa interakcja' : body.mode === 'fast-hands' ? 'Fast Hands' : 'Użycie';
  changeCombatGear(db, b, actor, plan, reason);
}

export function secondWind({ db, b, body, actor }) {
  requireValue(actor.characterId && actor.secondWindMax > 0, 'Drugi oddech jest dostępny tylko dla wojownika.');
  requireValue(body.slot === 'bonus', 'Drugi oddech wymaga akcji bonusowej.');
  requireValue(!actor.bonus, 'Akcja bonusowa została już wykorzystana.');
  requireValue((actor.hp < actor.maxHp || actor.fighter?.tacticalShift && body.shiftFeet != null), 'Drugi oddech nie jest teraz potrzebny.');
  requireValue(actor.secondWindUses > 0, 'Brak dostępnych użyć Drugiego oddechu.');
  requireValue(int(body.roll, 1, 10), 'Podaj wynik k10 (1–10).');
  if (body.shiftFeet != null) {
    requireValue(actor.fighter?.tacticalShift && body.confirmedMovement === true, 'Tactical Shift wymaga 5. poziomu wojownika i potwierdzonego ruchu.');
    fighterShift(b, actor, body.shiftFeet, log, 'Tactical Shift');
  }
  const healed = healingBlocked(actor) ? 0 : Math.min(actor.maxHp - actor.hp, body.roll + actor.level);
  actor.hp += healed;
  actor.bonus = 'Drugi oddech';
  actor.secondWindUses--;
  const state = resourceState(db, actor.characterId);
  state.secondWindUses = actor.secondWindUses;
  saveResources(db, actor.characterId, state);
  persistVitals(db, actor);
  log(b, `${actor.name}: Drugi oddech przywraca ${healed} PW.`);
}

export function adrenalineRush({ db, b, body, actor }) {
  requireValue(actor.characterId && actor.adrenalineRushMax > 0, 'Adrenaline Rush jest dostępne tylko dla Orka.');
  requireValue(body.slot === 'bonus' && !actor.bonus, 'Adrenaline Rush wymaga dostępnej akcji bonusowej.');
  requireValue(actor.adrenalineRushUses > 0, 'Brak dostępnych użyć Adrenaline Rush.');
  actor.bonus = 'Adrenaline Rush';
  actor.extraMove += spellSpeed(actor); actor.extraFlyMove = (actor.extraFlyMove ?? 0) + spellFlySpeed(actor); actor.extraClimbMove = (actor.extraClimbMove ?? 0) + spellClimbSpeed(actor);
  gainTempHp(actor, proficiencyBonus(actor.level));
  actor.adrenalineRushUses--;
  const state = resourceState(db, actor.characterId);
  state.adrenalineRushUses = actor.adrenalineRushUses;
  saveResources(db, actor.characterId, state);
  persistVitals(db, actor);
  log(b, `${actor.name}: Adrenaline Rush — Zryw; tymczasowe PW: ${actor.tempHp} (nie sumują się).`);
}

export function breathWeapon({ db, b, body, actor }) {
  requireValue(actor.characterId && actor.breathWeaponMax > 0, 'Broń Oddechowa jest dostępna tylko dla Smokowca z wybranym przodkiem.');
  requireValue(body.slot === 'action' && (!actor.action || actor.action === 'Atak' && actor.attacksLeft > 0), 'Broń Oddechowa zastępuje jeden atak akcji Atak.');
  requireValue(!actor.pactAttackOnly, 'Dodatkowe ataki czarnoksiężnika wymagają broni paktu.');
  requireValue(actor.breathWeaponUses > 0, 'Brak dostępnych użyć Broni Oddechowej.');
  if (!actor.action) { actor.epicBlinkReady = true; actor.attacksLeft = hasTimedModifier(actor, 'slow') ? 1 : actor.maxAttacks; }
  actor.action = 'Atak'; actor.attacksLeft--;
  actor.breathWeaponUses--;
  const state = resourceState(db, actor.characterId);
  state.breathWeaponUses = actor.breathWeaponUses;
  saveResources(db, actor.characterId, state);
  b.pending = { kind: 'request', actorId: actor.id, slot: 'action', description: `Broń Oddechowa: stożek 15 stóp lub linia 5 × 30 stóp; rzut obronny na ZR, ST ${actor.breathWeaponDC}; obrażenia ${actor.breathWeaponDamage}k10 (${actor.breathWeaponType}). GM wybiera cele i rozstrzyga obszar.`, breathWeapon: true };
  log(b, `${actor.name}: Broń Oddechowa (${actor.breathWeaponType}), pozostałe użycia: ${actor.breathWeaponUses}.`);
}

export function draconicFlight({ db, b, body, actor }) {
  requireValue(actor.characterId && actor.draconicFlightAvailable, 'Lot Smoka jest niedostępny.');
  requireValue(body.slot === 'bonus' && !actor.bonus, 'Lot Smoka wymaga dostępnej akcji bonusowej.');
  actor.bonus = 'Lot Smoka';
  actor.speciesEffects ??= {};
  actor.speciesEffects.flight = { expiresAt: Date.now() + 600000, battleId: b.startedAt, endRound: b.round + 100 };
  actor.flying = true;
  actor.draconicFlightAvailable = false;
  const state = resourceState(db, actor.characterId);
  state.draconicFlightAvailable = false; state.speciesEffects = actor.speciesEffects;
  saveResources(db, actor.characterId, state);
  log(b, `${actor.name}: Lot Smoka — szybkość lotu ${spellFlySpeed(actor)} stóp przez 10 minut.`);
}

export function request({ b, body, actor, gm }) {
  requireValue(['action', 'bonus', 'reaction'].includes(body.slot) && !actor[body.slot], 'Ten rodzaj działania został wykorzystany.');
  requireValue(typeof body.description === 'string' && body.description.trim() && body.description.length <= 1000 && (body.roll == null || int(body.roll, 1, 20)), 'Opisz działanie i ewentualny wynik k20.');
  // A reaction that the application does not know: first the GM says that its
  // trigger has happened, and only then is it used.
  if (body.slot === 'reaction' && context()) {
    requireValue(canReact(actor), 'Reakcja jest niedostępna.');
    agree(confirmed(actor, [other(`Wyzwalacz tej reakcji nastąpił i warunki są spełnione: ${body.description.trim()}`)], 'reakcja zgłoszona ręcznie', { byGm: gm }), `${actor.name}: MG — reakcja jest teraz niemożliwa.`);
  }
  actor[body.slot] = 'Rozstrzyga GM'; b.pending = { kind: 'request', actorId: actor.id, slot: body.slot, description: body.description, ...(body.roll ? { roll: body.roll } : {}) };
  log(b, `${actor.name}: ${body.description}${body.roll ? ` (k20: ${body.roll})` : ''} — oczekuje na GM.`);
}

export function simpleAction({ b, body, actor }) {
  const { kind } = body;
  requireValue(['skip', 'dash', 'dodge', 'disengage', 'help'].includes(kind), 'Nieznane działanie.');
  const slot = kind === 'skip' ? body.slot : 'action';
  const skipAttacks = kind === 'skip' && (slot === 'action' && actor.action === 'Atak' && actor.attacksLeft > 0 || slot === 'bonus' && actor.monkBonusAttacksLeft > 0);
  requireValue(['action', 'bonus', 'reaction'].includes(slot) && (!actor[slot] || skipAttacks), 'Działanie zostało już wykorzystane.');
  const labels = { skip: 'Pominięto', dash: 'Zryw', dodge: 'Unik', disengage: 'Wycofanie', help: 'Pomoc' };
  if (kind === 'skip' && slot === 'reaction') actor.reactionDeferred = true;
  else actor[slot] = labels[kind];
  if (skipAttacks && slot === 'action') actor.attacksLeft = 0;
  if (skipAttacks && slot === 'bonus') actor.monkBonusAttacksLeft = 0;
  if (kind === 'dash') { actor.extraMove += spellSpeed(actor); actor.extraFlyMove = (actor.extraFlyMove ?? 0) + spellFlySpeed(actor); actor.extraClimbMove = (actor.extraClimbMove ?? 0) + spellClimbSpeed(actor); }
  if (kind === 'dodge') actor.dodge = true;
  if (kind === 'disengage') actor.disengaged = true;
  if (kind !== 'skip') log(b, `${actor.name}: ${labels[kind]}.`);
  if (kind === 'disengage') disengages(b, actor);
}
