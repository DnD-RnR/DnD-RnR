import { check as requireValue } from '../../shared/errors.mjs';
import { restoreInitiativeInspiration } from '../bard.mjs';
import { endSpeciesTurn, bindSpecies } from '../species.mjs';
import { bindConditionSources } from '../source-conditions.mjs';
import { battleMonsterCatalog } from '../monsters.mjs';
import { exhaustionPenalty } from '../../shared/conditions.mjs';
import { strongestEffects } from '../../shared/timed-effects.mjs';
import { bindTimedEffects } from '../timed-effects.mjs';
import { endSpellTurn, startSpellTurn } from '../spell-conditions.mjs';
import { restoreEvergreen, wildShapeUses } from '../druid.mjs';
import { startFighterTurn, endFighterTurn, clearMasterySource } from '../fighter.mjs';
import { endRage } from '../barbarian.mjs';
import { closeOffers } from '../inspiration.mjs';
import { isResting } from '../rests.mjs';
import { randomUUID } from 'node:crypto';
import { openLegendaryWindow } from '../monster-usage.mjs';
import { resourceState, saveResources } from '../spell-resources.mjs';
import { beginDelayedSpellDamage, dueSpellDamage } from '../delayed-spells.mjs';
import { dueStartZoneEvents, beginStartZoneEvent, beginZoneDamage, dueZoneDamage, restoreSpellZones, zoneMovementDue } from '../spell-zones.mjs';
import { restoreRepeatSpells } from '../repeat-spells.mjs';
import { log } from '../battle-log.mjs';
import { applyMonsterDefenses } from '../damage-defenses.mjs';
import { int, fresh, characterFighter, persistVitals } from './fighters.mjs';
import { damage } from './damage.mjs';

const clearProtection = (b, protectorId) => b.fighters.forEach(f => {
  if (Array.isArray(f.protectedBy)) {
    f.protectedBy = f.protectedBy.filter(id => id !== protectorId);
    f.attackDisadvantage = f.protectedBy.length > 0;
  }
});
export function removeDeadMonsters(b) {
  const previous = b.fighters;
  const dead = previous.filter(f => !f.characterId && f.hp <= 0);
  if (!dead.length) return;
  const oldTurn = b.turn, current = previous[oldTurn];
  b.defeatedMonsters = [...(b.defeatedMonsters ?? []), ...dead.map(f => ({ id: f.id, name: f.name, damageTaken: f.damageTaken ?? Math.max(0, f.maxHp - f.hp), overkillDamage: f.overkillDamage ?? 0, lastDamage: f.lastDamage ?? null }))];
  for (const f of dead) log(b, `${f.name} umiera i opuszcza pole bitwy.`);
  b.fighters = previous.filter(f => f.characterId || f.hp > 0);
  if (b.pending && dead.some(f => f.id === b.pending.actorId || f.id === b.pending.targetId)) b.pending = null;
  if (!b.fighters.length) { b.active = false; b.turn = 0; log(b, 'Walka zakończona: brak uczestników na polu bitwy.'); return; }
  const currentIndex = b.fighters.findIndex(f => f.id === current.id);
  if (currentIndex >= 0) { b.turn = currentIndex; return; }
  // If the current monster died, start the next surviving participant's turn.
  let nextIndex = (oldTurn + 1) % previous.length;
  while (!b.fighters.some(f => f.id === previous[nextIndex].id)) nextIndex = (nextIndex + 1) % previous.length;
  if (nextIndex <= oldTurn) b.round++;
  b.turn = b.fighters.findIndex(f => f.id === previous[nextIndex].id);
  b.slotCasters = [];
  fresh(b.fighters[b.turn]);
  log(b, `Runda ${b.round}: tura ${b.fighters[b.turn].name}.`);
}

// Only on the GM's explicit decision: the battle ends without the remaining
// rolls and damage, so nothing can keep a session open forever.
export function discardUnresolved(b) {
  Object.assign(b, { pending: null, suspendedAction: null, legendaryWindow: null, retaliations: [], retaliationSuspended: null, delayedSpellDamage: [] });
  delete b.weaponAfterAttack;
  for (const zone of b.spellZones ?? []) zone.fires = [];
  for (const f of b.fighters) {
    Object.assign(f, { falling: false, fallLiquid: false, concentrationDC: null, concentrationChecks: [], relentlessRagePending: null });
    f.spellConditions = (f.spellConditions ?? []).filter(e => e.kind !== 'heated-metal');
  }
}

function beginNextTurn(db, b) {
  b.legendaryWindow = null;
  b.slotCasters = [];
  // The choice between two pools is open until the end of the character's own turn.
  delete b.fighters[b.turn].tempHpChoice;
  if (++b.turn === b.fighters.length) { b.turn = 0; b.round++; }
  const next = b.fighters[b.turn];
  startSpellTurn(b, next);
  clearProtection(b, next.id);
  clearMasterySource(b, next);
  startFighterTurn(db, b, next, persistVitals, log);
  fresh(next);
  log(b, `Runda ${b.round}: tura ${next.name}.`);
}

