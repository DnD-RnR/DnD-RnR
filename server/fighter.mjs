import { poolMax, poolLeft } from '../shared/class-pools.mjs';
import { classLevel, subclassLevel } from '../shared/class-levels.mjs';
import { movedAway, pushed } from './reactions/facts.mjs';
import { grantInspiration, hasInspiration } from './inspiration.mjs';
import { check } from '../shared/errors.mjs';
import { randomUUID } from 'node:crypto';
import { timedSize } from '../shared/timed-effects.mjs';
import { automaticSaveFailure, isIncapacitated } from '../shared/conditions.mjs';
import { settleCheck } from './stealth.mjs';
import { healingBlocked, spellSpeed } from './spell-conditions.mjs';
import { resourceState, saveResources } from './spell-resources.mjs';


// Keep the ordinary action and the restricted additional action separate.
export function prepareSurgeAction(b, body, canControl) {
  if (!body.useActionSurge) return null;
  const f = b.fighters[b.turn];
  check(canControl(f) && !b.pending && f.surgeAction !== null && f.surgeAction !== undefined,
    'Najpierw aktywuj Action Surge w swojej turze.');
  check(['attack', 'breath-weapon', 'dash', 'dodge', 'disengage', 'help', 'hide', 'search', 'skip'].includes(body.kind)
    && (!['attack', 'breath-weapon', 'skip'].includes(body.kind) || body.slot === 'action')
    || body.kind === 'equipment' && body.mode === 'utilize' && body.slot === 'action'
    || body.kind === 'cast' && body.replaceAttack === true && body.slot === 'action',
  'Dodatkowa akcja Action Surge nie pozwala na akcję Magic ani akcje bonusowe i reakcje.');
  const original = { action: f.action, attacksLeft: f.attacksLeft, attackSpellsUsed: f.attackSpellsUsed };
  f.action = f.surgeAction;
  f.attacksLeft = f.surgeAttacksLeft;
  f.attackSpellsUsed = f.surgeAttackSpellsUsed;
  return original;
}

export function finishSurgeAction(f, original) {
  if (!original) return;
  f.surgeAction = f.action;
  f.surgeAttacksLeft = f.attacksLeft;
  f.surgeAttackSpellsUsed = f.attackSpellsUsed;
  Object.assign(f, original);
}

export function handleFighter({ db, b, body, canControl, activeMember, log }) {
  if (!['action-surge', 'tactical-mind'].includes(body.kind)) return false;
  const f = b.fighters.find(f => f.id === (body.actorId ?? b.fighters[b.turn].id));
  check(f && canControl(f) && activeMember(db, b.sessionId, f) && f.characterId
    && f.hp > 0 && !isIncapacitated(f) && f.deathFailures < 3,
  'Ta postać nie może teraz działać.');
  check((!b.pending || body.kind === 'tactical-mind' && b.pending.kind === 'request' && b.pending.actorId === f.id) && !b.fighters.some(f => f.concentrationDC || f.relentlessRagePending),
    'Najpierw rozstrzygnij rozpoczęte działanie.');
  check(f.actionSurgeMax > 0, 'Ta zdolność wymaga 2. poziomu Fightera.');
  const state = resourceState(db, f.characterId);
  if (body.kind === 'action-surge') {
    check(f.id === b.fighters[b.turn].id && !f.actionSurgeUsedThisTurn && f.actionSurgeUses > 0,
      'Action Surge jest niedostępne w tej turze.');
    f.actionSurgeUses--;
    f.actionSurgeUsedThisTurn = true;
    f.surgeAction = '';
    f.surgeAttacksLeft = 0;
    state.actionSurgeUses = f.actionSurgeUses;
    log(b, `${f.name}: Action Surge — dodatkowa akcja bez akcji Magic.`);
  } else {
    const test = f.lastAbilityCheck;
    check(test && !test.attempted && test.total < test.dc, 'Brak nieudanego testu do Tactical Mind.');
    check(f.secondWindUses > 0, 'Brak użyć Second Wind.');
    check(Number.isInteger(body.roll) && body.roll >= 1 && body.roll <= 10, 'Podaj wynik k10 (1–10).');
    test.attempted = true;
    test.total += body.roll;
    test.success = test.total >= test.dc;
    if (test.success) {
      f.secondWindUses--;
      state.secondWindUses = f.secondWindUses;
      saveResources(db, f.characterId, state);
    }
    log(b, `${f.name}: Tactical Mind, wynik ${test.total}${test.secretDc ? '' : `, ST ${test.dc}`} — ${test.success ? 'sukces; zużyto Second Wind' : 'porażka; zachowano Second Wind'}.`);
  }
  if (body.kind === 'action-surge') saveResources(db, f.characterId, state);
  else if (f.lastAbilityCheck.success) settleCheck({ db, b, log }, f, f.lastAbilityCheck);
  return true;
}

