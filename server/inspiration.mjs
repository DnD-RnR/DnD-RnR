import { characterById } from './characters.mjs';
import { check } from '../shared/errors.mjs';
import { characterTraits } from '../shared/character-traits.mjs';
import { conditionsOf } from '../shared/conditions.mjs';
import { resourceState, saveResources } from './spell-resources.mjs';

// SRD 5.2.1, Heroic Inspiration. A character never has more than one. Whatever the
// source, one gained by a character who already has it is lost unless given at once
// to a player character of the group who lacks it. Every source goes through
// grantInspiration, which turns such a surplus into an offer:
// { source, receivers, sessionId, sessionStartedAt, lastRest, at }.
// The receivers are those who lacked inspiration at that moment, so an offer cannot
// be kept as a second inspiration for someone who spends theirs later.
export const hasInspiration = (state, character) => Boolean(state.heroicInspirationAvailable ?? character.species === 'Człowiek (Human)');
const read = (db, id) => resourceState(db, id, { persistDefault: false });
const characterOf = characterById;
const statsOf = (db, id) => { const row = db.prepare('SELECT data FROM character_statistics WHERE character_id = ?').get(id); return row && JSON.parse(row.data); };
const hasFeat = (db, id, feat) => { const stats = statsOf(db, id); return Boolean(stats) && characterTraits(characterOf(db, id), stats).feats.includes(feat); };

const sessionOf = (db, id) => db.prepare(`SELECT s.id, s.started_at AS startedAt, json_extract(b.data, '$.startedAt') AS battleAt FROM game_sessions s
  JOIN session_participants p ON p.session_id = s.id JOIN game_members m ON m.id = p.member_id LEFT JOIN session_battles b ON b.session_id = s.id
  WHERE m.character_id = ? AND m.status = 'accepted' AND s.ended_at IS NULL`).get(id);

export function creature(db, id, state) {
  const { hp, deathFailures } = statsOf(db, id)?.values ?? {};
  return { hp: hp ?? undefined, dead: deathFailures >= 3, knockedOut: state.knockedOut, conditionSources: state.conditionSources, manualConditions: state.manualConditions, timedEffects: state.activeEffects };
}

// The other player characters of the session. `lacking` are the conditions that
// keep someone from hearing a song or seeing the caster.
export function groupOf(db, id, lacking = [], reason = null) {
  const session = sessionOf(db, id);
  if (!session) return [];
  return db.prepare(`SELECT c.* FROM session_participants p JOIN game_members m ON m.id = p.member_id AND m.status = 'accepted'
    JOIN characters c ON c.id = m.character_id WHERE p.session_id = ? AND c.id <> ? ORDER BY c.name, c.id`).all(session.id, id).map(character => {
    const state = read(db, character.id), body = creature(db, character.id, state), conditions = conditionsOf(body);
    const unaware = body.dead || lacking.length && (body.hp === 0 || lacking.some(condition => conditions.has(condition)));
    return { id: character.id, name: character.name, dead: body.dead, inspired: hasInspiration(state, character), offer: Boolean(openOffer(db, character.id, state)), reason: unaware ? reason : null };
  });
}

function openOffer(db, id, state) {
  const offer = state.spareInspiration;
  if (!offer?.receivers) return null;
  const session = sessionOf(db, id);
  return session?.id === offer.sessionId && session.startedAt === offer.sessionStartedAt && (state.lastRest ?? null) === offer.lastRest && !(session.battleAt > offer.at) ? offer : null;
}

// What the owner and the GM see. An offer nobody can take any more is lost.
export function spareInspirationView(db, id, state = read(db, id)) {
  const offer = openOffer(db, id, state);
  if (!offer) return null;
  const allies = groupOf(db, id).filter(ally => offer.receivers.includes(ally.id) && !ally.inspired && !ally.dead).map(({ id, name }) => ({ id, name }));
  return allies.length ? { source: offer.source, allies } : null;
}

// Several characters at once: first everyone who lacks inspiration gets it, and
// only then is it known who can still take the surplus.
export function grantInspiration(db, ids, source) {
  const characters = ids.map(id => characterOf(db, id)), surplus = [];
  for (const character of characters) {
    const state = resourceState(db, character.id);
    if (hasInspiration(state, character)) { surplus.push(character.id); continue; }
    state.heroicInspirationAvailable = true;
    saveResources(db, character.id, state);
  }
  return characters.map(({ id, name }) => {
    if (!surplus.includes(id)) return { id, name, outcome: 'gained' };
    const state = resourceState(db, id), session = sessionOf(db, id);
    const receivers = groupOf(db, id).filter(ally => !ally.inspired && !ally.dead).map(ally => ally.id);
    if (!receivers.length || spareInspirationView(db, id, state)) return { id, name, outcome: 'lost' };
    state.heroicInspirationAvailable = true;
    state.spareInspiration = { source, receivers, sessionId: session.id, sessionStartedAt: session.startedAt, lastRest: state.lastRest ?? null, at: Date.now() };
    saveResources(db, id, state);
    return { id, name, outcome: 'offer' };
  });
}
const outcomes = { gained: 'zyskuje heroiczną inspirację', offer: 'ma już inspirację i może oddać nową', lost: 'ma już inspirację, nowa przepada' };
export const describeGrants = grants => grants.map(({ name, outcome }) => `${name} ${outcomes[outcome]}.`).join(' ');

