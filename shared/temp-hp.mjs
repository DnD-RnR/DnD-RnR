// Temporary Hit Points never add up: the larger pool stays. Only pools that end
// differently are a real choice, today the World Tree gift, which ends with the
// giver's Rage. Then the other pool is kept as an offer for the player.
export function gainTempHp(target, amount, gift = null) {
  const current = { amount: target.tempHp ?? 0, treeGift: target.treeGift ?? null };
  const gained = { amount, treeGift: gift };
  target.tempHp ??= 0;
  delete target.tempHpChoice;
  if (!(amount > 0)) return false;
  const covers = (a, b) => a.amount >= b.amount && (!a.treeGift || a.treeGift.rageId === b.treeGift?.rageId);
  const replace = gained.amount > current.amount || gained.amount === current.amount && !covers(current, gained);
  const [kept, other] = replace ? [gained, current] : [current, gained];
  if (replace) { target.tempHp = amount; target.treeGift = gift; }
  if (other.amount > 0 && !covers(kept, other)) target.tempHpChoice = other;
  return replace;
}

export function swapTempHp(target) {
  const { amount, treeGift } = target.tempHpChoice;
  target.tempHp = amount; target.treeGift = treeGift;
  delete target.tempHpChoice;
}