export const isFighter = character => classLevel(character, 'Fighter') > 0;

export function fighterProfile(character, state = {}) {
  const level = classLevel(character, 'Fighter');
  const champion = subclassLevel(character, 'Champion') >= 3;
  return {
    level, surgeMax: poolMax('action-surge', character), surgeUses: poolLeft('action-surge', character, state),
    indomitableMax: poolMax('indomitable', character), indomitableRemaining: poolLeft('indomitable', character, state),
    tacticalShift: level >= 5, tacticalMaster: level >= 9, studiedAttacks: level >= 13,
    athlete: champion, criticalThreshold: champion ? level >= 15 ? 18 : 19 : 20,
    heroicWarrior: champion && level >= 10, survivor: champion && level >= 18,
  };
}

export function fighterIndomitable(db, fighter, body, original, dc, modifier, advantage, disadvantage, logResult, capture = null) {
  if (body.indomitableRoll == null) return original;
  const die = value => Number.isInteger(value) && value >= 1 && value <= 20;
  check(fighter.characterId && fighter.fighter?.indomitableMax && Number.isFinite(dc) && original < dc &&
    Number.isFinite(modifier) && die(body.indomitableRoll) && (advantage === disadvantage || die(body.indomitableRoll2)),
    'Indomitable wymaga nieudanego rzutu obronnego i wyniku przerzutu.');
  const state = resourceState(db, fighter.characterId);
  check((state.fighterIndomitableSpent ?? 0) < fighter.fighter.indomitableMax, 'Brak użyć Indomitable.');
  state.fighterIndomitableSpent = (state.fighterIndomitableSpent ?? 0) + 1;
  saveResources(db, fighter.characterId, state);
  const first = body.indomitableRoll, second = body.indomitableRoll2;
  const roll = advantage === disadvantage ? first : advantage ? Math.max(first, second) : Math.min(first, second);
  if (capture) capture.roll = roll;
  const result = roll + modifier + fighter.fighter.level;
  logResult(`${fighter.name}: Indomitable +${fighter.fighter.level}, wynik ${result}.`);
  return result;
}

export const studiedAdvantage = (actor, target) => !actor.form && (actor.studiedTargets?.[target.id] ?? 0) > (actor.completedTurns ?? 0);

export function studiedResult(b, actor, target, hit) {
  if (!actor.fighter?.studiedAttacks) return;
  actor.studiedTargets ??= {};
  if (hit) delete actor.studiedTargets[target.id];
  else actor.studiedTargets[target.id] = (actor.completedTurns ?? 0) + (b.fighters[b.turn].id === actor.id ? 2 : 1);
}

export function endFighterTurn(fighter) {
  if (!fighter.fighter?.studiedAttacks && !fighter.vexTargets) return;
  fighter.completedTurns = (fighter.completedTurns ?? 0) + 1;
  for (const [target, expires] of Object.entries(fighter.studiedTargets ?? {})) if (expires <= fighter.completedTurns) delete fighter.studiedTargets[target];
  for (const [target, expires] of Object.entries(fighter.vexTargets ?? {})) if (expires <= fighter.completedTurns) delete fighter.vexTargets[target];
}

export function startFighterTurn(db, b, f, persistVitals, log) {
  if (!f.fighter?.athlete || !f.characterId || f.deathFailures >= 3) return;
  if (f.fighter.heroicWarrior) {
    // Works only without inspiration, so it never leaves a surplus.
    if (!hasInspiration(resourceState(db, f.characterId), f)) {
      grantInspiration(db, [f.characterId], 'heroic-warrior');
      log(b, `${f.name}: Heroic Warrior — Heroic Inspiration.`);
    }
  }
  if (f.fighter.survivor && f.hp > 0 && f.hp <= f.maxHp / 2 && !healingBlocked(f)) {
    const healed = Math.max(0, Math.min(f.maxHp - f.hp, 5 + (f.constitutionModifier ?? 0)));
    f.hp += healed;
    persistVitals(db, f);
    log(b, `${f.name}: Heroic Rally — ${healed} PW.`);
  }
}

export function fighterShift(b, f, feet, log, label) {
  check(Number.isInteger(feet) && feet >= 0 && feet <= Math.floor(spellSpeed(f) / 2), 'Ruch przekracza połowę szybkości.');
  if (!feet) return;
  f.lastFreeMovement = { feet, opportunityAttacks: false, source: label };
  movedAway(b, f);
  log(b, `${f.name}: ${label} — ${feet} stóp bez ataków okazyjnych.`);
}

