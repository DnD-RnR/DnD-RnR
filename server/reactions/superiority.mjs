import { select } from './questions.mjs';
import { isClass, pool, sheet, spendPool, turnKey } from './world.mjs';

// Superiority Dice. From level 15 one maneuver a turn can use a free d8 instead.
export const knows = (f, maneuver) => isClass(f, 'Fighter', 3, 'Battle Master') && (sheet(f).stats.traits?.maneuvers ?? []).includes(maneuver);
export function maneuverDice(f, id) {
  const dice = knows(f, id) && pool(f, 'superiority');
  if (!dice) return null;
  const choices = [...(isClass(f, 'Fighter', 15, 'Battle Master') && f.relentlessTurn !== turnKey() ? [{ value: 'relentless', label: 'k8 bez kosztu (Relentless)', sides: 8 }] : []),
    ...(dice.remaining ? [{ value: 'die', label: `k${dice.die}, zostało ${dice.remaining}`, sides: dice.die }] : [])];
  if (!choices.length) return null;
  const [first] = choices;
  return { sides: first.sides, cost: first.value === 'die' ? `1 z ${dice.remaining} kości przewagi` : 'k8 z Relentless albo kość przewagi', price: first.value === 'die' ? 0.3 : 0.1,
    fields: choices.length > 1 ? [select('superiority', 'Kość manewru', choices.map(({ value, label }) => ({ value, label })))] : [],
    // Pays and gives the size of the die that is rolled.
    spend(values = {}) {
      const chosen = choices.find(choice => choice.value === values.superiority) ?? first;
      if (chosen.value === 'relentless') f.relentlessTurn = turnKey(); else spendPool(f, 'superiority');
      return chosen.sides;
    } };
}
