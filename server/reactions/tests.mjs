import { isParty } from './world.mjs';

// A d20 test that has been rolled, seen in the same way for attacks, saves and
// ability checks. "need" is how much the total has to change to turn the result;
// "hidden" says who must not learn it: players do not see the numbers of
// monsters, and nobody sees a DC that only the GM knows.
export function rolledTest({ id, f, kind, ability = null, skill = null, conditions = [], state, need, hidden, raise, setDie, die = () => null }) {
  return { id, f, kind, ability, skill, conditions, need, hidden, raise, setDie, get success() { return state(); }, get natural() { return die(); } };
}
export function resultTest(result, kind = 'save') {
  const change = total => { result.total = total; result.success = result.dc == null ? null : total >= result.dc; };
  return rolledTest({ id: result.f.id, f: result.f, kind, ability: result.ability, skill: result.skill ?? null, conditions: result.conditions ?? [], state: () => result.success ?? null,
    need: () => result.settled || !Number.isFinite(result.total) ? Infinity : result.dc == null ? 1 : result.success ? result.total - result.dc + 1 : result.dc - result.total,
    hidden: viewer => result.dc == null || isParty(viewer) && (result.secretDc === true || !isParty(result.f)),
    die: () => result.natural ?? null,
    raise: n => change(result.total + n),
    setDie: natural => { change(result.total - result.natural + natural); result.natural = natural; } });
}
// The number to beat may be unknown, so an unknown result can be turned both ways.
export const failed = test => test.success !== true;
export const passed = test => test.success !== false;
