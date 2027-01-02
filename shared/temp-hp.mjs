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

// An earlier version of the application, put back for a while, changes the number and
// leaves the source, because it does not know of it. So a source is saved with a seal
// that says for which state it was true. When the seal does not fit, nobody knows
// where the pool comes from: it stays, and it ends with no effect.
export const unknownSource = { name: 'źródło nieustalone' };
export const sealed = (source, mark) => ({ ...source, seal: mark });
export const knownSource = (source, mark) => source.seal === undefined || source.seal === mark ? source : unknownSource;
// In a battle every damage is counted, also what the pool has absorbed. So the sum
// stays the same as long as it is the same pool, and any new pool makes it larger.
const battleMark = f => f.tempHp + (f.damageTaken ?? Math.max(0, f.maxHp - f.hp));
export function sealPools(b) { for (const f of b.fighters) if (f.tempHpSource) f.tempHpSource = sealed(f.tempHpSource, battleMark(f)); }
export function checkPools(b) { for (const f of b.fighters) if (f.tempHpSource) f.tempHpSource = knownSource(f.tempHpSource, battleMark(f)); }
// The sheet: server/temp-hp-sheet.mjs.

// A person corrects the number on the sheet. Lowering it is a correction of the same
// pool; a higher number is a new one, given by that person.
export const sourceAfterEdit = (before, tempHp) => tempHp > 0 && tempHp <= (before?.values?.tempHp ?? 0) ? before.tempHpSource : undefined;
// The pool ends with the effect that gave it.
export const poolEnded = (source, effects) => Boolean(source?.effectId) && !(effects ?? []).some(effect => effect.id === source.effectId);
