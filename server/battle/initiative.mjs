import { check as requireValue } from '../../shared/errors.mjs';
import { conditionCheckAdvantage, conditionCheckDisadvantage, invisibleBenefits, isIncapacitated } from '../../shared/conditions.mjs';
import { log } from '../battle-log.mjs';
import { isWaiting, requireAllowed } from './waiting.mjs';

// What happens between the initiative rolls and the first turn: first swaps of the
// Alert feat, then ties, because a swap can make one or break one.
// Initiative is a Dexterity check: one or two dice, for a fighter or for what is known from the sheet.
export function initiativeMode(f) {
  const advantage = Boolean(f.rageProfile?.feralInstinct || f.fighter?.athlete || conditionCheckAdvantage(f, 'dex') || invisibleBenefits(f));
  const disadvantage = Boolean(conditionCheckDisadvantage(f, 'dex') || isIncapacitated(f));
  return advantage === disadvantage ? null : advantage ? 'advantage' : 'disadvantage';
}
export const isOrdering = b => Boolean(b?.active) && (isWaiting(b, 'initiativeSwap') || isWaiting(b, 'initiative'));

// SRD 5.2, Alert, "Initiative Swap": right after the roll with one willing ally,
// if neither is incapacitated. A battle does not say whose side a creature is on,
// so allies are the other player characters.
const canSwap = f => Boolean(f?.characterId) && !(f.deathFailures >= 3) && !isIncapacitated(f);
export function findSwaps(fighters) {
  const able = fighters.filter(canSwap);
  return able.some(f => f.initiative !== able[0].initiative) ? able.filter(f => f.alert).map(f => ({ actorId: f.id })) : [];
}

function decideSwap({ b, gm, body, controls }) {
  requireValue(['propose', 'decline', 'accept', 'refuse'].includes(body.decision), 'Wybierz decyzję o zamianie inicjatywy.');
  const offer = b.initiativeSwaps.find(entry => entry.actorId === body.actorId);
  requireValue(offer, 'O zamianie inicjatywy tej postaci już zdecydowano.');
  const find = id => b.fighters.find(f => f.id === id), actor = find(offer.actorId);
  const by = gm ? ' Zapisuje MG.' : '';
  const finish = () => { b.initiativeSwaps = b.initiativeSwaps.filter(entry => entry !== offer); };
  const swap = target => {
    [actor.initiative, target.initiative] = [target.initiative, actor.initiative];
    finish();
    // Whoever asked or was asked about one of them did so with the old values.
    for (const other of b.initiativeSwaps) if ([actor.id, target.id].some(id => [other.actorId, other.targetId].includes(id))) delete other.targetId;
    log(b, `${actor.name} i ${target.name} zamieniają się inicjatywą (Alert).${by}`);
  };
  if (['propose', 'decline'].includes(body.decision)) {
    requireValue(gm || controls(actor), 'O zamianie decyduje gracz postaci z atutem Alert.');
    if (body.decision === 'decline') { finish(); log(b, `${actor.name} zostaje przy swojej inicjatywie.${by}`); return; }
    const target = find(body.targetId);
    requireValue(target !== actor && canSwap(target), 'Wybierz inną postać gracza, która nie jest obezwładniona.');
    requireValue(target.initiative !== actor.initiative, 'Ta postać ma taką samą inicjatywę.');
    if (controls(target)) swap(target); else offer.targetId = target.id;
    return;
  }
  const target = find(offer.targetId);
  requireValue(target, 'Nie ma propozycji zamiany.');
  requireValue(gm || controls(target), `Na zamianę musi zgodzić się gracz postaci ${target.name}.`);
  if (body.decision === 'accept') swap(target);
  else { delete offer.targetId; log(b, `${target.name} nie zgadza się na zamianę inicjatywy.${by}`); }
}

// Equal initiative, SRD 5.2 "Ties": the players decide between characters, the GM
// between monsters and between a monster and a character. Each tie keeps the
// decisions still open; the first turn starts once there are none.

