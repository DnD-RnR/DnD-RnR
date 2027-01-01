import { characterById } from './characters.mjs';
import { randomUUID } from 'node:crypto';
import { RuleError } from '../shared/errors.mjs';
import { characterTraits } from '../shared/character-traits.mjs';
import { activeBattleInGame } from './active-battle.mjs';
import { grantInspiration } from './inspiration.mjs';
import { gameSettings } from './game-settings.mjs';
import { removeItemQuantity } from './items.mjs';
import { openSong } from './musician.mjs';
import { longRestPlan, selectLongRestFood } from './rest-food.mjs';
import { canRest, spellRecovery, validRecoveryLevels } from './rest-recovery.mjs';
import { finishRest, passTime, resourceState, saveResources } from './spell-resources.mjs';

// SRD 5.2.1, Rules Glossary: Short Rest, Long Rest. The GM starts a rest, says
// how long it lasted before each interruption and finishes it. There is no world
// clock. A rest in progress lives in the resources of each resting character:
// { id, kind, hours, sessionId, sessionStartedAt, step, at, rested, since, interruptions, stopped }
// with the last times in minutes. The id and the step, which changes with every
// decision, make sure that nothing is granted twice.
const causes = {
  short: ['initiative', 'spell', 'damage'],
  long: ['initiative', 'spell', 'damage', 'exertion'],
};
const hour = 60;
const requiredMinutes = rest => (rest.hours + rest.interruptions) * hour;
const refuse = (status, error) => { throw Object.assign(new RuleError(error), { status }); };

// A rest ends with its session. An earlier release knows no rests in progress: a
// rest or a battle it recorded later makes the one left behind void.
export function restOf(db, characterId, state = resourceState(db, characterId, { persistDefault: false })) {
  const { rest } = state;
  if (!rest) return null;
  const session = db.prepare(`SELECT s.started_at AS startedAt, json_extract(b.data, '$.startedAt') AS battleAt FROM game_sessions s
    JOIN session_participants p ON p.session_id = s.id JOIN game_members m ON m.id = p.member_id
    LEFT JOIN session_battles b ON b.session_id = s.id
    WHERE s.id = ? AND s.ended_at IS NULL AND m.character_id = ? AND m.status = 'accepted'`).get(rest.sessionId, characterId);
  if (!session || session.startedAt !== rest.sessionStartedAt || state.lastRest > rest.at || !rest.stopped && session.battleAt > rest.at) return null;
  return rest;
}
export const isResting = (db, characterId, state) => { const rest = restOf(db, characterId, state); return Boolean(rest && !rest.stopped); };

// Someone who left the session during an earlier rest may still carry it.
function restInProgress(db, characterIds) {
  const entries = characterIds.flatMap(id => { const rest = restOf(db, id); return rest ? [{ id, rest }] : []; });
  const latest = entries.reduce((last, { rest }) => !last || rest.at > last.at ? rest : last, null);
  return latest && { id: latest.id, kind: latest.kind, step: latest.step, entries: entries.filter(({ rest }) => rest.id === latest.id) };
}

const stored = (db, id) => {
  const character = characterById(db, id);
  const row = db.prepare('SELECT data FROM character_statistics WHERE character_id = ?').get(id);
  const stats = row && JSON.parse(row.data);
  return { character, stats, eligible: canRest(stats?.values) };
};

export function restView(db, gameId, sessionId, characterIds) {
  const current = restInProgress(db, characterIds);
  const eaters = (current?.kind === 'long' ? current.entries.filter(({ rest }) => !rest.stopped).map(({ id }) => id) : characterIds)
    .filter(id => stored(db, id).eligible);
  return {
    plan: longRestPlan(db, sessionId, characterIds, gameSettings(db, gameId).rationsRequired, eaters),
    rest: current && { id: current.id, kind: current.kind, step: current.step, participants: current.entries.map(({ id, rest }) => ({
      characterId: id, name: stored(db, id).character.name, stopped: Boolean(rest.stopped), rested: rest.rested, since: rest.since,
      interruptions: rest.interruptions, required: requiredMinutes(rest) })) },
  };
}

