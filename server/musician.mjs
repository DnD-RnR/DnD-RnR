import { check } from '../shared/errors.mjs';
import { characterTraits } from '../shared/character-traits.mjs';
import { conditionsOf, isIncapacitated } from '../shared/conditions.mjs';
import { instruments } from '../shared/instruments.mjs';
import { proficiencyBonus, resourceState, saveResources } from './spell-resources.mjs';

// Player's Handbook 2024, Musician: on finishing a Short or Long Rest, a song on
// an instrument the character is proficient with gives Heroic Inspiration to as
// many allies who hear it as the Proficiency Bonus. One song for one rest: the
// chance names the rest it comes from and ends with it.
const isMusician = (character, stats) => Boolean(stats) && characterTraits(character, stats).feats.includes('Musician');
const songOpen = state => state.songFor != null && state.songFor === state.lastRest;
const inspired = (state, character) => state.heroicInspirationAvailable ?? character.species === 'Człowiek (Human)';

export function openSong(character, stats, state) {
  if (isMusician(character, stats)) state.songFor = state.lastRest;
}

// SRD 5.2.1, Heroic Inspiration: one gained by a character who already has it is
// lost unless given at once to a player character who lacks it.
export function longRestInspiration(character, state) {
  if (character.species !== 'Człowiek (Human)') return;
  if (inspired(state, character)) state.spareInspiration = true;
  state.heroicInspirationAvailable = true;
}
export const closeRestOffers = state => {
  const open = Boolean(state.songFor || state.spareInspiration);
  delete state.songFor; delete state.spareInspiration;
  return open;
};
export const spareInspirationView = (db, character, state) => state.spareInspiration
  ? { allies: allies(db, character.id).map(({ id, name, inspired }) => ({ id, name, reason: inspired ? 'ma już inspirację' : null })) } : null;
export function passInspiration(db, character, state, targetId) {
  check(state.spareInspiration, 'Nadmiarową inspirację oddasz tylko zaraz po długim odpoczynku.');
  const ally = spareInspirationView(db, character, state).allies.find(entry => entry.id === targetId);
  check(ally, 'Wybierz postać z tej samej sesji.');
  check(!ally.reason, `${ally.name}: ${ally.reason}.`);
  inspire(db, ally.id);
  delete state.spareInspiration;
  return ally.name;
}
// The GM awards Heroic Inspiration, or takes back one recorded by mistake.
export function awardInspiration(db, character, available) {
  const state = resourceState(db, character.id);
  check(typeof available === 'boolean' && inspired(state, character) !== available, available ? 'Ta postać ma już heroiczną inspirację.' : 'Ta postać nie ma heroicznej inspiracji.');
  state.heroicInspirationAvailable = available;
  saveResources(db, character.id, state);
}
function inspire(db, id) {
  const ally = resourceState(db, id);
  ally.heroicInspirationAvailable = true;
  saveResources(db, id, ally);
}

function subject(db, id, state) {
  const row = db.prepare('SELECT data FROM character_statistics WHERE character_id = ?').get(id);
  const { hp, deathFailures } = row ? JSON.parse(row.data).values : {};
  return { hp: hp ?? undefined, dead: deathFailures >= 3, knockedOut: state.knockedOut, conditionSources: state.conditionSources, manualConditions: state.manualConditions, timedEffects: state.activeEffects };
}

function allies(db, id) {
  return db.prepare(`SELECT c.* FROM session_participants own JOIN game_members me ON me.id = own.member_id
    JOIN game_sessions s ON s.id = own.session_id AND s.ended_at IS NULL
    JOIN session_participants p ON p.session_id = s.id JOIN game_members m ON m.id = p.member_id AND m.status = 'accepted'
    JOIN characters c ON c.id = m.character_id WHERE me.character_id = ? AND me.status = 'accepted' AND c.id <> ? ORDER BY c.name, c.id`).all(id, id)
    .map(character => {
      const state = resourceState(db, character.id, { persistDefault: false }), listener = subject(db, character.id, state), conditions = conditionsOf(listener);
      const reason = listener.hp === 0 || listener.dead || ['unconscious', 'petrified', 'deafened'].some(condition => conditions.has(condition)) ? 'nie słyszy pieśni'
        : inspired(state, character) ? 'ma już inspirację' : null;
      return { id: character.id, name: character.name, reason, inspired: inspired(state, character) };
    });
}

export function songView(db, character, stats, state) {
  if (!isMusician(character, stats)) return null;
  if (!songOpen(state)) return { open: false };
  const { tools } = characterTraits(character, stats);
  const items = db.prepare(`SELECT i.name, COALESCE(i.source_id, c.source_id) AS sourceId FROM character_items i
    LEFT JOIN item_catalog c ON c.id = i.catalog_item_id WHERE i.character_id = ?`).all(character.id);
  return { open: true, limit: proficiencyBonus(character.level), allies: allies(db, character.id).map(({ id, name, reason }) => ({ id, name, reason })),
    instruments: instruments.filter(({ name }) => tools.includes(name)).map(({ id, name, label }) => ({ id, label,
      owned: items.some(item => item.sourceId === id || [name, label].includes(item.name)) })) };
}

export function playSong(db, character, stats, state, { instrument, targetIds }) {
  const song = songView(db, character, stats, state);
  check(song, 'Pieśń wymaga atutu Musician.');
  check(song.open, 'Pieśń zagrasz raz, zaraz po ukończonym krótkim lub długim odpoczynku.');
  const musician = subject(db, character.id, state);
  check(musician.hp !== 0 && !musician.dead && !isIncapacitated(musician), 'Postać nie może teraz grać.');
  const chosen = song.instruments.find(entry => entry.id === instrument);
  check(chosen, 'Wybierz instrument, w którym postać ma biegłość.');
  check(chosen.owned, `Nie masz w ekwipunku: ${chosen.label}.`);
  check(Array.isArray(targetIds) && targetIds.length > 0 && new Set(targetIds).size === targetIds.length, 'Wybierz sojuszników, którzy słyszą pieśń.');
  check(targetIds.length <= song.limit, `Pieśń inspiruje najwyżej tylu sojuszników, ile wynosi premia z biegłości: ${song.limit}.`);
  const inspiredAllies = targetIds.map(id => song.allies.find(ally => ally.id === id));
  check(inspiredAllies.every(Boolean), 'Wybierz sojuszników z tej samej sesji.');
  for (const { name, reason } of inspiredAllies) check(!reason, `${name}: ${reason}.`);
  for (const { id } of inspiredAllies) inspire(db, id);
  delete state.songFor;
  return inspiredAllies.map(({ name }) => name);
}
