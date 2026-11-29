import { barbarianResistance, rageDamageTypes } from '../shared/barbarian.mjs';
import { hasCondition } from '../shared/conditions.mjs';
import { defendSpellDamage } from '../shared/spell-damage.mjs';
import { strongestEffects, timedResistance } from '../shared/timed-effects.mjs';
import { damageTypeName, warlockResistance } from '../shared/warlock.mjs';
import { draconicOriginDamageTypes, hasDraconicOrigin } from '../shared/monster-usage.mjs';

const hasType = (types, type) => types?.some(entry => damageTypeName(entry) === type);
const blessedWeaponVulnerability = 'Piercing damage from weapons wielded by creatures under the effect of a Bless spell';
export const defenseFromMultiplier = multiplier => ({ immune: multiplier === 0, resistant: multiplier === 0.5, vulnerable: multiplier === 2 });
export const weaponDamageContext = (attacker, attack) => ({
  ignorePhysicalResistance: attacker.epicOffense,
  blessedWeapon: /^[1-9]\d*$/.test(attack.id) && strongestEffects(attacker.timedEffects).some(effect => effect.spellId === 'bless'),
});

export function damageDefense(fighter, type, manual = {}, { ignorePhysicalResistance = false, blessedWeapon = false } = {}) {
  type = damageTypeName(type);
  const resistant = hasCondition(fighter, 'petrified') || type && (
    timedResistance(fighter, type) || damageTypeName(fighter.damageResistance) === type ||
    hasType(fighter.damageResistances, type) || hasType(fighter.natureSanctuaryResistances, type) ||
    warlockResistance(fighter, type) || barbarianResistance(fighter, type)
  );
  return {
    immune: Boolean(manual.immune || type && hasType(fighter.damageImmunities, type)),
    resistant: Boolean((manual.resistant || resistant) && !(ignorePhysicalResistance && rageDamageTypes.includes(type))),
    vulnerable: Boolean(manual.vulnerable || type && (hasType(fighter.damageVulnerabilities, type)
      || type === 'kłute' && blessedWeapon && fighter.damageVulnerabilities?.includes(blessedWeaponVulnerability))),
  };
}

export function resolveDamageParts(fighter, parts, { saved = false, half = false, manual = {}, alreadyResolved = false, ...context } = {}) {
  if (alreadyResolved) return parts;
  const defenses = Object.fromEntries(parts.map(({ type }) => [type, damageDefense(fighter, type, manual[type], context)]));
  const reduction = (fighter.psiReduction ?? 0) + (fighter.speciesReduction ?? 0);
  fighter.psiReduction = 0;
  fighter.speciesReduction = 0;
  return defendSpellDamage(parts, saved, half, defenses, reduction);
}

export function applyMonsterDefenses(fighter, block) {
  if (!block) return;
  fighter.damageResistances = [...(block.damageResistances ?? [])];
  if (hasDraconicOrigin(block) && draconicOriginDamageTypes.includes(fighter.draconicDamageType)) {
    fighter.damageResistances.push(fighter.draconicDamageType);
  }
  fighter.damageImmunities = block.damageImmunities ?? [];
  fighter.damageVulnerabilities = block.damageVulnerabilities ?? [];
}
