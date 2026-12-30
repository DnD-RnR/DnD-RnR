import definitions from '../shared/statistics.json' with { type: 'json' };
import { check, ruleMessage } from '../shared/errors.mjs';
import { timedHpBonus } from '../shared/timed-effects.mjs';
import { inActiveCombat } from './active-battle.mjs';
import { firstAidOutsideCombat, storedKnockout } from './knockout.mjs';
import { awardInspiration, decideInspiration } from './inspiration.mjs';
import { resourceState, saveResources } from './spell-resources.mjs';

const labels = { maxHp: 'Maksimum PW', ...Object.fromEntries(definitions.abilities.map(({ id, label }) => [id, label])) };

// The sheet holds the lowered value, so every rule uses it at once. The missing
// amount is remembered with the resources until a Long Rest gives it back.
export const reductionsOf = state => Object.entries(state?.reductions ?? {}).map(([stat, amount]) => ({ stat, label: labels[stat], amount }));

function reduceValue(stats, state, stat, amount) {
  check(Object.hasOwn(labels, stat), 'Wybierz maksimum PW albo cechę.');
  const current = stats?.values?.[stat];
  check(current != null, `Najpierw uzupełnij w Statystykach: ${labels[stat]}.`);
  check(Number.isInteger(amount) && amount >= 1 && amount < current, `Podaj liczbę od 1 do ${current - 1}. Skutki spadku do 0 rozstrzyga MG.`);
  stats.values[stat] = current - amount;
  state.reductions = { ...state.reductions, [stat]: (state.reductions?.[stat] ?? 0) + amount };
  if (stat === 'maxHp' && stats.values.hp != null) stats.values.hp = Math.min(stats.values.hp, stats.values.maxHp + timedHpBonus(state.activeEffects ?? []));
}

// SRD 5.2.1, Long Rest: a lowered Hit Point maximum and ability scores return to normal.
export function restoreReductions(stats, state) {
  for (const { stat, amount } of reductionsOf(state)) if (stats?.values?.[stat] != null) stats.values[stat] += amount;
  delete state.reductions;
}

// A value the player types in counts as the new normal value.
export function forgetEditedReductions(db, characterId, before, after) {
  const state = resourceState(db, characterId, { persistDefault: false });
  const edited = Object.keys(state.reductions ?? {}).filter(stat => before?.[stat] !== after[stat]);
  if (!edited.length) return;
  for (const stat of edited) delete state.reductions[stat];
  if (!Object.keys(state.reductions).length) delete state.reductions;
  saveResources(db, characterId, state);
}

export function changeReductions(db, characterId, body) {
  const row = db.prepare('SELECT data FROM character_statistics WHERE character_id = ?').get(characterId);
  const stats = row && JSON.parse(row.data), state = resourceState(db, characterId);
  if (state.knockedOut && !storedKnockout(state, stats?.values?.hp)) delete state.knockedOut;
  let note;
  if (body.restore === true) {
    check(reductionsOf(state).length, 'Ta postać nie ma obniżonych wartości.');
    restoreReductions(stats, state);
    note = 'MG przywraca obniżone wartości';
  } else {
    reduceValue(stats, state, body.stat, body.amount);
    note = `${labels[body.stat]} niższe o ${body.amount} do długiego odpoczynku`;
  }
  db.prepare('UPDATE character_statistics SET data = ? WHERE character_id = ?').run(JSON.stringify(stats), characterId);
  saveResources(db, characterId, state);
  return { stats, state, note };
}

export function handleGmVitals(db, user, path, method, body, send) {
  const route = path.match(/^\/api\/games\/([1-9]\d*)\/vitals$/);
  if (!route) return false;
  const reply = (status, data) => { send(status, data); return true; };
  if (user.role !== 'gm' || !db.prepare('SELECT 1 FROM games WHERE id = ? AND gm_id = ?').get(Number(route[1]), user.id)) return reply(404, { error: 'Nie znaleziono gry.' });
  if (method !== 'POST') return reply(405, { error: 'Niedozwolona metoda.' });
  const member = Number.isSafeInteger(body.characterId) && db.prepare("SELECT 1 FROM game_members WHERE game_id = ? AND character_id = ? AND status = 'accepted'").get(Number(route[1]), body.characterId);
  if (!member) return reply(404, { error: 'Nie znaleziono postaci w tej grze.' });
  if (inActiveCombat(db, body.characterId)) return reply(409, { error: 'W trakcie walki zmień to na karcie postaci w panelu walki.' });
  if (body.version !== resourceState(db, body.characterId).version) return reply(409, { error: 'Karta zmieniła się. Odśwież drużynę i spróbuj ponownie.' });
  try {
    if (body.firstAidTotal != null) return reply(200, { conscious: firstAidOutsideCombat(db, body.characterId, body.firstAidTotal) });
    if (body.inspiration !== undefined) {
      return reply(200, { message: awardInspiration(db, body.characterId, body.inspiration) });
    }
    // For a player who is away: the GM gives the surplus to someone or lets it go.
    if (body.passInspirationTo !== undefined) return reply(200, { message: decideInspiration(db, body.characterId, { kind: 'pass-inspiration', targetId: body.passInspirationTo }) });
    changeReductions(db, body.characterId, body);
    return reply(200, { reductions: reductionsOf(resourceState(db, body.characterId)) });
  } catch (error) { return reply(409, { error: ruleMessage(error) }); }
}