// Everything that must be used at once ends with a battle, passing time or a rest.
export function closeOffers(state) {
  const open = Boolean(state.songFor || state.spareInspiration || state.inspiringMagicOpen);
  delete state.songFor; delete state.spareInspiration; delete state.inspiringMagicOpen;
  return open;
}

// The GM awards Heroic Inspiration, or takes back one recorded by mistake.
export function awardInspiration(db, id, available) {
  check(typeof available === 'boolean', 'Wybierz przyznanie albo cofnięcie inspiracji.');
  const character = characterOf(db, id), state = resourceState(db, id), has = hasInspiration(state, character);
  if (available) {
    if (has) {
      check(!spareInspirationView(db, id, state), 'Ta postać ma już inspirację do oddania. Najpierw trzeba ją rozstrzygnąć.');
      check(groupOf(db, id).some(ally => !ally.inspired && !ally.dead), 'Ta postać ma już inspirację, a nikt w sesji nie może przejąć nowej.');
    }
    return describeGrants(grantInspiration(db, [id], 'gm'));
  }
  check(has, 'Ta postać nie ma heroicznej inspiracji.');
  state.heroicInspirationAvailable = false;
  saveResources(db, id, state);
  return `${character.name}: MG cofa heroiczną inspirację.`;
}

// Arcane Artist and Arcane Undertaker work once per Long Rest. The use names the
// Long Rest it belongs to, so any later one, whoever records it, renews it.
const usedSince = (state, key) => state[key] != null && state[key] === (state.lastLongRest ?? 0);
const markUsed = (state, key) => { state[key] = state.lastLongRest ?? 0; };

// Arcane Artist, Inspiring Magic: open right after casting an Illusion spell.
export function noteIllusion(character, stats, state, spell) {
  if (spell.school !== 'Illusion' || usedSince(state, 'inspiringMagicUsed') || !characterTraits(character, stats).feats.includes('Arcane Artist')) return false;
  state.inspiringMagicOpen = true;
  return true;
}
export const inspiringMagicView = (db, id, state) => state.inspiringMagicOpen && !usedSince(state, 'inspiringMagicUsed')
  ? { allies: groupOf(db, id, ['blinded', 'unconscious', 'petrified'], 'nie widzi rzucającego').map(({ id, name, reason, inspired }) => ({ id, name, reason, inspired })) } : null;

// Arcane Undertaker, Understanding of Death: the Help action to stabilize.
export const understandingOfDeathReady = (db, id, state = read(db, id), feats = null) => !usedSince(state, 'understandingUsed') && knowledgeFromTheDead(db, id, feats);
// The feats spare another reading of the sheet where the caller knows them.
export const knowledgeFromTheDead = (db, id, feats = null) => feats ? feats.includes('Arcane Undertaker') : hasFeat(db, id, 'Arcane Undertaker');
export function understandingOfDeath(db, id) {
  if (!understandingOfDeathReady(db, id)) return null;
  const state = resourceState(db, id);
  markUsed(state, 'understandingUsed');
  saveResources(db, id, state);
  return describeGrants(grantInspiration(db, [id], 'understanding-of-death'));
}

// Decisions of the player, or of the GM for them. Returns the sentence for the log.
export const inspirationKinds = ['pass-inspiration', 'inspiring-magic'];
export function decideInspiration(db, id, body) {
  const character = characterOf(db, id), state = resourceState(db, id);
  if (body.kind === 'pass-inspiration') {
    const spare = spareInspirationView(db, id, state);
    check(spare, 'Ta postać nie ma inspiracji do oddania.');
    const ally = body.targetId === null ? null : spare.allies.find(entry => entry.id === body.targetId);
    check(body.targetId === null || ally, 'Wybierz postać z sesji, która nie miała inspiracji.');
    delete state.spareInspiration;
    saveResources(db, id, state);
    if (!ally) return `${character.name}: nadmiarowa inspiracja przepada.`;
    grantInspiration(db, [ally.id], 'passed');
    return `${character.name} oddaje heroiczną inspirację. Dostaje ją ${ally.name}.`;
  }
  const magic = inspiringMagicView(db, id, state);
  check(magic, 'Inspiring Magic działa raz na długi odpoczynek, zaraz po rzuceniu czaru Iluzji.');
  check(body.confirmed === true, 'Potwierdź, że sojusznik jest do 30 stóp i widzi rzucającego.');
  const ally = magic.allies.find(entry => entry.id === body.targetId);
  check(ally, 'Wybierz sojusznika z tej samej sesji.');
  check(!ally.reason, `${ally.name}: ${ally.reason}.`);
  markUsed(state, 'inspiringMagicUsed');
  delete state.inspiringMagicOpen;
  saveResources(db, id, state);
  return `Inspiring Magic: ${describeGrants(grantInspiration(db, [ally.id], 'inspiring-magic'))}`;
}
