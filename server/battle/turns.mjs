import { check as requireValue } from '../../shared/errors.mjs';
import { restoreInitiativeInspiration } from '../bard.mjs';
import { endSpeciesTurn, bindSpecies } from '../species.mjs';
import { bindConditionSources } from '../source-conditions.mjs';
import { battleMonsterCatalog } from '../monsters.mjs';
import { exhaustionPenalty } from '../../shared/conditions.mjs';
import { bindTimedEffects } from '../timed-effects.mjs';
import { endSpellTurn, startSpellTurn } from '../spell-conditions.mjs';
import { restoreEvergreen, wildShapeUses } from '../druid.mjs';
import { startFighterTurn, endFighterTurn, clearMasterySource } from '../fighter.mjs';
import { endRage } from '../barbarian.mjs';
import { closeOffers } from '../inspiration.mjs';
import { isResting } from '../rests.mjs';
import { randomInt, randomUUID } from 'node:crypto';
import { changePool } from '../../shared/class-pools.mjs';
import { openLegendaryWindow } from '../monster-usage.mjs';
import { casterData, resourceState, saveResources } from '../spell-resources.mjs';
import { beginDelayedSpellDamage, dueSpellDamage } from '../delayed-spells.mjs';
import { beginStartZoneEvent, beginZoneDamage, dueZoneDamage, restoreSpellZones } from '../spell-zones.mjs';
import { restoreRepeatSpells } from '../repeat-spells.mjs';
import { log } from '../battle-log.mjs';
import { context, emit } from '../reactions/flow.mjs';
import { payDebts } from '../reactions/effects.mjs';
import { dropLostMarks, expireMarks } from '../reactions/marks.mjs';
import { dropReady } from '../reactions/ready.mjs';
import { openWindow, useSettings } from '../reactions/window.mjs';
import { applyMonsterDefenses } from '../damage-defenses.mjs';
import { int, fresh, characterFighter, persistVitals } from './fighters.mjs';
import { damage } from './damage.mjs';
import { companionsOf } from '../companions.mjs';
import { companionFighter, followsOwner, placeFollowers } from './companions.mjs';
import { beginOrdering, isOrdering } from './initiative.mjs';
import { beforeEnd, beforeNextTurn, isWaiting, requireSettled } from './waiting.mjs';

export function removeDeadMonsters(b) {
  const previous = b.fighters;
  // Damage of a hit is dealt also when a reaction has killed the attacker since.
  const dead = previous.filter(f => !f.characterId && (f.hp <= 0 || f.leaves) && !(b.pending?.landed && b.pending.actorId === f.id));
  if (!dead.length) return;
  const oldTurn = b.turn, current = previous[oldTurn];
  b.defeatedMonsters = [...(b.defeatedMonsters ?? []), ...dead.filter(f => !f.summon).map(f => ({ id: f.id, name: f.name, damageTaken: f.damageTaken ?? Math.max(0, f.maxHp - f.hp), overkillDamage: f.overkillDamage ?? 0, lastDamage: f.lastDamage ?? null }))];
  for (const f of dead) log(b, f.summon ? `${f.name} znika (${f.leaves ?? '0 PW'}).` : `${f.name} umiera i opuszcza pole bitwy.`);
  b.fighters = previous.filter(f => !dead.includes(f));
  if (b.pending && dead.some(f => f.id === b.pending.actorId || f.id === b.pending.targetId)) b.pending = null;
  if (!b.fighters.length) { b.active = false; b.turn = 0; log(b, 'Walka zakończona: brak uczestników na polu bitwy.'); return; }
  if (b.scene) { b.turn = 0; dropLostMarks(b); return; }
  const currentIndex = b.fighters.findIndex(f => f.id === current.id);
  if (currentIndex >= 0) { b.turn = currentIndex; return; }
  // If the current monster died, start the next surviving participant's turn.
  let nextIndex = (oldTurn + 1) % previous.length;
  while (!b.fighters.some(f => f.id === previous[nextIndex].id)) nextIndex = (nextIndex + 1) % previous.length;
  if (nextIndex <= oldTurn) b.round++;
  b.turn = b.fighters.findIndex(f => f.id === previous[nextIndex].id);
  b.slotCasters = [];
  dropLostMarks(b);
  expireMarks(b, b.fighters[b.turn], 'start');
  fresh(b.fighters[b.turn]);
  log(b, `Runda ${b.round}: tura ${b.fighters[b.turn].name}.`);
  emit(b, { type: 'turn-start', actorId: b.fighters[b.turn].id });
}

