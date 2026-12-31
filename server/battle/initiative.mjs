import { check as requireValue } from '../../shared/errors.mjs';
import { log } from '../battle-log.mjs';

// Equal initiative, SRD 5.2 "Ties": the players decide between characters, the GM
// between monsters and between a monster and a character. Each tie keeps the
// decisions still open; the first turn starts once there are none.

// Monsters that differ in nothing: every order of them is the same.
const alike = (a, b) => !a.characterId && !b.characterId && a.name === b.name && a.maxHp === b.maxHp && a.ac === b.ac
  && a.monsterStatBlockId === b.monsterStatBlockId && a.monsterInLair === b.monsterInLair;
const tiedAt = (b, initiative) => b.fighters.filter(f => f.initiative === initiative);

export function findTies(fighters) {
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

export function decideOrder({ b, gm, body, controls }) {
  requireValue(body.kind === 'initiative-order' && ['players', 'gm'].includes(body.decision), 'Najpierw ustalcie kolejność przy remisie inicjatywy.');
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
