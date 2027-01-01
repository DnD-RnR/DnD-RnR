import { canSeeConditionTarget, conditionsOf, isUnhindered } from '../../shared/conditions.mjs';
import { isParty } from '../../shared/sides.mjs';
import { hasTimedModifier } from '../../shared/timed-effects.mjs';
import { ask, context } from './flow.mjs';
import { addMark, hasMark } from './marks.mjs';
import { newPlace } from './ready-triggers.mjs';

// What the GM has said about positions. There is no map, so the application
// never guesses a distance. An answer is kept until one of the two creatures
// changes its place or can see differently.
const name = id => context().b.fighters.find(f => f.id === id)?.name ?? '?';
export const within = (a, c, feet) => ({ kind: 'near', pair: [a.id, c.id].sort(), feet, text: `${a.name} i ${c.name} są w odległości do ${feet} stóp.` });
export const sees = (viewer, target) => ({ kind: 'sees', pair: [viewer.id, target.id], text: `${viewer.name} widzi ${target.name}.` });
export const hears = (listener, speaker) => ({ kind: 'senses', pair: [listener.id, speaker.id], text: `${listener.name} widzi albo słyszy ${speaker.name}.` });
export const other = text => ({ text });

const fighter = (b, id) => b.fighters.find(f => f.id === id);
export const place = (b, id) => fighter(b, id)?.place ?? 0;
// Areas that block the sight, and on which side of them the creature stands.
const opaque = new Set(['cloudkill', 'incendiary-cloud', 'wall-of-fire']);
const curtains = (b, id) => (b.spellZones ?? []).filter(zone => opaque.has(zone.spellId)).map(zone => `${zone.id}${zone.memberIds?.includes(id) ? '+' : '-'}`).sort().join();
const senses = (b, id, others) => {
  const f = fighter(b, id);
  return [...[...conditionsOf(f)].filter(kind => ['blinded', 'deafened', 'invisible', 'unconscious'].includes(kind)).sort(), ...(f?.seenInvisibleIds ?? []).filter(seen => others.includes(seen)), curtains(b, id)].join();
};
const state = fact => { const { b } = context(); return [...fact.pair.map(id => place(b, id)), ...(fact.kind === 'near' ? [] : fact.pair.map(id => senses(b, id, fact.pair)))].join('|'); };
const key = fact => `${fact.kind}:${fact.pair.join(':')}`;

// The GM has said about everybody at once how far apart they are and that they see
// each other. It describes where they stand at that moment, so it holds between two
// creatures until one of them moves, and the sight also until a curtain appears or
// falls between them. Somebody who comes later is not covered.
export const stateTogether = (b, feet) => ({ feet, stands: Object.fromEntries(b.fighters.map(f => [f.id, { place: place(b, f.id), curtains: curtains(b, f.id) }])) });
const stands = (b, id) => { const then = b.closeTogether?.stands?.[id]; return Boolean(then) && then.place === place(b, id); };
const behind = (b, id) => b.closeTogether.stands[id].curtains !== curtains(b, id);
export const togetherView = b => b.closeTogether && { feet: b.closeTogether.feet, moved: b.fighters.filter(f => !stands(b, f.id) || behind(b, f.id)).map(f => f.id) };
// Whether the GM's statement about everybody covers these two creatures.
export const standsTogether = (b, a, c, feet) => Boolean(b.closeTogether) && b.closeTogether.feet <= feet && stands(b, a.id) && stands(b, c.id);
function together(fact) {
  const { b } = context();
  return Boolean(b.closeTogether) && fact.pair.every(id => stands(b, id)) && (fact.kind === 'near' ? b.closeTogether.feet <= fact.feet : !fact.pair.some(id => behind(b, id)) && apparent(...fact.pair));
}

export function isKnown(fact) {
  if (!fact.pair) return false;
  if (fact.pair[0] === fact.pair[1]) return true;
  if (together(fact)) return true;
  const known = context().b.facts?.[key(fact)];
  return Boolean(known && known.state === state(fact) && (fact.feet == null || known.feet <= fact.feet))
    || fact.kind === 'senses' && isKnown({ ...fact, kind: 'sees' });
}
// Nothing that the application knows of hides one from the other.
function apparent(viewer, target) {
  const [f, other] = [viewer, target].map(id => fighter(context().b, id));
  return Boolean(f && other && canSeeConditionTarget(f, other));
}
export function remember(fact) {
  if (!fact.pair || fact.pair[0] === fact.pair[1]) return;
  const b = context().b, known = b.facts?.[key(fact)], now = state(fact);
  const feet = fact.feet == null ? undefined : known?.state === now ? Math.min(known.feet, fact.feet) : fact.feet;
  b.facts = { ...b.facts, [key(fact)]: { state: now, ...(feet != null && { feet }) } };
}
// After a move, a teleport or a push nothing is known about this creature. What is
// known about the others stays.
// "willing" is false when somebody else has moved it. Tortoise Shell cares: its
// bonus drops after a move made with the creature's own action, Bonus Action,
// reaction or movement, so its own teleport counts and a push does not.
// "reported" says that whose reach it has entered is told separately.
export function movedAway(b, f, { willing = true, reported = false } = {}) {
  f.place = (f.place ?? 0) + 1;
  if (!reported) newPlace(f);
  if (willing && hasTimedModifier(f, 'shell') && !hasMark(f, 'shell-moved')) addMark(b, f, { kind: 'shell-moved', ownerId: f.id, name: 'Tortoise Shell: po ruchu +1 KP' });
  if (!b.facts) return;
  for (const known of Object.keys(b.facts)) if (known.includes(f.id)) delete b.facts[known];
}

// Moved against its will. The GM decides about the place.
export function pushed(b, target, text, log) {
  if (isUnhindered(target)) { log(b, `${target.name}: Divine Shield — nie można przemieścić wbrew woli.`); return; }
  movedAway(b, target, { willing: false });
  log(b, text);
}

// Who has decided about the reaction that is being settled: the creature itself,
// or whoever gives it orders under Dominate. The decision of the GM already says
// that the conditions are met; the decision of a player never does, also when a
// player commands a monster.
export function decidedBy(f, by, work) {
  const ctx = context(), previous = ctx.deciding;
  ctx.deciding = { f, by: by ?? f };
  try { return work(); } finally { ctx.deciding = previous; }
}
export const gmDecides = f => { const { deciding } = context(); return !isParty(deciding?.f === f ? deciding.by : f); };

// Asks the GM only for what is not known yet.
export function confirmed(f, facts, title, { byGm } = {}) {
  // A trial of a spell before anybody reacts asks nothing; the question comes with the real casting.
  if (!context()) return true;
  byGm ??= gmDecides(f);
  const unknown = (facts ?? []).filter(fact => fact && !isKnown(fact));
  if (!unknown.length) return true;
  if (!byGm && !ask({ kind: 'facts', about: f.id, title: `${f.name}: ${title}`, facts: unknown.map(fact => fact.text), subject: unknown.map(fact => fact.pair ?? null) }).yes) return false;
  unknown.forEach(remember);
  return true;
}
export const nameOf = name;