// Only on the GM's explicit decision: the battle ends without the remaining
// rolls and damage, so nothing can keep a session open forever.
export function discardUnresolved(b) {
  Object.assign(b, { pending: null, legendaryWindow: null, retaliations: [], retaliationSuspended: null, delayedSpellDamage: [] });
  delete b.weaponAfterAttack;
  delete b.flow;
  delete b.events;
  delete b.postponed;
  for (const zone of b.spellZones ?? []) zone.fires = [];
  for (const f of b.fighters) {
    Object.assign(f, { falling: false, fallLiquid: false, concentrationDC: null, concentrationChecks: [], relentlessRagePending: null });
    f.spellConditions = (f.spellConditions ?? []).filter(e => e.kind !== 'heated-metal');
  }
}

// Reactions at the borders of a turn, and short effects that end there.
function turnEnds(b, current) {
  if (context()) {
    openWindow('turn-end', { type: 'turn-end', f: current, title: `Koniec tury: ${current.name}` });
    payDebts(current);
  }
  expireMarks(b, current, 'end');
}
function turnStarts(b, next) {
  expireMarks(b, next, 'start');
  emit(b, { type: 'turn-start', actorId: next.id });
}
function beginNextTurn(db, b) {
  b.legendaryWindow = null;
  b.slotCasters = [];
  // The choice between two pools is open until the end of the character's own turn.
  delete b.fighters[b.turn].tempHpChoice;
  if (++b.turn === b.fighters.length) { b.turn = 0; b.round++; }
  const next = b.fighters[b.turn];
  dropReady(db, next);
  startSpellTurn(b, next);
  clearMasterySource(b, next);
  startFighterTurn(db, b, next, persistVitals, log);
  fresh(next);
  log(b, `Runda ${b.round}: tura ${next.name}.`);
  turnStarts(b, next);
}

