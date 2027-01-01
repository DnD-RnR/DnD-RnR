import type { ReactNode } from 'react';
import type { Combat, Combatant } from './battle-types';

// Somebody may still react before this creature rolls. Its form then declares the
// roll without dice; the battle asks for them once everybody has decided.
export type RollKind = 'attack' | 'save' | 'check';
export const rollsLater = (b: Combat | null | undefined, f: Combatant | undefined, kind: RollKind) => Boolean(f && b?.rollsLater?.[f.id]?.includes(kind));
// The DC of a monster's effect stays with the GM, so the server does not send it.
export const dcText = (dc: number | null | undefined) => dc == null ? 'ST zna MG' : `ST ${dc}`;
export function RollDice({ later, children }: { later: boolean; children: ReactNode }) {
  return later ? <p className="roll-later">Jeszcze nie rzucaj. Ktoś może zareagować przed rzutem, więc o kości zapytamy za chwilę.</p> : <>{children}</>;
}