function selectedRecoveries(db, body, allowed) {
  const recoveries = new Map();
  for (const kind of ['arcaneRecovery', 'naturalRecovery']) {
    const requested = body[kind];
    if (requested == null) continue;
    if (!allowed || typeof requested !== 'object' || Array.isArray(requested)) refuse(400, 'Odzyskiwanie wybranych miejsc na czary wymaga krótkiego odpoczynku.');
    for (const [key, levels] of Object.entries(requested)) {
      const id = Number(key), row = allowed.includes(id) && db.prepare('SELECT data FROM character_spell_resources WHERE character_id = ?').get(id);
      const recovery = row && spellRecovery(stored(db, id).character, JSON.parse(row.data), kind);
      if (!validRecoveryLevels(recovery, levels)) refuse(409, 'Wybrane miejsca na czary lub użycie zdolności są już niedostępne. Sprawdź wybór po odświeżeniu.');
      recoveries.set(id, { levels, flag: recovery.flag });
    }
  }
  return recoveries;
}

export function partyRest(db, gameId, body) {
  const session = db.prepare('SELECT id, started_at AS startedAt FROM game_sessions WHERE game_id = ? AND ended_at IS NULL').get(gameId);
  if (!session) refuse(409, 'Brak postaci w bieżącej sesji.');
  if (activeBattleInGame(db, gameId)) refuse(409, 'Odpoczynek nie jest dostępny w trakcie walki.');
  const characterIds = db.prepare(`SELECT m.character_id FROM game_members m JOIN session_participants p ON p.member_id = m.id
    WHERE m.game_id = ? AND p.session_id = ? AND m.status = 'accepted'`).all(gameId, session.id).map(row => row.character_id);
  if (!characterIds.length) refuse(409, 'Brak postaci w bieżącej sesji.');
  const current = restInProgress(db, characterIds);

  if (body.rest === 'time') {
    if (current) refuse(409, 'Trwa odpoczynek. Najpierw go zakończ, przerwij albo porzuć.');
    if (!Number.isInteger(body.seconds) || body.seconds < 1 || body.seconds > 31536000) refuse(400, 'Podaj poprawny czas w sekundach.');
    passTime(db, characterIds, body.seconds);
    return { advanced: characterIds.length };
  }
  if (body.rest === 'start') {
    if (!Object.hasOwn(causes, body.kind)) refuse(400, 'Wybierz rodzaj odpoczynku.');
    if (current) refuse(409, 'Odpoczynek już trwa. Odśwież widok.');
    const resting = characterIds.filter(id => stored(db, id).eligible);
    if (!resting.length) refuse(409, 'Do odpoczynku potrzeba co najmniej 1 PW.');
    if (body.kind === 'long' && body.intervalConfirmed !== true) refuse(400, 'Potwierdź, że od zakończenia poprzedniego długiego odpoczynku minęło co najmniej 16 godzin.');
    const id = randomUUID();
    for (const characterId of characterIds) {
      const state = resourceState(db, characterId);
      if (!resting.includes(characterId)) { if (!state.rest) continue; delete state.rest; }
      else {
        const { character, stats } = stored(db, characterId);
        // An elf in a trance finishes a Long Rest in 4 hours.
        const hours = body.kind === 'short' ? 1 : characterTraits(character, stats ?? {}).longRestHours ?? 8;
        state.rest = { id, kind: body.kind, hours, sessionId: session.id, sessionStartedAt: session.startedAt, step: 1,
        at: Math.max(Date.now(), state.lastRest ?? 0), rested: 0, since: 0, interruptions: 0 };
      }
      saveResources(db, characterId, state);
    }
    return { restId: id, step: 1, started: resting.length };
  }

  if (!current || body.restId !== current.id || body.step !== current.step) refuse(409, 'Ten odpoczynek już się zmienił lub zakończył. Sprawdź jego stan po odświeżeniu.');
  const { kind } = current, step = current.step + 1;
  const write = (id, change) => {
    const state = resourceState(db, id);
    change(state);
    if (state.rest) Object.assign(state.rest, { step, at: Math.max(Date.now(), state.lastRest ?? 0) });
    saveResources(db, id, state);
  };
  const chosen = (entries, error) => {
    const ids = Array.isArray(body.characterIds) ? [...new Set(body.characterIds)] : [];
    if (!ids.length || ids.some(id => !entries.some(entry => entry.id === id))) refuse(409, error);
    return entries.filter(entry => ids.includes(entry.id));
  };
  const active = current.entries.filter(({ rest }) => !rest.stopped);
  // A stopped Long Rest can be resumed only at once: it is lost when time passes.
  const goOn = (state, minutes) => {
    if (!minutes) return;
    if (state.rest.stopped) delete state.rest;
    else { state.rest.rested += minutes; state.rest.since += minutes; }
  };

  if (body.rest === 'abandon') {
    for (const { id } of current.entries) write(id, state => { delete state.rest; });
    return { abandoned: current.entries.length };
  }
  if (body.rest === 'resume') {
    const resumed = chosen(current.entries.filter(({ rest }) => rest.stopped), 'Wybierz postacie, które przerwały długi odpoczynek.');
    if (resumed.some(({ id }) => !stored(db, id).eligible)) refuse(409, 'Do odpoczynku potrzeba co najmniej 1 PW.');
    for (const { id } of current.entries) write(id, state => { if (resumed.some(entry => entry.id === id)) delete state.rest.stopped; });
    return { restId: current.id, step, resumed: resumed.length };
  }
  if (body.rest === 'interrupt') {
    const { minutes, cause } = body;
    const interrupted = chosen(active, 'Wybierz postacie, które teraz odpoczywają.');
    if (!causes[kind].includes(cause)) refuse(400, 'Wybierz przyczynę, która przerywa ten odpoczynek.');
    if (!Number.isInteger(minutes) || minutes < 0) refuse(400, 'Podaj pełne minuty odpoczynku przed przerwaniem.');
    if (interrupted.some(({ rest }) => rest.rested + minutes >= requiredMinutes(rest))) refuse(409, 'Po takim czasie odpoczynek był już ukończony. Zakończ go zamiast przerywać.');
    // An interrupted Short Rest gives nothing. A Long Rest gives the benefits of a
    // Short Rest after at least an hour of rest since its start or last interruption.
    const rewarded = interrupted.filter(({ id, rest }) => kind === 'long' && rest.since + minutes >= hour && stored(db, id).eligible).map(({ id }) => id);
    const recoveries = selectedRecoveries(db, body, rewarded);
    // Walking or other exertion interrupts a rest after a whole hour of it.
    const extra = cause === 'exertion' ? hour : 0;
    if (minutes + extra) passTime(db, characterIds, (minutes + extra) * 60);
    for (const id of rewarded) finishRest(db, id, 'short', recoveries.get(id));
    for (const { id } of current.entries) write(id, state => {
      const { rest } = state;
      if (!interrupted.some(entry => entry.id === id)) goOn(state, minutes + extra);
      else if (kind === 'short') delete state.rest;
      else Object.assign(rest, { rested: rest.rested + minutes, since: 0, interruptions: rest.interruptions + 1, stopped: true });
    });
    return { restId: current.id, step, interrupted: interrupted.length, restored: rewarded.length };
  }

  // Finishing, by default for everyone who rests now. The others rest on.
  if (!active.length) refuse(409, 'Nikt teraz nie odpoczywa. Wznów odpoczynek albo go porzuć.');
  const finishing = body.characterIds === undefined ? active : chosen(active, 'Wybierz postacie, które teraz odpoczywają.');
  const resting = finishing.filter(({ id }) => stored(db, id).eligible), ids = resting.map(({ id }) => id);
  if (!ids.length) refuse(409, 'Do odpoczynku potrzeba co najmniej 1 PW.');
  const recoveries = selectedRecoveries(db, body, kind === 'short' ? ids : null);
  const provisions = kind === 'long' ? selectLongRestFood(longRestPlan(db, session.id, characterIds, gameSettings(db, gameId).rationsRequired, ids), body) : null;
  if (provisions?.error) refuse(provisions.status, provisions.error);
  for (const { item, quantity } of provisions?.items ?? []) removeItemQuantity(db, item, quantity);
  const remaining = Math.max(0, ...resting.map(({ rest }) => requiredMinutes(rest) - rest.rested));
  if (remaining) passTime(db, characterIds, remaining * 60);
  for (const { id } of current.entries) write(id, state => { if (finishing.some(entry => entry.id === id)) delete state.rest; else goOn(state, remaining); });
  for (const id of ids) finishRest(db, id, kind, recoveries.get(id));
  // Resourceful. Only after everyone has finished is it known who still lacks inspiration.
  if (kind === 'long') grantInspiration(db, ids.filter(id => stored(db, id).character.species === 'Człowiek (Human)'), 'long-rest');
  for (const id of ids) {
    const { character, stats } = stored(db, id), state = resourceState(db, id);
    openSong(character, stats, state);
    if (state.songFor) saveResources(db, id, state);
  }
  return { restored: ids.length, ...(provisions?.consumedUnits !== undefined && { consumedUnits: provisions.consumedUnits }) };
}