export function startBattle({ db, user, gm, gameId, sessionId, body, previous, reactionsEnabled }) {
  requireValue(gm && !previous?.active, 'Tylko GM może rozpocząć nową walkę, gdy inna nie trwa.');
  requireValue(Array.isArray(body.fighters) && body.fighters.length >= 2 && body.fighters.length <= 50, 'Wybierz od 2 do 50 uczestników.');
  const seen = new Set();
  const monsterStatBlocks = {};
  const findMonster = battleMonsterCatalog(db, user.id, gameId);
  requireValue(body.fighters.every(entry => entry && typeof entry === 'object' && (!entry.memberId || Number.isSafeInteger(entry.memberId))), 'Niepoprawna lista uczestników.');
  const fighters = body.fighters.map(entry => {
    if (entry.initiativeRoll == null) requireValue(int(entry.initiative, -99, 99), 'Podaj inicjatywę każdego uczestnika.');
    let f;
    let initiativeModifier = 0;
    if (entry.memberId) {
      requireValue(!seen.has(entry.memberId), 'Postać może wystąpić w walce tylko raz.'); seen.add(entry.memberId);
      const character = characterFighter(db, sessionId, entry.memberId);
      f = character.fighter;
      requireValue(!isResting(db, f.characterId), 'Drużyna odpoczywa, a rzut na inicjatywę to przerywa. Wróć do gry i oznacz przerwanie odpoczynku tych postaci.');
      initiativeModifier = character.initiativeModifier;
    } else {
      const m = findMonster(entry.enemyId, entry.enemySource);
      requireValue(m, 'Nie znaleziono potwora w bestiariuszu ani katalogu GM.');
      f = fresh({ id: randomUUID(), name: m.name, hp: m.hp, maxHp: m.hp, tempHp: 0, ac: m.ac, speed: m.speed, saves: m.saves, notes: m.notes, attacks: [], maxAttacks: 1, deathSuccesses: 0, deathFailures: 0 });
      if (m.statBlock) {
        const statBlockId = entry.enemySource === 'srd' ? `srd:${m.id}` : m.id;
        monsterStatBlocks[statBlockId] ??= m.statBlock;
        f.monsterStatBlockId = statBlockId;
        applyMonsterDefenses(f, m.statBlock);
        f.monsterInLair = entry.inLair === true;
        initiativeModifier = m.statBlock.initiativeModifier ?? 0;
      }
    }
    if (entry.initiativeRoll != null) {
      const advantage = f.rageProfile?.feralInstinct || f.fighter?.athlete;
      requireValue(int(entry.initiativeRoll, 1, 20), 'Podaj wynik k20 inicjatywy od 1 do 20.');
      requireValue(!advantage || int(entry.initiativeRoll2, 1, 20), 'Przy ułatwieniu inicjatywy podaj wyniki obu k20.');
      requireValue(initiativeModifier != null, `Uzupełnij Zręczność postaci ${f.name} na karcie postaci.`);
      const roll = advantage ? Math.max(entry.initiativeRoll, entry.initiativeRoll2) : entry.initiativeRoll;
      return { ...f, initiative: roll + initiativeModifier - exhaustionPenalty(f) };
    }
    return { ...f, initiative: entry.initiative };
  }).sort((a, b) => b.initiative - a.initiative);
  const battle = { sessionId, startedAt: Date.now(), version: previous?.version ?? 0, active: true, round: 1, turn: 0, fighters, pending: null, log: ['Walka rozpoczęta.'], reactionsEnabled };
  if (Object.keys(monsterStatBlocks).length) battle.monsterStatBlocks = monsterStatBlocks;
  for (const f of battle.fighters.filter(f => f.characterId)) { const state = resourceState(db, f.characterId); state.epicFateUsed = false; delete state.hitDiceOpen; delete state.fastCraftOpen; closeOffers(state); restoreInitiativeInspiration(f, state);
    const character = db.prepare('SELECT class, level, subclass FROM characters WHERE id = ?').get(f.characterId);
    restoreEvergreen(character, state);
    f.wildShapeUses = wildShapeUses(character, state);
    saveResources(db, f.characterId, state); }
  startFighterTurn(db, battle, battle.fighters[battle.turn], persistVitals, log);
  bindSpecies(db, battle);
  bindConditionSources(battle);
  bindTimedEffects(db, battle);
  restoreSpellZones(db, battle);
  restoreRepeatSpells(db, battle);
  return battle;
}