const speeds = (movement = {}) => Object.fromEntries([['fly', 'flySpeed'], ['swim', 'swimSpeed'], ['climb', 'climbSpeed']].filter(([mode]) => movement[mode] > 0).map(([mode, key]) => [key, movement[mode]]));
// Survivor, Hypervigilance: a die of 9 or less is rolled again once and the new
// one counts. Nothing is asked, because it costs nothing.
function hypervigilance(f, roll, lines) {
  if (!f.hypervigilant || roll > 9) return roll;
  const again = randomInt(1, 21);
  lines.push(`${f.name}: Hypervigilance (Survivor) — k20 inicjatywy ${roll}, przerzut ${again}.`);
  return again;
}
// Ambush: a Superiority Die added to the initiative.
function ambush(db, f, rolled, lines) {
  const c = f.characterId && casterData(db, f.characterId), dice = c?.pools.find(pool => pool.id === 'superiority');
  requireValue(dice?.remaining > 0 && c.stats.traits?.maneuvers?.includes('ambush') && int(rolled, 1, dice.die), 'Ambush wymaga znanego manewru, kości przewagi i jej poprawnego wyniku.');
  changePool(c.state, 'superiority', 1);
  saveResources(db, f.characterId, c.state);
  lines.push(`${f.name}: Ambush, +${rolled} do inicjatywy.`);
  return rolled;
}
// A creature called before the battle. One that acts right after its owner waits
// until the order of the others is known.
function bringCompanion(db, b, entry) {
  const owner = b.fighters.find(f => f.memberId === entry.companionOf);
  requireValue(owner, 'Przywołana istota wchodzi do walki razem ze swoim właścicielem.');
  const called = companionsOf(resourceState(db, owner.characterId)).find(own => own.id === entry.companionId && !own.away);
  requireValue(called && !b.fighters.some(f => f.summon?.companionId === called.id) && !b.followers?.some(f => f.summon.companionId === called.id), 'Tej istoty nie ma teraz przy postaci.');
  const { fighter, initiativeModifier } = companionFighter(db, b, owner, called);
  if (followsOwner(fighter)) { b.followers = [...(b.followers ?? []), fighter]; return; }
  requireValue(entry.initiativeRoll == null ? int(entry.initiative, -99, 99) : int(entry.initiativeRoll, 1, 20), `${called.name}: podaj inicjatywę chowańca.`);
  b.fighters.push({ ...fighter, initiative: entry.initiativeRoll == null ? entry.initiative : entry.initiativeRoll + initiativeModifier });
}
const isEntry = entry => entry && typeof entry === 'object' && (!entry.memberId || Number.isSafeInteger(entry.memberId));
// Turns the chosen characters and monsters into participants, one by one.
function arrivals({ db, user, gameId, sessionId, monsterStatBlocks }) {
  const seen = new Set(), findMonster = battleMonsterCatalog(db, user.id, gameId);
  return entry => {
    if (entry.memberId) {
      requireValue(!seen.has(entry.memberId), 'Postać może wystąpić w walce tylko raz.'); seen.add(entry.memberId);
      const { fighter: f, initiativeModifier } = characterFighter(db, sessionId, entry.memberId);
      requireValue(!isResting(db, f.characterId), 'Drużyna odpoczywa, a rzut na inicjatywę to przerywa. Wróć do gry i oznacz przerwanie odpoczynku tych postaci.');
      return { f, initiativeModifier };
    }
    const m = findMonster(entry.enemyId, entry.enemySource);
    requireValue(m, 'Nie znaleziono potwora w bestiariuszu ani katalogu GM.');
    const f = fresh({ id: randomUUID(), name: m.name, hp: m.hp, maxHp: m.hp, tempHp: 0, ac: m.ac, speed: m.speed, saves: m.saves, notes: m.notes, attacks: [], maxAttacks: 1, deathSuccesses: 0, deathFailures: 0 });
    if (!m.statBlock) return { f, initiativeModifier: 0 };
    const statBlockId = entry.enemySource === 'srd' ? `srd:${m.id}` : m.id;
    monsterStatBlocks[statBlockId] ??= m.statBlock;
    f.monsterStatBlockId = statBlockId;
    applyMonsterDefenses(f, m.statBlock);
    f.monsterInLair = entry.inLair === true;
    Object.assign(f, speeds(m.statBlock.movement));
    return { f, initiativeModifier: m.statBlock.initiativeModifier ?? 0 };
  };
}
// A scene outside a battle: the same creatures and the same reactions, but no
// initiative and no turns. The GM opens it for something that calls for
// reactions, for example a trap or a fall, and closes it afterwards.
export function openScene({ db, user, gm, gameId, sessionId, body, previous, reactionsEnabled }) {
  requireValue(gm && !previous?.active, 'Scenę poza walką otwiera MG, gdy nie trwa walka ani inna scena.');
  requireValue(reactionsEnabled, 'Scena poza walką wymaga włączonych reakcji.');
  requireValue(Array.isArray(body.fighters) && body.fighters.length <= 50 && body.fighters.every(isEntry) && body.fighters.some(entry => entry.memberId), 'Wybierz do 50 uczestników, w tym co najmniej jedną postać.');
  const monsterStatBlocks = {}, arrive = arrivals({ db, user, gameId, sessionId, monsterStatBlocks });
  const fighters = body.fighters.filter(entry => entry.companionOf == null).map(entry => ({ ...arrive(entry).f, initiative: 0 }));
  const b = { sessionId, startedAt: Date.now(), version: previous?.version ?? 0, active: true, scene: true, round: 1, turn: 0, fighters, pending: null, log: ['Scena poza walką: reakcje bez inicjatywy i tur.'], reactionsEnabled };
  if (Object.keys(monsterStatBlocks).length) b.monsterStatBlocks = monsterStatBlocks;
  for (const entry of body.fighters.filter(entry => entry.companionOf != null)) bringCompanion(db, b, { ...entry, initiativeRoll: null, initiative: 0 });
  for (const f of b.fighters.filter(f => f.characterId)) {
    const state = resourceState(db, f.characterId);
    useSettings(f, state.reactionSettings);
    f.wildShapeUses = wildShapeUses(db.prepare('SELECT class, level, subclass FROM characters WHERE id = ?').get(f.characterId), state);
  }
  openBattle(db, b, { firstTurn: false });
  return b;
}
// Six seconds later: everybody has a reaction again and short effects are over.
function nextMoment(b, gm) {
  requireValue(gm && !b.pending, 'Kolejną chwilę sceny ogłasza MG, gdy nic nie czeka na rozliczenie.');
  requireSettled(b, ['concentration', 'heatSave', 'retaliation', 'zoneEffect', 'delayedRoll']);
  for (const f of b.fighters) { expireMarks(b, f, 'start'); expireMarks(b, f, 'end'); }
  for (const f of b.fighters) fresh(f);
  b.slotCasters = [];
  b.round++;
  log(b, 'Mija kilka sekund: reakcje wracają, a krótkie skutki się kończą.');
}
export function startBattle({ db, user, gm, gameId, sessionId, body, previous, reactionsEnabled }) {
  requireValue(gm && !previous?.active, 'Tylko GM może rozpocząć nową walkę, gdy inna nie trwa.');
  requireValue(Array.isArray(body.fighters) && body.fighters.length >= 2 && body.fighters.length <= 50 && body.fighters.filter(entry => entry?.companionOf == null).length >= 2, 'Wybierz od 2 do 50 uczestników.');
  requireValue(body.fighters.every(isEntry), 'Niepoprawna lista uczestników.');
  const opening = ['Walka rozpoczęta.'], monsterStatBlocks = {};
  const creatures = body.fighters.filter(entry => entry.companionOf != null), others = body.fighters.filter(entry => entry.companionOf == null);
  const arrive = arrivals({ db, user, gameId, sessionId, monsterStatBlocks });
  const fighters = others.map(entry => {
    if (entry.initiativeRoll == null) requireValue(int(entry.initiative, -99, 99), 'Podaj inicjatywę każdego uczestnika.');
    const { f, initiativeModifier } = arrive(entry);
    if (entry.initiativeRoll != null) {
      const advantage = f.rageProfile?.feralInstinct || f.fighter?.athlete;
      requireValue(int(entry.initiativeRoll, 1, 20), 'Podaj wynik k20 inicjatywy od 1 do 20.');
      requireValue(!advantage || int(entry.initiativeRoll2, 1, 20), 'Przy ułatwieniu inicjatywy podaj wyniki obu k20.');
      requireValue(initiativeModifier != null, `Uzupełnij Zręczność postaci ${f.name} na karcie postaci.`);
      const first = advantage ? Math.max(entry.initiativeRoll, entry.initiativeRoll2) : entry.initiativeRoll;
      const roll = hypervigilance(f, first, opening), extra = entry.ambushRoll == null ? 0 : ambush(db, f, entry.ambushRoll, opening);
      return { ...f, initiative: roll + extra + initiativeModifier - exhaustionPenalty(f) };
    }
    return { ...f, initiative: entry.initiative };
  });
  const battle = { sessionId, startedAt: Date.now(), version: previous?.version ?? 0, active: true, round: 1, turn: 0, fighters, pending: null, log: opening, reactionsEnabled };
  if (Object.keys(monsterStatBlocks).length) battle.monsterStatBlocks = monsterStatBlocks;
  for (const entry of creatures) bringCompanion(db, battle, entry);
  for (const f of battle.fighters.filter(f => f.characterId)) { const state = resourceState(db, f.characterId); state.epicFateUsed = false; delete state.hitDiceOpen; delete state.fastCraftOpen; closeOffers(state); restoreInitiativeInspiration(f, state); useSettings(f, state.reactionSettings);
    const character = db.prepare('SELECT class, level, subclass FROM characters WHERE id = ?').get(f.characterId);
    restoreEvergreen(character, state);
    f.wildShapeUses = wildShapeUses(character, state);
    saveResources(db, f.characterId, state); }
  beginOrdering(battle);
  if (!isOrdering(battle)) openBattle(db, battle);
  return battle;
}

