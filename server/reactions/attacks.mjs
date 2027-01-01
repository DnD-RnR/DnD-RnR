import { check } from '../../shared/errors.mjs';
import { canSeeConditionTarget, hasCondition } from '../../shared/conditions.mjs';
import { timedAc } from '../../shared/timed-effects.mjs';
import { adjustBattleRoll } from '../epic-boons.mjs';
import { grazeOffer } from '../fighter.mjs';
import { ask, causedBy, context, emit } from './flow.mjs';
import { onEvent, handleEvent } from './events.mjs';
import { marksOf } from './marks.mjs';
import { remember, within } from './facts.mjs';
import { chanceAtLeast } from './chance.mjs';
import { isParty } from '../../shared/sides.mjs';
import { openWindow } from './window.mjs';
import { rolledTest } from './tests.mjs';
import { triggerReady } from './ready-triggers.mjs';
import { allies, byId } from './world.mjs';

// Armor Class against one attack, with effects that work only against some of them.
export function armorAgainst(target, { melee = false } = {}) {
  const base = timedAc(target);
  return base == null ? null : base + marksOf(target, 'armor').reduce((sum, mark) => sum + (mark.meleeOnly && !melee ? 0 : mark.ac), 0);
}

// An attack roll that has been made. Reactions change the roll or the Armor
// Class until nobody has anything to add; then the hit or the miss is certain.
export const certainHit = r => r.natural >= (r.critThreshold ?? 20) || r.forced === true;
export const stopsHit = (r, bonus) => !certainHit(r) && r.total < r.dc + bonus;
export const makesHit = (r, bonus) => r.natural !== 1 && r.forced !== false && r.total + bonus >= r.dc;
export const chanceToStop = (r, count, sides) => certainHit(r) ? 0 : chanceAtLeast(count, sides, r.total - r.dc + 1);
export function changeRoll(r, total) { adjustBattleRoll(context().b, r, total); }
export function raiseArmor(r, bonus) { r.dc += bonus; adjustBattleRoll(context().b, r, r.total); }
// The number on the die itself is replaced; modifiers stay.
export function changeNatural(r, natural) {
  const total = r.total - r.natural + natural;
  Object.assign(r, { natural });
  r.pending.critical = r.criticalOnHit === true || natural >= (r.critThreshold ?? 20);
  adjustBattleRoll(context().b, r, total);
  if (r.hit && context().b.pending) context().b.pending.critical = r.pending.critical;
}
export function forceResult(r, hit) { r.forced = hit; adjustBattleRoll(context().b, r, r.total); }
const isMelee = r => r.melee ?? r.pending.hit?.melee === true;

onEvent('attack', () => {
  const { b } = context(), r = b.lastRoll;
  if (!['attack', 'spell-attack'].includes(r?.kind)) return;
  const attacker = byId(r.actorId), target = byId(r.targetId);
  if (!attacker || !target) return;
  const name = r.pending.attack?.name ?? r.pending.spellName, melee = isMelee(r);
  if (melee && attacker.id !== target.id) remember(within(attacker, target, r.pending.attack?.reach ?? 5));
  const event = { type: 'attack', attacker, target, r, melee, weapon: r.kind === 'attack', get title() { return `${attacker.name} → ${target.name}: ${r.hit ? 'trafienie' : 'pudło'} (${name})`; },
    // The attacker's total is needed to choose a defence; the Armor Class of a monster stays with the GM.
    detail: () => isParty(target) ? `Wynik ataku ${r.total}${r.natural >= (r.critThreshold ?? 20) ? ' (trafienie krytyczne)' : ''}, KP ${r.dc}.` : `Wynik ataku ${r.total}.` };
  event.tests = [rolledTest({ id: attacker.id, f: attacker, kind: 'attack', state: () => r.hit,
    need: () => r.hit ? certainHit(r) ? Infinity : r.total - r.dc + 1 : r.natural === 1 || r.forced === false ? Infinity : r.dc - r.total,
    hidden: viewer => !isParty(target) && isParty(viewer),
    die: () => r.natural, raise: n => changeRoll(r, r.total + n), setDie: n => changeNatural(r, n) })];
  for (let was; was !== r.hit;) {
    was = r.hit;
    openWindow(was ? 'attack-hit' : 'attack-miss', event, { over: () => r.hit !== was });
  }
  // Graze belongs to every miss, also to one that a reaction has caused.
  if (r.kind === 'attack') { if (r.hit) delete r.graze; else r.graze ??= grazeOffer(attacker, r.pending.attack, melee); }
  r.final = true;
  if (r.hit && b.pending) b.pending.landed = true;
  for (const settle of settledAttacks) settle(event);
  triggerReady('attack-ally', attacker, { targetId: target.id, among: new Set(b.fighters.filter(f => f !== target && allies(f, target)).map(f => f.id)) });
  openWindow(r.hit ? 'attack-struck' : 'attack-missed', event);
});

