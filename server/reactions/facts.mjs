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

const place = id => context().b.fighters.find(f => f.id === id)?.place ?? 0;
const senses = id => [...conditionsOf(context().b.fighters.find(f => f.id === id))].filter(kind => ['blinded', 'deafened', 'invisible', 'unconscious'].includes(kind)).join();
const state = fact => [...fact.pair.map(place), ...(fact.kind === 'near' ? [] : fact.pair.map(senses))].join('|');
const key = fact => `${fact.kind}:${fact.pair.join(':')}`;

export function isKnown(fact) {
  if (!fact.pair) return false;
  if (fact.pair[0] === fact.pair[1]) return true;
  const { closeTogether } = context().b;
  if (closeTogether && (fact.kind === 'near' ? closeTogether <= fact.feet : apparent(...fact.pair))) return true;
  const known = context().b.facts?.[key(fact)];
  return Boolean(known && known.state === state(fact) && (fact.feet == null || known.feet <= fact.feet))
    || fact.kind === 'senses' && isKnown({ ...fact, kind: 'sees' });
}
// Nothing that the application knows of hides one from the other.
function apparent(viewer, target) {
  const [f, other] = [viewer, target].map(id => context().b.fighters.find(f => f.id === id));
  return Boolean(f && other && !other.hidden && canSeeConditionTarget(f, other));
}
export function remember(fact) {
  if (!fact.pair || fact.pair[0] === fact.pair[1]) return;
  const b = context().b, known = b.facts?.[key(fact)], now = state(fact);
  const feet = fact.feet == null ? undefined : known?.state === now ? Math.min(known.feet, fact.feet) : fact.feet;
  b.facts = { ...b.facts, [key(fact)]: { state: now, ...(feet != null && { feet }) } };
}
// After a move, a teleport or a push nothing is known about this creature.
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
export function confirmed(f, facts, title, { byGm = gmDecides(f) } = {}) {
  const unknown = (facts ?? []).filter(fact => fact && !isKnown(fact));
  if (!unknown.length) return true;
  if (!byGm && !ask({ kind: 'facts', about: f.id, title: `${f.name}: ${title}`, facts: unknown.map(fact => fact.text) }).yes) return false;
  unknown.forEach(remember);
  return true;
}
export const nameOf = name;