export function selectMastery(fighter, attack, choice) {
  if (choice == null) return attack;
  check(attack.mastery && (choice === attack.mastery || fighter.fighter?.tacticalMaster && ['Push', 'Sap', 'Slow'].includes(choice)),
    'Tactical Master wymaga opanowanej broni oraz wyboru Push, Sap albo Slow.');
  return { ...attack, mastery: choice, nick: choice === 'Nick' };
}

export function masteryAttackFlags(actor, target) {
  return {
    advantage: (actor.vexTargets?.[target.id] ?? 0) > (actor.completedTurns ?? 0),
    disadvantage: Boolean(actor.masterySap?.length),
  };
}

export function consumeMasteryAttack(actor, target) {
  if (actor.vexTargets) delete actor.vexTargets[target.id];
  actor.masterySap = [];
}

// What the players may see of the effects on an opponent whose sheet stays hidden.
export const masteryEffects = f => [f.masterySap?.length && 'Sap', f.masterySlow?.length && 'Slow'].filter(Boolean);

export function clearMasterySource(b, source) {
  for (const target of b.fighters) {
    if (target.masterySap) target.masterySap = target.masterySap.filter(id => id !== source.id);
    if (target.masterySlow) target.masterySlow = target.masterySlow.filter(id => id !== source.id);
  }
}

const immuneToProne = (b, target) => (b.monsterStatBlocks?.[target.monsterStatBlockId]?.conditionImmunities ?? []).some(name => /prone/i.test(name));

// SRD 5.2.1, Graze: a miss still deals damage equal to the ability modifier of the
// attack. The offer lasts as long as the missed roll itself, so a player may
// first turn the miss into a hit with another feature.
export function grazeOffer(actor, attack, melee) {
  const amount = attack.mastery === 'Graze' ? actor.attackAbilityModifiers?.[attack.ability] ?? 0 : 0;
  return amount > 0 ? { amount, attack, melee } : undefined;
}
export const openGraze = b => !b.pending && b.lastRoll?.kind === 'attack' && b.lastRoll.hit === false && b.lastRoll.graze
  && b.fighters.some(f => f.id === b.lastRoll.targetId && f.deathFailures < 3 && (f.characterId || f.hp > 0)) ? b.lastRoll.graze : null;

export function applyWeaponMastery(b, actor, target, p, body, amount, log) {
  const mastery = p.attack.mastery;
  if (mastery === 'Push' && body.pushFeet != null) {
    const size = timedSize(target)?.toLowerCase();
    check(Number.isInteger(body.pushFeet) && body.pushFeet >= 0 && body.pushFeet <= 10 &&
      !['huge', 'gargantuan'].includes(size) && (size || body.confirmedSize === true), 'Push działa na cel rozmiaru najwyżej Large i do 10 stóp.');
    if (body.pushFeet) pushed(b, target, `${target.name}: Push ${body.pushFeet} stóp od ${actor.name}.`, log);
  }
  const alive = target.deathFailures < 3 && (target.characterId || target.hp > 0);
  if (mastery === 'Sap') {
    target.masterySap = [...new Set([...(target.masterySap ?? []), actor.id])];
    if (alive) log(b, `${target.name}: Sap, utrudnienie następnego ataku przed początkiem następnej tury ${actor.name}.`);
  }
  if (mastery === 'Slow' && amount > 0) {
    target.masterySlow = [...new Set([...(target.masterySlow ?? []), actor.id])];
    if (alive) log(b, `${target.name}: Slow, szybkość mniejsza o 10 stóp do początku następnej tury ${actor.name}.`);
  }
  if (mastery === 'Vex' && amount > 0) {
    if (alive) log(b, `${actor.name}: Vex, ułatwienie następnego ataku na ${target.name} przed końcem swojej następnej tury.`);
    actor.vexTargets ??= {};
    actor.vexTargets[target.id] = (actor.completedTurns ?? 0) + (b.fighters[b.turn].id === actor.id ? 2 : 1);
  }
  if (mastery === 'Topple' && body.topple === true && target.deathFailures < 3 && target.hp > 0) {
    const modifier = actor.attackAbilityModifiers?.[p.attack.ability];
    check(modifier != null && (target.saves?.con != null || automaticSaveFailure(target, 'con')), 'Topple wymaga cechy użytej do ataku i rzutu obronnego celu na Kondycję.');
    return { kind: 'spell', actorId: actor.id, castingId: randomUUID(), spellName: 'Topple', dc: 8 + modifier + actor.proficiency,
      stage: 'save', spec: { mode: 'condition', save: 'con', dice: 0, sides: 0, bonus: 0, rider: 'prone', weaponTopple: true }, targets: [{ id: target.id, ...(immuneToProne(b, target) && { conditionImmune: true }) }] };
  }
  return null;
}
