import { knockedOut } from '../../shared/knockout.mjs';
import { knockOut } from '../knockout.mjs';
import { check as requireValue } from '../../shared/errors.mjs';
import { consumeDeathWard } from '../death-ward.mjs';
import { endProtectiveSpell } from '../protective-spells.mjs';
import { damageTypeName } from '../../shared/warlock.mjs';
import { endRage } from '../barbarian.mjs';
import { resourceState, saveResources } from '../spell-resources.mjs';
import { log } from '../battle-log.mjs';
import { resolveDamageParts } from '../damage-defenses.mjs';
import { persistVitals } from './fighters.mjs';

// Damage to one creature and what follows from it at once.
export function damage(db, f, amount, critical = false, damageType = null, alreadyResolved = false, extraDamage = null, defenseContext = {}) {
  damageType = damageTypeName(damageType);
  const rawParts = [{ type: damageType, amount: Math.max(0, amount) }];
  for (const extra of extraDamage ?? []) {
    const type = damageTypeName(extra.type);
    const existing = rawParts.find(part => part.type === type);
    if (existing) existing.amount += extra.amount;
    else rawParts.push({ type, amount: extra.amount });
  }
  const parts = resolveDamageParts(f, rawParts, { alreadyResolved, ...defenseContext });
  amount = parts.reduce((total, part) => total + part.amount, 0);
  if (amount > 0) f.conditionSources = (f.conditionSources ?? []).filter(effect => !effect.turnUndead);
  f.damageTaken = (f.damageTaken ?? Math.max(0, f.maxHp - f.hp)) + amount;
  const before = f.hp;
  const absorbed = Math.min(f.tempHp, amount);
  f.tempHp -= absorbed;
  if (absorbed) delete f.tempHpChoice;
  if (f.tempHp === 0) endProtectiveSpell(db, f, 'armor-of-agathys');
  const remaining = amount - absorbed;
  const spared = f.sparing === true && before > 0 && remaining >= before;
  const excess = spared ? 0 : Math.max(0, remaining - before);
  f.lastDamage = { amount, hpBefore: before, tempHpAbsorbed: absorbed, hpLost: Math.min(before, remaining), excess };
  f.overkillDamage = (f.overkillDamage ?? 0) + excess;
  f.hp = Math.max(0, f.hp - remaining);
  if (spared) { knockOut(f); f.lastDamage.hpLost = before - 1; }
  if (f.revivification) { if (before > 0 && f.hp === 0) { f.hp = Math.min(f.maxHp, f.revivification.hp); f.lastDamage.revivification = true; f.lastDamage.hpLost = Math.max(0, before - f.hp); f.deathFailures = 0; f.deathSuccesses = 0; } f.revivification = null; }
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
  if (f.characterId && amount > 0 && before === 0) {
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
    } else if (!spared) {
      f.concentrationChecks = [...(f.concentrationChecks ?? (f.concentrationDC ? [f.concentrationDC] : [])), Math.min(30, Math.max(10, Math.floor(amount / 2)))];
      f.concentrationDC = f.concentrationChecks[0];
    }
  }
  persistVitals(db, f);
  return parts;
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
