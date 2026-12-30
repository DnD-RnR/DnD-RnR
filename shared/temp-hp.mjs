// Temporary Hit Points never add up: the larger pool stays.
export function gainTempHp(target, amount) {
  if (amount <= (target.tempHp ?? 0)) { target.tempHp ??= 0; return false; }
  target.tempHp = amount;
  // A new pool no longer ends together with the World Tree gift it replaced.
  target.treeGift = null;
  return true;
}
