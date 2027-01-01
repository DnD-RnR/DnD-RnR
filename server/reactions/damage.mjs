import { damageDefense } from '../damage-defenses.mjs';
import { resourceState, saveResources } from '../spell-resources.mjs';
import { isIncapacitated } from '../../shared/conditions.mjs';
import { ask, context } from './flow.mjs';
import { openWindow } from './window.mjs';
import { orderedBy, sheet } from './world.mjs';

export { damageTypeName as damageMark } from '../../shared/warlock.mjs';

// Damage whose amount is known, before anybody loses Hit Points. Reactions put
// their effect into "guard"; the amounts are always counted again from the dice.
// "wards" are other creatures whose Arcane Ward takes what is left, "after" is
// what follows once the damage is dealt.
export const noGuard = () => ({ reduction: 0, resist: [], immune: false, halve: false, wards: [], after: [] });

// A reduction without a type goes where it saves the most Hit Points. Tries every
// split, because halves are rounded down and the greedy one can lose a point.
export function spreadReduction(parts, reduction) {
  if (!reduction || !parts.length) return parts.map(part => part.loss(part.amount));
  const max = Math.min(reduction, parts.reduce((sum, part) => sum + part.amount, 0));
  let best = [{ loss: 0, split: [] }];
  for (const part of parts) {
    const next = [];
    best.forEach((entry, used) => {
      for (let cut = 0; cut <= Math.min(part.amount, max - used); cut++) {
        const loss = entry.loss + part.loss(part.amount - cut);
        if (!next[used + cut] || loss < next[used + cut].loss) next[used + cut] = { loss, split: [...entry.split, part.loss(part.amount - cut)] };
      }
    });
    best = next;
  }
  return best.filter(Boolean).reduce((a, c) => c.loss < a.loss ? c : a).split;
}

// The order of the rules: a halved save, halving, reductions, then Resistance,
// then Vulnerability.
export function defend(f, parts, { saved = false, half = false, evasion = false, manual = {}, ...defenseContext }, guard = noGuard()) {
  // Evasion of the homunculus: nothing after a success, half after a failure.
  const evades = evasion && half && f.evasion && !isIncapacitated(f);
  let amounts = parts.map(part => evades && !part.whole ? saved ? 0 : Math.floor(part.amount / 2) : saved && !part.whole ? half ? Math.floor(part.amount / 2) : 0 : part.amount);
  if (guard.halve) {
    let rest = Math.floor(amounts.reduce((sum, n) => sum + n, 0) / 2) - amounts.reduce((sum, n) => sum + Math.floor(n / 2), 0);
    amounts = amounts.map(n => Math.floor(n / 2) + (n % 2 && rest-- > 0 ? 1 : 0));
  }
  const prepared = parts.map((part, i) => {
    const defense = damageDefense(f, part.type, manual[part.type], defenseContext);
    const resistant = defense.resistant || guard.resist.includes('all') || guard.resist.includes(part.type);
    return { amount: amounts[i], loss: n => {
      if (defense.immune || guard.immune) return 0;
      const halved = resistant ? Math.floor(n / 2) : n;
      return defense.vulnerable ? halved * 2 : halved;
    } };
  });
  const final = spreadReduction(prepared, guard.reduction);
  return parts.map((part, i) => ({ ...part, amount: final[i] }));
}
// Arcane Ward takes the damage instead: first of the wizard who shields the
// creature, then its own.
export function absorb(db, f, parts, guard = noGuard()) {
  const wards = [...guard.wards, ...(f.arcaneWard?.hp > 0 ? [f] : [])];
  if (!wards.length) return parts;
  parts = parts.map(part => ({ ...part }));
  for (const owner of wards) {
    const taken = Math.min(owner.arcaneWard?.hp ?? 0, total(parts));
    if (!taken) continue;
    let left = taken;
    for (const part of parts) { const share = Math.min(left, part.amount); part.amount -= share; left -= share; }
    changeWard(db, owner, -taken);
    context()?.log(context().b, `${owner.name}: Arcane Ward pochłania ${taken} obrażeń${owner === f ? '' : ` zadanych: ${f.name}`} (zostało ${owner.arcaneWard.hp}).`);
  }
  return parts;
}
export function changeWard(db, f, change) {
  f.arcaneWard.hp = Math.min(f.arcaneWard.max, Math.max(0, f.arcaneWard.hp + change));
  if (!f.characterId) return;
  const state = resourceState(db, f.characterId);
  state.arcaneWard = { ...f.arcaneWard };
  saveResources(db, f.characterId, state);
}
const total = parts => parts.reduce((sum, part) => sum + part.amount, 0);
export const lossOf = (victim, change = null) => total(defend(victim.f, victim.parts, victim.rules, change ? { ...victim.guard, ...change(victim.guard) } : victim.guard));
export const helps = (victim, change) => lossOf(victim, change) < lossOf(victim);
export const describe = victim => defend(victim.f, victim.parts, victim.rules, victim.guard).filter(part => part.amount > 0).map(part => `${part.amount} ${part.type ?? ''}`.trim()).join(' + ') || '0';

