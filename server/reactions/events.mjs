// What happens after a step, in the order in which it happened. Every kind of
// event has one handler; reactions are offered inside it.
const handlers = new Map();
export const onEvent = (type, handler) => handlers.set(type, handler);
// What a reaction has left for the time after the damage, see guard.after.
const followUps = new Map();
export const onDamageDone = (kind, handler) => followUps.set(kind, handler);
export const finishDamage = (entry, note) => followUps.get(entry.kind)?.(entry, note);
export function handleEvent(event) { handlers.get(event.type)?.(event); }
