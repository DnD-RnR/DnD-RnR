import { conditionImmune } from '../../shared/barbarian.mjs';

// Short effects of reactions, which end at the start or the end of somebody's
// turn. "owner" is the creature whose turn ends them.
export function addMark(b, f, { kind, ownerId, until = 'start', ...data }) {
  if (kind === 'condition' && conditionImmune(f, data.condition)) return;
  // "Until the end of your next turn" given during that turn lasts one turn more.
  const skip = until === 'next-end' && b.fighters[b.turn].id === ownerId ? 1 : 0;
  f.marks = [...(f.marks ?? []), { kind, ownerId, until: until === 'next-end' ? 'end' : until, skip, ...data }];
}
export const untilTurnEnds = b => ({ ownerId: b.fighters[b.turn].id, until: 'end' });
export const marksOf = (f, kind) => (f?.marks ?? []).filter(mark => mark.kind === kind);
export const hasMark = (f, kind) => marksOf(f, kind).length > 0;
export function dropMarks(f, matches) {
  if (!f.marks) return;
  f.marks = f.marks.filter(mark => !matches(mark));
  if (!f.marks.length) delete f.marks;
}
export function expireMarks(b, f, phase) {
  for (const target of b.fighters) dropMarks(target, mark => mark.ownerId === f.id && mark.until === phase && !(mark.skip && mark.skip-- > 0));
}
// A creature that left the battle has no more turns, so its effects end now.
export function dropLostMarks(b) {
  for (const target of b.fighters) dropMarks(target, mark => !b.fighters.some(f => f.id === mark.ownerId));
}