export function endBattle(b, gm) {
  requireValue(!b.fighters.some(f => f.falling), 'Rozlicz lądowanie lub zatrzymaj spadanie przed zakończeniem walki.');
  requireValue(b.pending?.kind !== 'casting', 'Najpierw rozstrzygnij rzucany czar.');
  requireValue(!b.spellZones?.some(z => z.fires?.some(f => !f.expired)), 'Rozlicz wypalanie płonących fragmentów Web albo koniec czaru przed zakończeniem walki.');
  requireValue(gm, 'Tylko GM może zakończyć walkę.');
  requireValue(!b.fighters.some(f => f.spellConditions?.some(e => e.kind === 'heated-metal')), 'Dokończ krótki skutek Heat Metal do początku następnej tury rzucającego.');
  requireValue(b.pending?.stage !== 'heat-save', 'Najpierw rozlicz CON po Heat Metal.');
  requireValue(!b.pending?.reactive && !b.retaliations?.length && !b.retaliationSuspended, 'Najpierw rozlicz automatyczne obrażenia osłon.');
  requireValue(!b.pending?.zoneId, 'Najpierw rozlicz działanie strefy.');
  requireValue(!(b.delayedSpellDamage ?? []).length, 'Dokończ tury celów i rozlicz obrażenia opóźnione przed zakończeniem walki.');
  requireValue(!b.fighters.some(f => f.concentrationDC), 'Najpierw rozstrzygnij rzuty koncentracji.');
  b.active = false;
  b.pending = null;
  b.suspendedAction = null;
  log(b, 'GM zakończył walkę.');
}

export function nextTurn({ db, b, gm, user, activeMember }) {
  const sessionId = b.sessionId, current = b.fighters[b.turn];
  if (b.legendaryWindow) {
    requireValue(gm && !b.pending && !b.fighters.some(f => f.concentrationDC), 'MG musi rozstrzygnąć akcje legendarne przed następną turą.');
    beginNextTurn(db, b);
  }
  else if (dueStartZoneEvents(b, current).length) {
    requireValue(gm || current.ownerId === user.id && activeMember(db, sessionId, current), 'To nie jest twoja tura.');
    requireValue(!zoneMovementDue(b) && !b.fighters.some(f => f.concentrationDC), 'Najpierw odtwórz pozycje stref i rozlicz koncentrację.');
    beginStartZoneEvent(b, current);
  }
  else {
    requireValue(b.pending?.kind !== 'casting', 'Najpierw rozstrzygnij rzucany czar.');
    b.fighters.forEach(f => { f.lastAbilityCheck = null; });
    requireValue(!b.fighters.some(f => f.concentrationDC), 'Najpierw rozstrzygnij rzuty koncentracji.');
    requireValue(gm || (current.ownerId === user.id && activeMember(db, sessionId, current)), 'To nie jest twoja tura.');
    requireValue(!b.pending || gm, 'Najpierw rozstrzygnij rozpoczęte działanie.');
    requireValue(!b.pending?.delayedDamageId, 'Najpierw rozlicz obrażenia opóźnione.');
    requireValue(b.pending?.stage !== 'heat-save', 'Najpierw rozlicz CON po Heat Metal.'); requireValue(!b.pending?.reactive && !b.retaliations?.length && !b.retaliationSuspended, 'Najpierw rozlicz automatyczne obrażenia osłon.'); requireValue(!b.pending?.zoneId, 'Najpierw rozlicz działanie strefy.');
    requireValue(!zoneMovementDue(b), 'MG musi odtworzyć położenie stref lub potwierdzić przesunięcie chmury na początku tury.');
    requireValue(!(current.barbarianFears ?? []).some(e => e.lastSave !== `${b.round}:${b.turn}`), 'Powtórz rzuty przeciw Intimidating Presence przed końcem tury.');
    requireValue(!(current.spellConditions ?? []).some(e => e.concentrationKey && e.lastSaveRound !== b.round), 'Powtórz rzuty obronne na koniec tury.');
    requireValue(!strongestEffects(current.timedEffects).some(e => e.modifiers.repeatSave && e.lastSaveRound !== b.round), 'Powtórz rzuty obronne na koniec tury.');
    if (dueZoneDamage(b, current).length) {
      beginZoneDamage(b, dueZoneDamage(b, current)[0], [current.id], true);
      log(b, `${current.name}: rozlicz strefę na koniec tury przed przejściem dalej.`);
    } else if (dueSpellDamage(b, current).length) {
      requireValue(!b.pending, 'Najpierw rozstrzygnij rozpoczęte działanie.');
      beginDelayedSpellDamage(b, current);
      log(b, `${current.name}: obrażenia opóźnione na koniec tury — rozlicz czar przed przejściem dalej.`);
    } else {
      endSpeciesTurn({ db, b, f: current, damage, log });
      endSpellTurn(b, current);
      endFighterTurn(current);
      current.moonlightStepAdvantage = false;
      b.pending = null;
      b.suspendedAction = null;
      if (current.mockery && current.mockery.expiresRound <= b.round) current.mockery = null;
      if (current.rage && !current.rageProfile.persistent && b.round >= current.rage.expiresRound) { endRage(current); log(b, `${current.name}: Szał wygasł.`); }
      current.rageRecoveryOffered = false;
      if (!openLegendaryWindow(b, current)) beginNextTurn(db, b);
    }
  }
}