// Monsters that differ in nothing: every order of them is the same.
const alike = (a, b) => !a.characterId && !b.characterId && a.name === b.name && a.maxHp === b.maxHp && a.ac === b.ac
  && a.monsterStatBlockId === b.monsterStatBlockId && a.monsterInLair === b.monsterInLair;
const tiedAt = (b, initiative) => b.fighters.filter(f => f.initiative === initiative);

function findTies(fighters) {
  return [...new Set(fighters.map(f => f.initiative))].flatMap(initiative => {
    const tied = fighters.filter(f => f.initiative === initiative);
    const players = tied.filter(f => f.characterId).length > 1;
    const gm = tied.some(f => !f.characterId) && !tied.every(f => alike(f, tied[0]));
    return tied.length > 1 && (players || gm) ? [{ initiative, players, gm }] : [];
  });
}

// A player learns only about ties between characters: anything more would give
// away the initiative of a monster. An empty list means that the GM decides.
export const visibleTies = (ties, gm) => gm ? ties : ties?.filter(tie => tie.players).map(({ initiative }) => ({ initiative, players: true }));

function decideTie({ b, gm, body, controls }) {
  requireValue(['players', 'gm'].includes(body.decision), 'Wybierz, czyją kolejność ustalasz.');
  const byPlayers = body.decision === 'players';
  const tie = b.initiativeTies.find(entry => entry.initiative === body.initiative && entry[body.decision]);
  requireValue(byPlayers || gm, 'Kolejność potworów ustala MG.');
  requireValue(tie, 'Ta kolejność jest już ustalona.');
  const tied = tiedAt(b, tie.initiative), deciding = tied.filter(f => !byPlayers || f.characterId);
  requireValue(!byPlayers || gm || deciding.some(controls), 'Kolejność ustalają gracze, których postacie mają równą inicjatywę.');
  const order = Array.isArray(body.order) ? body.order.map(id => deciding.find(f => f.id === id)) : [];
  requireValue(order.length === deciding.length && order.every(Boolean) && new Set(order).size === order.length, 'Ustaw kolejność wszystkich uczestników z remisem.');
  if (!byPlayers) {
    const characters = list => list.filter(f => f.characterId).map(f => f.id).join();
    requireValue(characters(order) === characters(tied), 'Kolejność postaci ustalają gracze.');
  }
  // Those who are not being ordered keep their places.
  const next = [...order];
  b.fighters = b.fighters.map(f => deciding.includes(f) ? next.shift() : f);
  tie[body.decision] = false;
  b.initiativeTies = b.initiativeTies.filter(entry => entry.players || entry.gm);
  if (byPlayers) log(b, `${gm ? 'MG zapisuje kolejność graczy' : 'Gracze ustalają kolejność'} przy remisie inicjatywy: ${order.map(f => f.name).join(', ')}.`);
  else log(b, 'MG ustala kolejność przy remisie inicjatywy.');
}

function sortFighters(b) {
  delete b.initiativeSwaps;
  b.fighters.sort((x, y) => y.initiative - x.initiative);
  b.initiativeTies = findTies(b.fighters);
}
export function beginOrdering(b) {
  // Sorted from the beginning: an earlier release would start such a battle at once.
  sortFighters(b);
  const swaps = findSwaps(b.fighters);
  if (swaps.length) { delete b.initiativeTies; b.initiativeSwaps = swaps; }
}
export function decideOrder({ b, gm, body, controls }) {
  requireAllowed(b, ['initiativeSwap', 'initiative'], body);
  if (!isWaiting(b, 'initiativeSwap')) return decideTie({ b, gm, body, controls });
  decideSwap({ b, gm, body, controls });
  if (!isWaiting(b, 'initiativeSwap')) sortFighters(b);
}

// The order of the list would tell the players how a swap turns out against the
// monsters, so they get it only once nobody can swap any more.
export const visibleFighters = (b, gm) => gm || !isWaiting(b, 'initiativeSwap') ? b.fighters
  : [...b.fighters].sort((x, y) => Number(!x.characterId) - Number(!y.characterId) || (x.characterId ? 0 : x.id < y.id ? -1 : 1));