// Once the order is known: the first turn, and effects from before the battle,
// whose end is counted from the places of their creatures in that order.
export function openBattle(db, b, { firstTurn = true } = {}) {
  delete b.initiativeSwaps;
  delete b.initiativeTies;
  placeFollowers(b);
  if (firstTurn) startFighterTurn(db, b, b.fighters[b.turn], persistVitals, log);
  bindSpecies(db, b);
  bindConditionSources(b);
  bindTimedEffects(db, b);
  restoreSpellZones(db, b);
  restoreRepeatSpells(db, b);
}

export function endBattle(b, gm) {
  requireSettled(b, ['falling', 'webFire']);
  requireValue(gm, b.scene ? 'Scenę zamyka MG.' : 'Tylko GM może zakończyć walkę.');
  requireSettled(b, beforeEnd);
  b.active = false;
  b.pending = null;
  log(b, b.scene ? 'MG zamyka scenę.' : 'GM zakończył walkę.');
}

export function nextTurn({ db, b, gm, user, activeMember }) {
  if (b.scene) { nextMoment(b, gm); return; }
  const current = b.fighters[b.turn];
  const mayEnd = gm || current.ownerId === user.id && activeMember(db, b.sessionId, current);
  if (isWaiting(b, 'legendary')) {
    requireValue(gm && !b.pending && !isWaiting(b, 'concentration'), 'MG musi rozstrzygnąć akcje legendarne przed następną turą.');
    beginNextTurn(db, b);
  } else if (isWaiting(b, 'zoneStart')) {
    requireValue(mayEnd, 'To nie jest twoja tura.');
    requireValue(!isWaiting(b, 'zonePosition') && !isWaiting(b, 'concentration'), 'Najpierw odtwórz pozycje stref i rozlicz koncentrację.');
    beginStartZoneEvent(b, current);
  } else {
    b.fighters.forEach(f => { f.lastAbilityCheck = null; });
    requireSettled(b, ['concentration']);
    requireValue(mayEnd, 'To nie jest twoja tura.');
    requireValue(!b.pending || gm, 'Najpierw rozstrzygnij rozpoczęte działanie.');
    requireSettled(b, beforeNextTurn);
    if (dueZoneDamage(b, current).length) {
      beginZoneDamage(b, dueZoneDamage(b, current)[0], [current.id], true);
      log(b, `${current.name}: rozlicz strefę na koniec tury przed przejściem dalej.`);
    } else if (dueSpellDamage(b, current).length) {
      requireValue(!b.pending, 'Najpierw rozstrzygnij rozpoczęte działanie.');
      beginDelayedSpellDamage(b, current);
      log(b, `${current.name}: obrażenia opóźnione na koniec tury — rozlicz czar przed przejściem dalej.`);
    } else {
      turnEnds(b, current);
      endSpeciesTurn({ db, b, f: current, damage, log });
      endSpellTurn(b, current);
      endFighterTurn(current);
      current.moonlightStepAdvantage = false;
      b.pending = null;
      if (current.mockery && current.mockery.expiresRound <= b.round) current.mockery = null;
      if (current.rage && !current.rageProfile.persistent && b.round >= current.rage.expiresRound) { endRage(current); log(b, `${current.name}: Szał wygasł.`); }
      current.rageRecoveryOffered = false;
      if (!openLegendaryWindow(b, current)) beginNextTurn(db, b);
    }
  }
}
