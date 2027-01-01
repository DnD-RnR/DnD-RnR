// Exact chances from the dice, never from a sample.
const uniform = sides => new Map(Array.from({ length: sides }, (_, i) => [i + 1, 1 / sides]));
export function dicePool(count, sides) {
  let sum = new Map([[0, 1]]);
  for (let i = 0; i < count; i++) {
    const next = new Map();
    for (const [total, p] of sum) for (const [face, q] of uniform(sides)) next.set(total + face, (next.get(total + face) ?? 0) + p * q);
    sum = next;
  }
  return sum;
}
// A chance that the dice show at least so much.
export const chanceAtLeast = (count, sides, needed) => [...dicePool(count, sides)].reduce((sum, [total, p]) => total >= needed ? sum + p : sum, 0);
// A d20 that has to show at least so much; with advantage the better of two.
export function chanceD20(needed, { advantage = false, disadvantage = false } = {}) {
  const one = Math.min(20, Math.max(0, 21 - needed)) / 20;
  if (advantage === disadvantage) return one;
  return advantage ? 1 - (1 - one) ** 2 : one ** 2;
}
export const averageDice = (count, sides) => count * (sides + 1) / 2;
