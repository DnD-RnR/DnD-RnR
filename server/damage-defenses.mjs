import { marksOf } from './reactions/marks.mjs';
import { barbarianResistance, rageDamageTypes } from '../shared/barbarian.mjs';
import { hasCondition } from '../shared/conditions.mjs';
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
  const marked = kind => marksOf(fighter, kind).some(mark => mark.types.includes('all') || mark.types.includes(type));
  const resistant = marked('resist') || hasCondition(fighter, 'petrified') || type && (
    timedResistance(fighter, type) || damageTypeName(fighter.damageResistance) === type ||
    hasType(fighter.damageResistances, type) || hasType(fighter.natureSanctuaryResistances, type) ||
    warlockResistance(fighter, type) || barbarianResistance(fighter, type)
  );
  return {
    immune: Boolean(manual.immune || marked('immune') || type && hasType(fighter.damageImmunities, type)),
    resistant: Boolean((manual.resistant || resistant) && !(ignorePhysicalResistance && rageDamageTypes.includes(type))),
    vulnerable: Boolean(manual.vulnerable || type && (hasType(fighter.damageVulnerabilities, type)
      || type === 'kłute' && blessedWeapon && fighter.damageVulnerabilities?.includes(blessedWeaponVulnerability))),
  };
}

export function applyMonsterDefenses(fighter, block) {
  if (!block) return;
  fighter.damageResistances = [...(block.damageResistances ?? [])];
  if (hasDraconicOrigin(block) && draconicOriginDamageTypes.includes(fighter.draconicDamageType)) {
    fighter.damageResistances.push(fighter.draconicDamageType);
  }
  fighter.damageImmunities = block.damageImmunities ?? [];
  fighter.conditionImmunities = block.conditionImmunities ?? [];
  fighter.damageVulnerabilities = block.damageVulnerabilities ?? [];
}
