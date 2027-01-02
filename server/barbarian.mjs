import { fighterClassLevel } from '../shared/class-levels.mjs';
import { isParty } from '../shared/sides.mjs';
import { check } from '../shared/errors.mjs';
import { fighterIndomitable } from './fighter.mjs';
import { barbarianRageStarted, barbarianSaveTotal } from './barbarian-features.mjs';
import { indomitableTotal, consumeBrutalSave } from '../shared/barbarian.mjs';
import { speciesD20 } from '../shared/species.mjs';
import { timedSaveModifier } from '../shared/timed-effects.mjs';
import { exhaustionPenalty } from '../shared/conditions.mjs';
import { automaticCheckFailure, automaticSaveFailure, conditionDefinitions, hasCondition, isIncapacitated } from '../shared/conditions.mjs';
import { persistConditionState } from './conditions.mjs';
import { endConcentration } from './concentration.mjs';
import { timedRollModifier } from '../shared/timed-effects.mjs';
import { knowledgeBonus, testBonus, testModes } from './ability-tests.mjs';
import { afterDice, beforeD20, throwDice, reviewSaves } from './reactions/d20.mjs';
import { consumeSavePenalty, spellSpeed, spellFlySpeed, spellClimbSpeed } from './spell-conditions.mjs';
import { luckBonus } from './warlock-features.mjs';
import { wildHeartAnimals } from '../shared/barbarian.mjs';
import { resourceState, saveResources } from './spell-resources.mjs';
import { own } from './shapes.mjs';
import { nameNearRage } from './standing.mjs';

export function recordAttackRoll(b, actor, target, body, log) {
  const ownTurn = b.fighters[b.turn].id === actor.id;
  if (body.reckless === true) {
    check(ownTurn && actor.rageProfile?.recklessAttack && !actor.attackRollMade, 'Reckless Attack wybierasz tylko przy pierwszym rzucie na atak we własnej turze od 2. poziomu barbarzyńcy.');
    actor.recklessActive = true;
    log(b, `${actor.name}: Reckless Attack — ataki z Siły oraz ataki przeciw tej postaci mają ułatwienie do początku jej następnej tury.`);
  }
  if (ownTurn) actor.attackRollMade = true;
  if (rageEnemy(actor, target)) extendRage(b, actor);
}
// The Rage goes on under the shape of a beast, without its benefits.
export function endRage(f) { f.rage = null; own(f).rage = null; }
export const rageEnemy = (actor, target) => target && isParty(actor) !== isParty(target);
export const rageAttackDamage = (actor, ability) => actor?.rage && ability === 'str' ? actor.rageProfile.damage : 0;

