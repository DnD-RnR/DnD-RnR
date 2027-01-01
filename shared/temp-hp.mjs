// Temporary Hit Points never add up: the larger pool stays. Only pools that end
// differently are a real choice, today the World Tree gift, which ends with the
// giver's Rage. Then the other pool is kept as an offer for the player.
//
// "source" says where the pool really comes from: its name and, when the pool ends
// together with an effect (Polymorph), the id of that effect. Nothing guesses it from
// the number of points. Against the pool of such an effect the larger one always
// stays, without a question.
export function gainTempHp(target, amount, gift = null, source = null) {
  const current = { amount: target.tempHp ?? 0, treeGift: target.treeGift ?? null, ...(target.tempHpSource && { source: target.tempHpSource }) };
  const gained = { amount, treeGift: gift, ...(source && { source }) };
  target.tempHp ??= 0;
  delete target.tempHpChoice;
  if (!(amount > 0)) return false;
  const tied = pool => pool.source?.effectId;
  const covers = (a, b) => a.amount >= b.amount && (!a.treeGift || a.treeGift.rageId === b.treeGift?.rageId) && (!tied(a) || tied(a) === tied(b));
  const replace = gained.amount > current.amount || gained.amount === current.amount && !covers(current, gained);
  const [kept, other] = replace ? [gained, current] : [current, gained];
  if (replace) take(target, gained);
  if (other.amount > 0 && !tied(kept) && !tied(other) && !covers(kept, other)) target.tempHpChoice = other;
  return replace;
}
function take(target, { amount, treeGift, source }) {
  target.tempHp = amount; target.treeGift = treeGift;
  if (source) target.tempHpSource = source; else delete target.tempHpSource;
}
export function swapTempHp(target) {
  take(target, target.tempHpChoice);
  delete target.tempHpChoice;
}
export function loseTempHp(target) {
  target.tempHp = 0; target.treeGift = null;
  delete target.tempHpSource; delete target.tempHpChoice;
}

// The pool on the sheet, with its source, so that both survive a battle.
export function storeTempHp(stats, { tempHp, tempHpSource }) {
  stats.values.tempHp = tempHp;
  if (tempHp > 0 && tempHpSource) stats.tempHpSource = tempHpSource; else delete stats.tempHpSource;
}
// A person corrects the number on the sheet. Lowering it is a correction of the same
// pool; a higher number is a new one, given by that person.
export const sourceAfterEdit = (before, tempHp) => tempHp > 0 && tempHp <= (before?.values?.tempHp ?? 0) ? before.tempHpSource : undefined;
// The pool ends with the effect that gave it.
export const poolEnded = (source, effects) => Boolean(source?.effectId) && !(effects ?? []).some(effect => effect.id === source.effectId);
