import { RuleError } from './errors.mjs';
import definitions from './statistics.json' with { type: 'json' };
import beasts from './beast-forms.json' with { type: 'json' };
const dominate = { concentration: true, targets: 1, save: 'wis', condition: 'charmed', dominate: true, requiresSight: true, dismissible: true };
// SRD 5.2 pp. 106, 179: different spells combine; strongest/latest same spell wins.
export const timedSpellDefinitions = {
  'protection-from-energy': { seconds: 3600, concentration: true, targets: 1, willingOnly: true, energyProtection: true, effectOptions: ['Acid', 'Cold', 'Fire', 'Lightning', 'Thunder'] },
  darkvision: { seconds: 28800, targets: 1, willingOnly: true, darkvision: 150 },
  'spider-climb': { seconds: 3600, concentration: true, targets: 1, targetsPerLevel: 1, willingOnly: true, spiderClimb: true },
  'death-ward': { seconds: 28800, targets: 1, deathWard: true },
  'feather-fall': { seconds: 60, targets: 5, fallProtection: true },
  'armor-of-agathys': { seconds: 3600, self: true, targets: 1, armorOfAgathys: true },
  'fire-shield': { seconds: 600, self: true, targets: 1, fireShield: true, effectOptions: ['warm', 'chill'] },
  sanctuary: { seconds: 60, targets: 1, ward: true },
  fly: { seconds: 600, concentration: true, targets: 1, targetsPerLevel: 1, flySpeed: 60, hover: true },
  'enlarge-reduce': { seconds: 60, concentration: true, targets: 1, save: 'con', optionalSave: true, effectOptions: ['enlarge', 'reduce'], sizeChange: true, requiresSight: true },
  haste: { seconds: 60, concentration: true, targets: 1, acBonus: 2, speedMultiplier: 2, haste: true, dexAdvantage: true },
  slow: { seconds: 60, concentration: true, targets: 6, save: 'wis', repeatSave: 'wis', acBonus: -2, speedMultiplier: 0.5, slow: true },
  'color-spray': { seconds: 6, endPhase: 'end', dismissible: false, targets: 50, save: 'con', condition: 'blinded' },
  'blindness-deafness': { seconds: 60, targets: 1, targetsPerLevel: 1, save: 'con', conditionOptions: ['blinded', 'deafened'], repeatSave: 'con' },
  'hold-monster': { seconds: 60, concentration: true, targets: 1, targetsPerLevel: 1, save: 'wis', condition: 'paralyzed', repeatSave: 'wis' },
  'hold-person': { seconds: 60, concentration: true, targets: 1, targetsPerLevel: 1, save: 'wis', condition: 'paralyzed', repeatSave: 'wis', humanoid: true },
  'power-word-stun': { seconds: null, hostile: true, dismissible: false, targets: 1, condition: 'stunned', repeatSave: 'con', hpThreshold: 150 },
  // The caster gives orders; damage brings a new save, see server/reactions/companions.mjs.
  'dominate-beast': { ...dominate, seconds: 60, longer: { 5: 600, 6: 3600, 7: 28800 }, creature: 'Beast' },
  'dominate-person': { ...dominate, seconds: 60, longer: { 6: 600, 7: 3600, 8: 28800 }, creature: 'Humanoid' },
  'dominate-monster': { ...dominate, seconds: 3600, longer: { 9: 28800 } },
  bless: { seconds: 60, concentration: true, targets: 3, targetsPerLevel: 1, attackDie: 4, saveDie: 4 },
  bane: { seconds: 60, concentration: true, targets: 3, targetsPerLevel: 1, save: 'cha', attackPenaltyDie: 4, savePenaltyDie: 4 },
  'shield-of-faith': { seconds: 600, concentration: true, targets: 1, acBonus: 2 },
  longstrider: { seconds: 3600, targets: 1, targetsPerLevel: 1, speedBonus: 10 },
  stoneskin: { seconds: 3600, concentration: true, targets: 1, resistances: ['obuchowe', 'kłute', 'cięte'] },
  barkskin: { seconds: 3600, targets: 1, minimumAc: 17 },
  'mage-armor': { seconds: 28800, targets: 1, mageArmor: true },
  'entropic-embrace': { seconds: 60, self: true, targets: 1, voidTouch: true, voidCalm: true },
  'elminster-s-effulgent-spheres': { seconds: 3600, self: true, targets: 1, spheres: 6 },
  'fount-of-moonlight': { seconds: 600, concentration: true, self: true, targets: 1, resistances: ['promieniste'], moonlight: true },
  'alustriel-s-mooncloak': { seconds: 60, concentration: true, targets: 50, resistances: ['zimno', 'błyskawice', 'promieniste'], cover: 2, mooncloak: true },
  'holy-star-of-mystra': { seconds: 60, concentration: true, self: true, targets: 1, cover: 5, holyStar: true },
  aid: { seconds: 28800, targets: 3, hpBonus: 5, hpPerLevel: 5 },
  'tortoise-shell': { seconds: 60, concentration: true, targets: 1, willingOnly: true, shell: true },
  // Bonuses to tests: a die, a number, Advantage or Disadvantage. Each is one field here.
  guidance: { seconds: 60, concentration: true, targets: 1, willingOnly: true, checkDie: 4, choice: 'skill', effectOptions: definitions.skills.map(skill => skill.id) },
  'enhance-ability': { seconds: 3600, concentration: true, targets: 1, targetsPerLevel: 1, choice: 'checkAdvantage', effectOptions: ['str', 'dex', 'int', 'wis', 'cha'], choicePerTarget: true },
  'pass-without-trace': { seconds: 3600, concentration: true, targets: 50, withCaster: true, skillBonus: { stealth: 10 } },
  'faerie-fire': { seconds: 60, concentration: true, targets: 50, save: 'dex', outlined: true },
  blur: { seconds: 60, concentration: true, self: true, targets: 1, blurred: true },
  // A transformation: the target takes the card of the chosen Beast, see server/transformations.mjs.
  polymorph: { seconds: 3600, concentration: true, targets: 1, save: 'wis', mayAgree: true, requiresSight: true, choice: 'form', effectOptions: beasts.map(beast => beast.id) },
  confusion: { seconds: 60, concentration: true, targets: 50, save: 'wis', repeatSave: 'wis', confusion: true },
};
// Effects of the same kind that are not a whole spell: an ability of a class, a
// reaction, or the part of a spell that lasts after its damage.
const attachedDefinitions = {
  'living-legend': { seconds: 600, self: true, targets: 1, livingLegend: true },
  'beguiling-twist': { seconds: 60, targets: 1, conditionOptions: ['charmed', 'frightened'], repeatSave: 'wis', dismissible: false },
  'power-word-pain': { seconds: 60, targets: 1, condition: 'charmed', repeatSave: 'con', pain: true, speedLimit: 10 },
};
export const timedDefinition = id => timedSpellDefinitions[id] ?? attachedDefinitions[id];
export function strongestEffects(effects = []) {
  const result = new Map();
  for (const effect of effects) {
    const previous = result.get(effect.spellId);
    if (!previous || (effect.potency ?? 0) > (previous.potency ?? 0) || (effect.potency ?? 0) === (previous.potency ?? 0) && effect.createdAt >= previous.createdAt) result.set(effect.spellId, effect);
  }
  return [...result.values()];
}
// Some spells last longer with a higher slot.
export const timedSeconds = (definition, level) => Object.entries(definition?.longer ?? {}).reduce((seconds, [from, longer]) => level >= Number(from) ? longer : seconds, definition?.seconds);
export const timedHpBonus = effects => strongestEffects(effects).reduce((n, e) => n + (e.modifiers.hpBonus ?? 0), 0);
export function timedAc(fighter) {
  if (fighter.ac == null) return null;
  const effects = strongestEffects(fighter.timedEffects);
  let base = fighter.ac;
  if (!fighter.wearingArmor && fighter.dexModifier != null && effects.some(e => e.modifiers.mageArmor)) {
    const mageArmorAc = 13 + fighter.dexModifier + (fighter.equipmentShieldBonus ?? 0) + (fighter.equipmentAcBonus ?? 0) + (fighter.shieldAC ?? 0);
    base = Math.max(base, mageArmorAc);
  }
  base += effects.reduce((n, e) => n + (e.modifiers.acBonus ?? 0) + (e.modifiers.shell ? shellBonus(fighter) : 0), 0);
  return Math.max(base, ...effects.map(e => e.modifiers.minimumAc ?? 0)) + coverBonus(fighter);
}
// Tortoise Shell protects less from a move until the next turn of the creature.
const shellBonus = fighter => fighter.marks?.some(mark => mark.kind === 'shell-moved') ? 1 : 3;
export const timedSpeedLimit = fighter => Math.min(Infinity, ...strongestEffects(fighter.timedEffects).map(e => e.modifiers.speedLimit ?? Infinity));
// Only the best cover counts.
export const coverBonus = fighter => Math.max(fighter.natureSanctuaryCover ? 2 : 0, ...strongestEffects(fighter.timedEffects).map(e => e.modifiers.cover ?? 0));
export const timedSpeedBonus = fighter => (fighter.speciesEffects?.large ? 10 : 0) - (fighter.brutalEffects?.some(e => e.kind === 'hamstring') ? 15 : 0) - (fighter.speciesFrost ? 10 : 0) + strongestEffects(fighter.timedEffects).reduce((n, e) => n + (e.modifiers.speedBonus ?? 0), 0);
export const timedSpeedMultiplier = fighter => strongestEffects(fighter.timedEffects).reduce((n, e) => n * (e.modifiers.speedMultiplier ?? 1), 1);
export const hasTimedModifier = (fighter, key) => strongestEffects(fighter?.timedEffects).some(e => e.modifiers[key]);
export const timedSaveModifier = (fighter, ability) => auraSaveBonus(fighter) + (ability === 'dex' ? coverBonus(fighter) - (hasTimedModifier(fighter, 'slow') ? 2 : 0) : 0);
// Aura of Protection; see server/passives.mjs.
export const auraSaveBonus = fighter => fighter?.auraSave?.bonus ?? 0;
export const timedFlySpeed = fighter => Math.max(fighter.divineForm || fighter.rage?.power === 'falcon' && !fighter.wearingAnyArmor ? fighter.speed ?? 0 : 0, fighter.speciesEffects?.flight || fighter.speciesEffects?.revelation?.form === 'wings' ? fighter.speed ?? 0 : 0, fighter.flySpeed ?? 0, ...strongestEffects(fighter.timedEffects).map(e => e.modifiers.flySpeed ?? 0));
export const timedDarkvision = fighter => Math.max(fighter.darkvision ?? 0, ...strongestEffects(fighter.timedEffects).map(e => e.modifiers.darkvision ?? 0));
export const weaponSizeModifier = fighter => strongestEffects(fighter?.timedEffects).find(e => e.modifiers.sizeDelta)?.modifiers.sizeDelta ?? 0;
export function timedSize(fighter) {
  const sizes = ['Tiny', 'Small', 'Medium', 'Large', 'Huge', 'Gargantuan'];
  const index = sizes.indexOf(fighter.speciesEffects?.large ? 'Large' : fighter.size);
  return index < 0 ? null : sizes[Math.max(0, Math.min(5, index + weaponSizeModifier(fighter)))];
}
export const timedResistance = (fighter, type) => strongestEffects(fighter.timedEffects).some(e => e.modifiers.resistances?.includes(type));
// What a choice made with the spell means, for the list of effects.
const challengeNames = { 0.125: '1/8', 0.25: '1/4', 0.5: '1/2' };
const beastLabel = id => { const beast = beasts.find(beast => beast.id === id); return beast && `${beast.name} · SW ${challengeNames[beast.cr] ?? beast.cr} · ${beast.hp} PW`; };
const labelOf = id => [...definitions.skills, ...definitions.abilities].find(entry => entry.id === id)?.label ?? beastLabel(id) ?? id;
export const effectOptionLabel = labelOf;
export const beastName = id => beasts.find(beast => beast.id === id)?.name ?? id;
export const beastHp = id => beasts.find(beast => beast.id === id)?.hp ?? 0;
// Forms that a target of this Challenge Rating or level can take.
export const formsUpTo = limit => beasts.filter(beast => beast.cr <= limit).map(beast => beast.id);
export const effectNote = ({ modifiers }) => modifiers.form ? beastName(modifiers.form) : modifiers.skill ? labelOf(modifiers.skill) : modifiers.checkAdvantage ? labelOf(modifiers.checkAdvantage) : modifiers.energyProtection ? modifiers.resistances?.join(', ') : '';
// Dice added to a check with the chosen skill.
export const checkDieFor = (fighter, skill) => skill ? strongestEffects(fighter?.timedEffects).filter(e => e.modifiers.checkDie && e.modifiers.skill === skill).map(e => ({ name: e.name, die: e.modifiers.checkDie })) : [];
export const timedSkillBonus = (fighter, skill) => strongestEffects(fighter?.timedEffects).reduce((n, e) => n + (e.modifiers.skillBonus?.[skill] ?? 0), 0);
export function timedRollModifier(fighter, body) {
  let modifier = 0;
  const effects = strongestEffects(fighter.timedEffects);
  for (const [spellId, key, sign] of [['bless', 'blessRoll', 1], ['bane', 'baneRoll', -1]]) {
    if (!effects.some(e => e.spellId === spellId)) continue;
    const roll = body[key];
    if (!Number.isInteger(roll) || roll < 1 || roll > 4) throw new RuleError(`${spellId === 'bless' ? 'Bless' : 'Bane'}: podaj k4.`);
    modifier += sign * roll;
  }
  return modifier;
}