export function extendRage(b, f) {
  const { rage, rageProfile } = own(f);
  if (!rage || rageProfile.persistent) return;
  const nextOwnTurn = b.round + Number(b.fighters.indexOf(f) <= b.turn);
  rage.expiresRound = Math.max(rage.expiresRound, nextOwnTurn);
}
// At the end of the barbarian's turn: a Rage that nothing has extended is over.
export function rageRunsOut(b, f) {
  const { rage, rageProfile } = own(f);
  return Boolean(rage && !rageProfile.persistent && b.round >= rage.expiresRound);
}
export function syncRage(db, b) {
  for (const f of b.fighters) {
    const { rage, rageProfile } = own(f);
    if (!rage) continue;
    const heavy = db.prepare(`SELECT 1 FROM character_items i JOIN armor_catalog a ON a.id = i.armor_id
      WHERE i.character_id = ? AND i.equipped = 1 AND a.category = 'heavy'`).get(f.characterId);
    if (heavy || f.unconscious || (f.hp === 0 && !f.relentlessRagePending) || (!rageProfile.persistent && f.incapacitated)) endRage(f);
  }
}
export function handleBarbarian({ db, b, body, gm, canControl, activeMember, persistVitals, log, openDc = !gm }) {
  if (!['wolf-aura', 'eagle-flight', 'rage', 'rage-extend', 'rage-end', 'rage-recover', 'relentless-rage', 'ability-check', 'saving-throw', 'condition', 'rage-force-save'].includes(body.kind)) return false;
  const f = b.fighters.find(f => f.id === (body.actorId ?? b.fighters[b.turn].id));
  check(f && activeMember(db, b.sessionId, f) && (canControl(f) || gm && ['condition', 'rage-force-save', 'wolf-aura'].includes(body.kind)), 'Nie możesz sterować tym uczestnikiem.');
  const state = f.characterId ? resourceState(db, f.characterId) : null;
  const p = f.rageProfile;
  const d20 = () => {
    body = { ...body, roll: speciesD20(f, body.roll, body.halflingRoll), roll2: speciesD20(f, body.roll2, body.halflingRoll2) };

    const adv = Boolean(body.advantage), dis = Boolean(body.disadvantage);
    check(Number.isInteger(body.roll) && body.roll >= 1 && body.roll <= 20 && (adv === dis || Number.isInteger(body.roll2) && body.roll2 >= 1 && body.roll2 <= 20), 'Podaj k20 i drugą kość przy ułatwieniu lub utrudnieniu.');
    return adv === dis ? body.roll : adv ? Math.max(body.roll, body.roll2) : Math.min(body.roll, body.roll2);
  };
  if (body.kind === 'condition') {
    check(!b.pending, 'Najpierw rozstrzygnij rozpoczęte działanie.');
    check(!['charmed', 'frightened', 'grappled', 'exhaustion'].includes(body.condition), 'Użyj panelu źródeł stanów lub poziomu Exhaustion.');
    check(gm && Object.hasOwn(conditionDefinitions, body.condition) && typeof body.enabled === 'boolean', 'Stan nakłada GM.');
    check(!(body.enabled && body.condition === 'poisoned' && hasCondition(f, 'petrified')), 'Petrified daje niewrażliwość na Poisoned.');
    f.manualConditions = (f.manualConditions ?? []).filter(c => c !== body.condition);
    if (body.enabled) f.manualConditions.push(body.condition);
    f[body.condition] = body.enabled;
    if (body.condition === 'unconscious' && !body.enabled) f.knockedOut = null;
    persistConditionState(db, f);
    if (isIncapacitated(f) && (hasCondition(f, 'unconscious') || !own(f).rageProfile?.persistent)) endRage(f);
    if (isIncapacitated(f)) {
      endConcentration(db, f);
    }
    log(b, `${f.name}: ${body.condition} — ${body.enabled ? 'aktywny' : 'usunięty'}.`);
    return true;
  }
  if (body.kind === 'relentless-rage') {
    check(f.relentlessRagePending && f.deathFailures < 3, 'Brak rzutu Relentless Rage.');
    const dc = f.relentlessRagePending.dc;
    const capture = {};
    let total = body.decline === true ? -Infinity : barbarianSaveTotal(db, b, f, 'con', body, 0, null, capture);
    if (total < dc && body.fanaticalRoll != null && body.decline !== true) {
      check(p.zealot && fighterClassLevel(f, 'Barbarian') >= 6 && f.rage && !f.rage.fanaticalUsed, 'Fanatical Focus jest niedostępne.');
      f.rage.fanaticalUsed = true;
      total = barbarianSaveTotal(db, b, f, 'con', { roll: body.fanaticalRoll, roll2: body.fanaticalRoll2, advantage: capture.advantage, disadvantage: capture.disadvantage }, p.damage, capture.modifier);
    }
    const success = reviewSaves([{ f, ability: 'con', dc, total, success: total >= dc, natural: capture.roll, modifier: total - capture.roll }], { title: `${f.name}: Relentless Rage`, openDc: true })[0].success;
    if (body.decline !== true) { state.relentlessRageDC = dc + 5; f.relentlessRageDC = dc + 5; }
    f.relentlessRagePending = null;
    if (success) { f.hp = Math.min(f.maxHp, 2 * fighterClassLevel(f, 'Barbarian')); f.deathSuccesses = 0; f.deathFailures = 0; }
    else endRage(f);
    saveResources(db, f.characterId, state); persistVitals(db, f);
    log(b, `${f.name}: Relentless Rage, ST ${dc} — ${success ? `sukces, ${f.hp} PW` : '0 PW; Szał zakończony'}.`);
    return true;
  }
  check(!b.fighters.some(a => a.relentlessRagePending || a.concentrationDC), 'Najpierw rozstrzygnij oczekujące rzuty.');
  if (['ability-check', 'saving-throw'].includes(body.kind)) {
    if (body.kind === 'saving-throw' && automaticSaveFailure(f, body.ability)) {
      log(b, `${f.name}: automatyczna porażka rzutu obronnego wynikająca ze stanu.`);
      return true;
    }
    if (body.kind === 'ability-check' && automaticCheckFailure(f, body)) { f.lastAbilityCheck = null; log(b, `${f.name}: automatyczna porażka testu wymagającego wzroku lub słuchu.`); return true; }
    check(body.kind === 'saving-throw' || f.hp > 0 && !f.incapacitated && !f.unconscious, 'Ta postać nie może teraz działać.');
    check(f.characterId && (!b.pending || b.pending.kind === 'request'), 'Najpierw rozstrzygnij działanie.');
    const { skill, ability, bonus } = testBonus(db, f, body), modes = testModes(b, f, ability, skill, body), saving = body.kind === 'saving-throw';
    check(body.dc == null || Number.isInteger(body.dc) && body.dc >= 1 && body.dc <= 100, 'Podaj poprawne ST testu.');
    const label = `${saving ? 'rzut obronny' : 'test'} ${skill?.label ?? ability.toUpperCase()}`;
    const prepared = beforeD20({ kind: saving ? 'save' : 'check', f, ability, skill: skill?.id, title: `${f.name}: ${label} — przed rzutem` }, modes.advantage || body.advantage, modes.disadvantage || body.disadvantage);
    body = throwDice(f, { ...body, advantage: prepared.advantage, disadvantage: prepared.disadvantage }, prepared);
    afterDice(f, body, prepared);
    const selectedRoll = d20();
    const rawTotal = selectedRoll - exhaustionPenalty(f) + (saving ? timedSaveModifier(f, ability) : 0) + bonus + (saving ? 0 : knowledgeBonus(db, f, skill, body.knowledgeRoll)) + prepared.bonus + luckBonus(db, f, body.luckRoll) + (saving ? timedRollModifier(f, body) - consumeSavePenalty(f, body.mindSliverRoll) : 0);
    const original = indomitableTotal(f, ability, rawTotal);
    const rolled = saving ? fighterIndomitable(db, f, body, original, body.dc, rawTotal - selectedRoll, prepared.advantage, prepared.disadvantage, message => log(b, message)) : original;
    const result = reviewSaves([{ f, ability, skill: skill?.id, dc: body.dc ?? null, total: rolled, success: body.dc == null ? null : rolled >= body.dc, natural: selectedRoll, modifier: rolled - selectedRoll, conditions: [body.condition].filter(Boolean) }],
      { title: `${f.name}: ${label}`, check: !saving, openDc })[0], { total } = result;
    b.lastRoll = { kind: body.kind, actorId: f.id, targetId: f.id, total, dc: body.dc ?? null, condition: saving ? body.condition : undefined };
    if (saving) f.lastSavingThrow = { ability, total, modifier: rawTotal - selectedRoll, advantage: prepared.advantage, disadvantage: prepared.disadvantage, round: b.round, turn: b.turn };
    if (saving) consumeBrutalSave(f);
    f.lastAbilityCheck = saving || body.dc == null ? null : { total, dc: body.dc, ...(!openDc && { secretDc: true }), attempted: false };
    log(b, `${f.name}: ${label}${body.primal ? ' (Siła, Primal Knowledge)' : ''}: ${total}.`);
    return true;
  }
  check(f.hp > 0 && !f.incapacitated && !f.unconscious, 'Ta postać nie może teraz działać.');
  check(p?.max, 'Szał jest dostępny tylko dla barbarzyńcy.');
  if (body.kind === 'wolf-aura') {
    check(gm && f.rage?.animal === 'wolf' && !b.pending, 'Zasięg Wilka potwierdza GM podczas Szału.');
    check(Array.isArray(body.targetIds) && body.targetIds.every(id => b.fighters.some(t => t.id === id && isParty(t) !== isParty(f) && t.hp > 0)), 'Wybierz wrogów w odległości 5 stóp.');
    nameNearRage(b, f, 'wolfTargets', body.targetIds);
    log(b, `${f.name}: GM aktualizuje wrogów w zasięgu Wilka (5 stóp).`);
    return true;
  }
  if (body.kind === 'eagle-flight') {
    check(f.id === b.fighters[b.turn].id && !b.pending && !f.bonus && f.rage?.animal === 'eagle', 'Orzeł wymaga Szału i wolnej akcji dodatkowej we własnej turze.');
    f.extraMove += spellSpeed(f); f.extraClimbMove = (f.extraClimbMove ?? 0) + spellClimbSpeed(f); f.extraFlyMove = (f.extraFlyMove ?? 0) + spellFlySpeed(f); f.disengaged = true; f.bonus = 'Eagle: Dash + Disengage';
    log(b, `${f.name}: Eagle — Dash i Disengage.`);
    return true;
  }
  if (body.kind === 'rage-recover') {
    check(p.persistent && f.rageRecoveryOffered && state.persistentRageAvailable !== false, 'Odzyskanie użyć przy inicjatywie jest niedostępne.');
    f.rageUses = p.max; state.rageUses = p.max; state.persistentRageAvailable = false; f.rageRecoveryOffered = false;
  } else if (body.kind === 'rage-end') {
    check(f.rage && !b.pending, 'Szał nie jest aktywny albo trwa działanie.'); endRage(f);
  } else {
    check(f.id === b.fighters[b.turn].id && !b.pending, 'Wymagana własna tura i brak oczekującego działania.');
    if (body.kind === 'rage-force-save') {
      const target = b.fighters.find(t => t.id === body.targetId);
      check(f.rage && rageEnemy(f, target) && target.hp > 0, 'Wybierz wroga zmuszonego do rzutu obronnego.');
      check(gm, 'Wymuszenie rzutu obronnego potwierdza GM.'); extendRage(b, f);
      log(b, `${f.name}: wymuszenie rzutu obronnego na wrogu przedłuża Szał.`); return true;
    }
    check(!f.bonus, 'Akcja dodatkowa została wykorzystana.');
    if (body.kind === 'rage-extend') { check(f.rage, 'Szał nie jest aktywny.'); extendRage(b, f); }
    else {
      check(!f.rage && f.rageUses > 0, 'Brak użyć lub Szał już aktywny.');
      check(!db.prepare(`SELECT 1 FROM character_items i JOIN armor_catalog a ON a.id = i.armor_id WHERE i.character_id = ? AND i.equipped = 1 AND a.category = 'heavy'`).get(f.characterId), 'Ciężka zbroja uniemożliwia Szał.');
      check(p.wildHeart ? wildHeartAnimals.includes(body.animal) : body.animal == null, 'Wild Heart wymaga wyboru bear, eagle lub wolf przy aktywacji Szału.');
      f.rageUses--; state.rageUses = f.rageUses;
      f.rage = { expiresRound: b.round + 1, activationTurn: `${b.round}:${b.turn}` };
      barbarianRageStarted(db, b, f, body, persistVitals);
      if (p.wildHeart) {
        f.rage.animal = body.animal;
        if (body.animal === 'eagle') { f.extraMove += spellSpeed(f); f.extraClimbMove = (f.extraClimbMove ?? 0) + spellClimbSpeed(f); f.extraFlyMove = (f.extraFlyMove ?? 0) + spellFlySpeed(f); f.disengaged = true; }
      }
      f.concentration = null; f.concentrationDC = null; f.concentrationChecks = []; state.concentration = null;
      const feet = body.feet ?? 0;
      check(Number.isInteger(feet) && feet >= 0 && feet <= (p.instinctivePounce ? Math.floor(spellSpeed(f) / 2) : 0), 'Przekroczono ruch Instinctive Pounce.');
      f.pounceMoved = feet;
      if (feet) log(b, `${f.name}: Instinctive Pounce — ${feet} stóp (dodatkowy ruch przy aktywacji).`);
    }
    f.bonus = body.kind === 'rage' ? 'Szał' : 'Przedłużenie Szału';
    f.rageRecoveryOffered = false;
  }
  const latest = resourceState(db, f.characterId);
  latest.concentration = state.concentration; latest.rageUses = state.rageUses; latest.persistentRageAvailable = state.persistentRageAvailable;
  saveResources(db, f.characterId, latest);
  const labels = { rage: 'Szał aktywowany', 'rage-extend': 'Szał przedłużony', 'rage-end': 'Szał zakończony', 'rage-recover': 'Persistent Rage — użycia odzyskane' };
  log(b, `${f.name}: ${labels[body.kind]}; użycia Szału ${f.rageUses}/${p.max}.`);
  return true;
}
