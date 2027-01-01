import { canSeeConditionTarget } from '../../shared/conditions.mjs';
import { hears, other, sees } from './facts.mjs';
import { ask, context } from './flow.mjs';
import { onEvent } from './events.mjs';
import { several } from './questions.mjs';
import { alive, allies, byId, canReact } from './world.mjs';

// The triggers of the Ready action that the application can notice by itself. The
// battle keeps their identifiers; the texts are only for people. Everything else,
// also a door and every trigger in the player's own words, is announced by the GM.
// "title" says what has happened, "facts" what still has to be confirmed.
export const readyTriggers = {
  'enter-reach': { text: 'przeciwnik wchodzi w mój zasięg', title: cause => `${cause.name} wchodzi w zasięg`, facts: (f, cause, { known }) => known ? [] : [other(`${cause.name} wchodzi w zasięg: ${f.name}.`)] },
  'attack-ally': { text: 'przeciwnik atakuje sojusznika', title: (cause, { targetId }) => `${cause.name} atakuje: ${byId(targetId)?.name ?? 'sojusznik'}`, facts: (f, cause) => [sees(f, cause)] },
  casting: { text: 'przeciwnik zaczyna rzucać czar', title: cause => `${cause.name} rzuca czar`, facts: (f, cause) => [hears(f, cause)] },
  appears: { text: 'pojawia się przeciwnik', title: cause => `${cause.name} pojawia się`, facts: (f, cause) => [sees(f, cause)] },
  opens: { text: 'otwierają się drzwi' },
};
export const isNoticed = triggerId => Boolean(readyTriggers[triggerId]?.title);

const waitsFor = (f, triggerId, cause) => f.ready?.triggerId === triggerId && f !== cause && alive(f) && canReact(f) && !allies(f, cause);
export const waitingFor = (triggerId, cause) => context().b.fighters.filter(f => waitsFor(f, triggerId, cause));
// The reaction comes right after the trigger has finished, so it waits until the
// attack with its damage, the spell or the move is settled.
export function triggerReady(triggerId, cause, { among = null, ...details } = {}) {
  if (!context()) return;
  const { b } = context(), ids = waitingFor(triggerId, cause).filter(f => (!among || among.has(f.id)) && (triggerId === 'enter-reach' || f.id !== details.targetId && canSeeConditionTarget(f, cause) || triggerId === 'casting')).map(f => f.id);
  if (ids.length) (b.postponed ??= []).push({ type: 'ready', triggerId, causeId: cause.id, ids, ...details });
}

// A teleport, a push or a move of a player: nobody has said whose reach it enters.
// The GM is asked only when somebody waits for exactly that.
export function askWhoseReach(mover, told = []) {
  const silent = waitingFor('enter-reach', mover).filter(f => !told.includes(f.id));
  if (!silent.length) return;
  const { values } = ask({ kind: 'form', to: null, about: mover.id, title: `${mover.name}: w czyj zasięg wchodzi? (Ready)`, fields: [several('enters', 'Przygotowane działania', silent.map(f => ({ value: f.id, label: f.name })), { min: 0 })] });
  triggerReady('enter-reach', mover, { among: new Set(values.enters), known: true });
}
export function newPlace(mover) {
  if (!context() || !waitingFor('enter-reach', mover).length) return;
  const { b } = context(), same = next => next.type === 'new-place' && next.moverId === mover.id;
  if (!b.postponed?.some(same)) (b.postponed ??= []).push({ type: 'new-place', moverId: mover.id });
}
onEvent('new-place', ({ moverId }) => { const mover = byId(moverId); if (alive(mover)) askWhoseReach(mover); });
