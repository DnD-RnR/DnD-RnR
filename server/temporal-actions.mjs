import { check } from '../shared/errors.mjs';
import { hasTimedModifier } from '../shared/timed-effects.mjs';

export function prepareHasteAction(b, body, canControl) {
  if (!body.useHaste) return null;
  const f = b.fighters[b.turn];
  check(canControl(f) && hasTimedModifier(f, 'haste') && !hasTimedModifier(f, 'slow') && !f.hasteActionUsed && !b.pending && !body.useActionSurge, 'Dodatkowa akcja Haste jest niedostępna.');
  check(body.slot === 'action' && (['attack', 'dash', 'disengage', 'hide', 'skip'].includes(body.kind) || body.kind === 'request' && ['hide', 'utilize'].includes(body.hasteAction) || body.kind === 'equipment' && body.mode === 'utilize'), 'Haste pozwala tylko na jeden atak, Dash, Disengage, Hide lub Utilize.');
  const original = { action: f.action, attacksLeft: f.attacksLeft, maxAttacks: f.maxAttacks };
  f.action = ''; f.attacksLeft = 0; f.maxAttacks = 1;
  return original;
}
export function finishHasteAction(f, original) {
  if (!original) return;
  f.hasteActionUsed = true;
  Object.assign(f, original);
}
export function temporalSnapshot(b) {
  return new Map(b.fighters.map(f => [f.id, { action: f.action, bonus: f.bonus, reaction: f.reaction, moved: f.moved, haste: f.hasteActionUsed }]));
}
export function validateSlowActions(b, before, body) {
  const spent = value => Boolean(value && value !== 'Pominięto');
  for (const f of b.fighters) {
    const old = before.get(f.id);
    if (!old) continue;
    if (hasTimedModifier(f, 'confusion')) limitConfused(b, f, old);
    if (!hasTimedModifier(f, 'slow')) continue;
    check(!(f.reaction && f.reaction !== old.reaction && !(body.kind === 'skip' && body.slot === 'reaction')), 'Slow uniemożliwia reakcje.');
    check(!((f.action !== old.action || f.bonus !== old.bonus) && spent(f.action) && spent(f.bonus) && !(body.kind === 'skip')), 'Slow pozwala na akcję albo akcję bonusową, nie obie.');
  }
}
// Confusion: no Bonus Actions, and the d10 of this turn says what else is possible.
function limitConfused(b, f, old) {
  const spent = value => Boolean(value && value !== 'Pominięto'), roll = f.marks?.find(mark => mark.kind === 'confused')?.roll ?? 10;
  check(!(f.bonus !== old.bonus && spent(f.bonus)), 'Confusion uniemożliwia akcje dodatkowe.');
  if (roll >= 9) return;
  const acted = f.action !== old.action && spent(f.action) || Boolean(f.hasteActionUsed && !old.haste);
  check(roll === 1 || !(f.moved > old.moved), 'Confusion: w tej turze postać się nie porusza.');
  if (roll < 7) { check(!acted, 'Confusion: w tej turze postać nie wykonuje akcji.'); return; }
  check(!acted || f.action === 'Atak' && !f.hasteActionUsed && b.lastRoll?.melee !== false, 'Confusion: możliwy jest tylko jeden atak wręcz przeciw losowej istocie w zasięgu.');
  if (acted) Object.assign(f, { attacksLeft: 0, monkBonusAttacksLeft: 0 });
}