// The Hit Points a victim would have, with protections that work by themselves.
function falls(victim) {
  const { f } = victim, loss = lossOf(victim) - f.tempHp - wardOf(f) - victim.guard.wards.reduce((sum, owner) => sum + wardOf(owner), 0);
  if (f.hp <= 0 || loss < f.hp || f.sparing) return null;
  const endures = f.relentlessEnduranceAvailable && loss - f.hp < f.maxHp;
  const warded = f.timedEffects?.some(effect => effect.modifiers.deathWard);
  return { victim, saves: [...(warded ? ['Death Ward'] : []), ...(endures ? ['Relentless Endurance'] : [])] };
}
export const wardOf = f => f.arcaneWard?.hp ?? 0;

// Those who have protected a victim before its damage was known, in their order.
let settleProtector = null;
export const settleProtectors = settle => { settleProtector = settle; };

// Everybody hurt by the same thing decides together.
export function prepareDamage(victims, info = {}) {
  if (!context()) return victims;
  for (const victim of victims) for (const protector of victim.guard.protectors?.splice(0) ?? []) settleProtector(protector, victim);
  const hurt = () => victims.filter(victim => lossOf(victim) > 0);
  if (!hurt().length) return victims;
  const event = { type: 'damage', ...info, victims, get hurt() { return hurt(); }, title: info.title ?? 'Obrażenia przed utratą PW',
    detail: () => hurt().map(victim => `${victim.f.name}: ${describe(victim)}`).join(' · ') };
  openWindow('damage', event, { over: () => !hurt().length });
  const doomed = victims.map(falls).filter(Boolean);
  for (const saved of doomed.filter(entry => entry.saves.length)) saved.first = saved.saves[0];
  if (doomed.length) openWindow('dropping', { type: 'dropping', doomed, title: 'Spadek do 0 PW', get open() { return doomed.filter(entry => !entry.victim.guard.revive && !entry.kept); },
    detail: () => doomed.map(entry => entry.victim.f.name).join(', ') }, { over: () => doomed.every(entry => entry.victim.guard.revive || entry.kept) });
  return victims;
}
// Whoever's turn it is may put a reaction before the protections that need none.
export function savesFirst(entry, name) {
  if (!entry.first) return false;
  const items = [{ id: 'own', name: `${entry.victim.f.name}: ${entry.first}` }, { id: 'reaction', name }];
  const { order, pass } = ask({ kind: 'order', to: orderedBy(), about: entry.victim.f.id, title: 'Co ma uchronić przed spadkiem do 0 PW jako pierwsze?', items, pass: true });
  return pass || order[0] === 'own';
}
export { sheet };
