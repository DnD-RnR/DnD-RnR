import { knockedOut } from '../../shared/knockout.mjs';
import { knockOut } from '../knockout.mjs';
import { check as requireValue } from '../../shared/errors.mjs';
import { consumeDeathWard } from '../death-ward.mjs';
import { endProtectiveSpell } from '../protective-spells.mjs';
import { damageTypeName } from '../../shared/warlock.mjs';
import { endRage } from '../barbarian.mjs';
import { resourceState, saveResources } from '../spell-resources.mjs';
import { log } from '../battle-log.mjs';
import { hasTimedModifier } from '../../shared/timed-effects.mjs';
import { absorb, defend, prepareDamage, noGuard } from '../reactions/damage.mjs';
import { noteDamage } from '../reactions/flow.mjs';
import { persistVitals } from './fighters.mjs';

function damageParts(amount, damageType, extraDamage) {
  const parts = [{ type: damageTypeName(damageType), amount: Math.max(0, amount) }];
  for (const extra of extraDamage ?? []) {
    const type = damageTypeName(extra.type);
    const existing = parts.find(part => part.type === type);
    if (existing) existing.amount += extra.amount;
    else parts.push({ type, amount: extra.amount });
  }
  return parts;
}
// Damage to one creature and what follows from it at once. "cause" describes the
// source for reactions. Creatures hurt together are asked together beforehand,
// see prepareDamage; then "victim" holds what was decided.
export function damage(db, f, amount, critical = false, damageType = null, alreadyResolved = false, extraDamage = null, { cause, victim, guard, loss = false, ...rules } = {}) {
  const rolled = victim?.parts;
  let parts = victim?.parts ?? damageParts(amount, damageType, extraDamage);
  if (!alreadyResolved) {
    victim ??= prepareDamage([{ f, parts, rules, guard: guard ?? noGuard() }], cause)[0];
    parts = absorb(db, f, defend(f, victim.parts, victim.rules, victim.guard), victim.guard);
  }
  amount = parts.reduce((total, part) => total + part.amount, 0);
  if (amount > 0) f.conditionSources = (f.conditionSources ?? []).filter(effect => !effect.turnUndead);
  f.damageTaken = (f.damageTaken ?? Math.max(0, f.maxHp - f.hp)) + amount;
  const before = f.hp;
  const absorbed = loss ? 0 : Math.min(f.tempHp, amount);
  f.tempHp -= absorbed;
  if (absorbed) delete f.tempHpChoice;
  if (f.tempHp === 0) delete f.tempHpSource;
  if (f.tempHp === 0) endProtectiveSpell(db, f, 'armor-of-agathys');
  const remaining = amount - absorbed;
  const spared = f.sparing === true && before > 0 && remaining >= before;
  const excess = spared ? 0 : Math.max(0, remaining - before);
  f.lastDamage = { amount, hpBefore: before, tempHpAbsorbed: absorbed, hpLost: Math.min(before, remaining), excess };
  f.overkillDamage = (f.overkillDamage ?? 0) + excess;
  f.hp = Math.max(0, f.hp - remaining);
  if (spared) { knockOut(f); f.lastDamage.hpLost = before - 1; }
  if (victim?.guard.revive && before > 0 && f.hp === 0) { f.hp = Math.min(f.maxHp, victim.guard.revive); f.lastDamage.revivification = true; f.lastDamage.hpLost = Math.max(0, before - f.hp); f.deathFailures = 0; f.deathSuccesses = 0; }
  const ward = before > 0 && f.hp === 0 && consumeDeathWard(db, f);
  if (ward) { f.hp = 1; f.lastDamage.deathWard = true; f.lastDamage.hpLost = before - 1; }
  if (f.characterId && before > 0 && f.hp === 0 && f.relentlessEnduranceAvailable && excess < f.maxHp) {
    f.hp = 1;
    f.relentlessEnduranceAvailable = false;
    const state = resourceState(db, f.characterId);
    state.relentlessEnduranceAvailable = false;
    saveResources(db, f.characterId, state);
    f.lastDamage.relentlessEndurance = true;
  }
  if (f.characterId && before > 0 && f.hp === 0) { f.deathSuccesses = 0; f.deathFailures = 0; }
  if (f.characterId && amount > 0 && before === 0 && !loss) {
    if (f.deathSuccesses >= 3) { f.deathSuccesses = 0; f.deathFailures = 0; }
    f.deathFailures = Math.min(3, f.deathFailures + (critical ? 2 : 1));
  }
  if (!ward && !spared && !f.lastDamage.revivification && f.characterId && remaining - before >= f.maxHp) f.deathFailures = 3;
  if (f.hp === 0) {
    f.dodge = false;
    if (before > 0 && f.rage && f.rageProfile?.relentless && f.deathFailures < 3 && f.saves.con != null) f.relentlessRagePending = { dc: f.relentlessRageDC ?? 10 };
    else endRage(f);
  }
  if (f.concentration && amount > 0) {
    if (f.hp === 0) {
      f.concentration = null; f.concentrationDC = null; f.concentrationChecks = [];
      if (f.characterId) { const state = resourceState(db, f.characterId); state.concentration = null; saveResources(db, f.characterId, state); }
    } else if (!spared && !loss && !hasTimedModifier(f, 'voidCalm')) {
      f.concentrationChecks = [...(f.concentrationChecks ?? (f.concentrationDC ? [f.concentrationDC] : [])), Math.min(30, Math.max(10, Math.floor(amount / 2)))];
      f.concentrationDC = f.concentrationChecks[0];
    }
  }
  persistVitals(db, f);
  if (!loss && (victim?.guard.after?.length || amount > 0)) noteDamage({ ...(victim?.guard.after?.length && { after: victim.guard.after }), targetId: f.id, amount, mainType: mainType(rolled ?? victim?.parts ?? parts), types: parts.filter(part => part.amount > 0).map(part => damageTypeName(part.type)), hpBefore: before, ...(cause?.attack && { attack: true, melee: cause.melee === true }) });
  return parts;
}

// The type of the largest part before reductions; the first one when they are equal.
const mainType = parts => damageTypeName(parts.reduce((best, part) => part.amount > best.amount ? part : best).type);
// Hit Points lost without damage: no Temporary Hit Points, defences or reactions.
export function loseHitPoints(db, f, amount) {
  if (f.hp > 0) damage(db, f, amount, false, null, true, null, { loss: true });
}

// The attacker decides before the damage lands; it covers every part of this action.
export function spare(b, target, body, allowed) {
  requireValue(body.knockOut == null || typeof body.knockOut === 'boolean', 'Niepoprawny wybór ogłuszenia.');
  if (!body.knockOut) return;
  requireValue(allowed, 'Ogłuszyć można tylko atakiem wręcz.');
  target.sparing = true;
}

export function finishSparing(b) {
  for (const f of b.fighters) {
    if (f.sparing && knockedOut(f)) log(b, `${f.name} traci przytomność zamiast zginąć.`);
    delete f.sparing;
  }
}
