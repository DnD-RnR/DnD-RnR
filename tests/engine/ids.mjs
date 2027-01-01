import { randomInt as realInt, randomUUID as real } from 'node:crypto';
export * from 'node:crypto';

let next;
export const randomUUID = () => next === undefined ? real() : `00000000-0000-4000-8000-${String(next++).padStart(12, '0')}`;
// Dice that the server rolls itself: both engines have to get the same ones.
export const randomInt = (min, max) => next === undefined ? realInt(min, max) : min + (Math.imul(next++, 2654435761) >>> 0) % (max - min);
// Runs the work with numbered identifiers. The start differs between requests,
// so two records of one battle never share an identifier.
export function numbered(start, work) {
  const previous = next;
  next = start;
  try { return work(); } finally { next = previous; }
}
