import { randomUUID as real } from 'node:crypto';
export * from 'node:crypto';

let next;
export const randomUUID = () => next === undefined ? real() : `00000000-0000-4000-8000-${String(next++).padStart(12, '0')}`;
// Runs the work with numbered identifiers. The start differs between requests,
// so two records of one battle never share an identifier.
export function numbered(start, work) {
  const previous = next;
  next = start;
  try { return work(); } finally { next = previous; }
}