// What follows from the final result of an attack without anybody's decision.
const settledAttacks = [];
export const onSettledAttack = settle => settledAttacks.push(settle);
// What a hit with an opportunity attack brings, for example Sentinel.
const opportunityHits = [];
export const onOpportunityHit = follow => opportunityHits.push(follow);

// One attack made as a part of a reaction, with the ordinary rules of attacks.
// "only" limits the weapons; the player chooses among what the creature holds.
// Without it the reaction is a melee attack, so nobody is asked about the range.
export function reactionAttack(f, target, { title, reason, only = null, melee = !only, opportunity = false, extra = [], advantage = false, choose = null, slot = true, maneuver = null } = {}) {
  const { b, engine } = context();
  if (!b.fighters.includes(target) || target.deathFailures >= 3 || f.hp <= 0) return null;
  const kept = { pending: b.pending, lastRoll: b.lastRoll, events: b.events, cleave: b.cleave };
  Object.assign(b, { pending: null, lastRoll: null, events: [], cleave: null });
  const weapons = engine.attacksOf(f).filter(only ?? (attack => attack.melee));
  check(weapons.length || !f.characterId, `${f.name} nie ma czym zaatakować.`);
  const { action } = ask({ kind: 'attack', to: f.id, title, targetId: target.id, attackIds: weapons.map(attack => attack.id), melee, advantage });
  check(!action.attackId || !f.characterId || weapons.some(attack => attack.id === action.attackId), 'Ta broń nie pasuje do tej reakcji.');
  context().log(b, `${f.name} → ${target.name}: ${reason}${slot ? ' (reakcja)' : ''}.`);
  engine.attack(f, { ...action, ...(melee && { attackRange: 'melee' }), targetId: target.id, slot: 'reaction', reactionAttack: { opportunity, reason, slot }, advantage: advantage || action.advantage === true });
  drain();
  const r = b.lastRoll, hit = Boolean(r?.hit && b.pending?.kind === 'damage');
  if (hit) {
    if (extra.length) b.pending.bonusDice = [...(b.pending.bonusDice ?? []), ...extra];
    if (maneuver) b.pending.maneuver = maneuver;
    if (choose) choose(b.pending);
    const answer = ask({ kind: 'damage', to: f.id, title: `${title} — obrażenia`, pending: b.pending });
    causedBy(f.id, () => engine.damage(f, answer.action));
    drain();
    if (opportunity) for (const follow of opportunityHits) follow(f, target);
  } else if (r && !r.hit && r.graze) {
    const { option } = ask({ kind: 'choice', to: f.id, about: 'graze', title: `${title} — pudło`, pass: true, options: [{ id: 'graze', name: 'Graze', cost: 'bez kosztu', text: `${r.graze.amount} obrażeń mimo pudła.` }] });
    if (option) causedBy(f.id, () => engine.graze(f, {}));
  }
  const after = b.pending?.kind === 'spell' ? b.pending : null;
  const waiting = b.events;
  Object.assign(b, kept);
  b.events = [...(kept.events ?? []), ...waiting];
  // Topple asks for a save of its own; it waits until the interrupted action ends.
  if (after) (b.postponed ??= []).push({ type: 'settle', pending: after });
  return { hit, target };
}
// Handles what the attack above has caused before anything else goes on.
function drain() {
  const { b } = context();
  for (let event; event = b.events.find(event => event.type === 'attack');) {
    b.events.splice(b.events.indexOf(event), 1);
    handleEvent(event);
  }
}
export const canSee = canSeeConditionTarget;
export const isProne = f => hasCondition(f, 'prone');
export { emit };
