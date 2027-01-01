import beasts from '../shared/beast-forms.json' with { type: 'json' };
import definitions from '../shared/statistics.json' with { type: 'json' };
import { rageProfile } from '../shared/barbarian.mjs';
import { strongestEffects } from '../shared/timed-effects.mjs';
import { endConcentration } from './concentration.mjs';
import { endTimedCondition } from './conditions.mjs';
import { applyMonsterDefenses } from './damage-defenses.mjs';
import { fighterProfile } from './fighter.mjs';
import { srdMonster } from './monsters.mjs';
import { confirmed, other } from './reactions/facts.mjs';
import { agree } from './reactions/flow.mjs';
import { putOn, takeOff } from './shapes.mjs';
import { check } from '../shared/errors.mjs';

// A creature changed into another one by a spell: its game statistics are those of
// the card, and the class, the species, the feats and the equipment stop working.
// It keeps its Hit Points, its creature type and what already works on it. The spell
// is an ordinary effect with "form"; everything here follows from it, so ending the
// effect in any way brings the creature back.
export const formCard = id => srdMonster(`srd521-${id}`);
export const formBlockId = id => `form:${id}`;
const challenge = text => { const [, a, b = 1] = /^(\d+)(?:\/(\d+))?$/.exec(text ?? '') ?? []; return a == null ? null : a / b; };
// The highest Challenge Rating of a form: that of the target, or its level. Null when
// the application knows neither, and then the GM decides.
export function formLimit(b, f) {
  if (f.characterId) return f.level;
  const blockId = f.form ? f.form.original.monsterStatBlockId : f.monsterStatBlockId;
  return challenge(b.monsterStatBlocks?.[blockId]?.challengeRating);
}
const beastForm = id => beasts.find(beast => beast.id === id);
export function checkForm(b, caster, target, id) {
  const form = beastForm(id), limit = formLimit(b, target);
  check(form, 'Wybierz postać bestii.');
  if (limit != null) check(form.cr <= limit, `${form.name} ma wyższą Skalę Wyzwania, niż pozwala ten cel. Wybierz słabszą bestię.`);
  else agree(confirmed(caster, [other(`${target.name}: Skala Wyzwania albo poziom wynosi co najmniej ${form.cr}.`)], 'Polymorph'), 'MG: cel jest za słaby na tę postać.');
}

// Nothing of the sheet works in the new shape. Fields of the class that stay at zero
// keep the code that reads them simple.
const withoutClass = f => ({ attacks: [], maxAttacks: 1, monkMartialArts: false, wearingArmor: false, wearingAnyArmor: false, equipmentShieldBonus: 0, equipmentAcBonus: 0, stealthDisadvantage: false, untrainedArmor: false,
  attackSpellLevel: null, attackSpellWizard: false, canBondPact: false, pactAttackLimit: 1, pactAttackOnly: null, monkFocusMax: 0, monkFocus: 0, monkFlurryAttacks: 0, monkBonusAttacksLeft: 0, sneakAttackDice: 0, fastHands: false,
  wildShape: null, wildShapeUses: 0, bard: null, alert: false, hypervigilant: false, concentrationAdvantage: false, epicBoons: [], epicOffense: false, epicNightSpirit: false, zealotDiceSpent: 0, rageProfile: rageProfile({ level: f.level }), rage: null, rageUses: 0,
  psiMax: 0, psiUses: 0, telekineticMovementAvailable: false, secondWindUses: 0, secondWindMax: 0, fighter: fighterProfile({ level: f.level }), actionSurgeMax: 0, actionSurgeUses: 0, adrenalineRushUses: 0, adrenalineRushMax: 0,
  relentlessEnduranceAvailable: false, breathWeaponUses: 0, breathWeaponMax: 0, goliathAncestry: null, giantAncestryUses: 0, giantAncestryMax: 0, largeFormAvailable: false, warlockResistance: null, thoughtShield: false,
  damageResistance: null, sleepImmune: false, species: '', poisonConditionImmune: false, mindWard: false, charmImmune: false, draconicFlightAvailable: false, proneFighting: false, lastAbilityCheck: null });

export const formOf = f => strongestEffects(f.timedEffects).find(effect => effect.modifiers.form);
export function wear(b, f, effect) {
  const card = formCard(effect.modifiers.form), block = card.statBlock, { movement, abilities, senses = {} } = block;
  const mods = Object.fromEntries(Object.entries(abilities).map(([id, value]) => [id, Math.floor((value - 10) / 2)]));
  const ownType = f.creatureType ?? b.monsterStatBlocks?.[f.monsterStatBlockId]?.type ?? null;
  b.monsterStatBlocks = { ...b.monsterStatBlocks, [formBlockId(effect.modifiers.form)]: block };
  const defenses = {};
  applyMonsterDefenses(defenses, block);
  putOn(f, 'form', { ...(f.characterId && withoutClass(f)), ...defenses, creatureType: ownType, monsterStatBlockId: formBlockId(effect.modifiers.form), ownAttacks: null, multiattack: null, monsterFeatureUses: {}, monsterRechargeChecked: [], monsterLegendarySpent: 0,
    ac: card.ac, speed: movement.walk ?? 0, climbSpeed: movement.climb ?? 0, flySpeed: movement.fly ?? 0, swimSpeed: movement.swim ?? 0, size: block.size, darkvision: senses.darkvision ?? 0, saves: card.saves, notes: '', evasion: null,
    proficiency: block.profBonus, strengthScore: abilities.str, strengthModifier: mods.str, dexModifier: mods.dex, constitutionModifier: mods.con, speciesCon: mods.con, speciesCha: mods.cha, psiInt: mods.int, attackAbilityModifiers: mods, formAbilities: mods,
    formSkills: Object.fromEntries(definitions.skills.map(skill => [skill.id, block.skills?.[skill.id] ?? mods[skill.ability]])),
  }, { effectId: effect.id, id: effect.modifiers.form, name: card.name, spell: effect.name, tempHp: f.tempHp, ownTempHp: f.tempHp > card.hp });
}

// The spell ends on its only target, so the caster stops concentrating too.
export function endForm(db, b, f) {
  const effect = formOf(f);
  if (!effect) return;
  endTimedCondition(db, f, effect.id);
  const caster = b.fighters.find(other => other.characterId === effect.sourceCharacterId);
  if (caster && effect.concentrationKey && caster.concentrationKey === effect.concentrationKey) endConcentration(db, caster);
}

// The same numbers for the sheet outside a battle.
export function sheetForm(timedEffects) {
  const effect = formOf({ timedEffects });
  if (!effect) return null;
  const { ac, statBlock: { movement, size, abilities, senses = {} } } = formCard(effect.modifiers.form);
  return { ac, speed: movement.walk ?? 0, fly: movement.fly, swim: movement.swim, climb: movement.climb ?? 0, size, dex: abilities.dex, darkvision: senses.darkvision ?? 0 };
}

// After every action: who starts or stops being something else.
export function syncForms(db, b, persistVitals, log) {
  for (const f of b.fighters) {
    let effect = formOf(f);
    // The spell ends early on a target without Temporary Hit Points.
    if (effect && !(f.tempHp > 0)) { endForm(db, b, f); effect = null; }
    // Temporary Hit Points do not add up, so a pool that is larger or has grown comes from another source and outlives the spell.
    if (f.form) { f.form.ownTempHp ||= f.tempHp > f.form.tempHp; f.form.tempHp = f.tempHp; }
    if (f.form && f.form.effectId !== effect?.id) {
      const { name, spell, ownTempHp } = f.form;
      takeOff(f, 'form');
      if (!effect && f.tempHp > 0 && !ownTempHp) { f.tempHp = 0; persistVitals(db, f); }
      log(b, `${f.name}: koniec ${spell} — wraca do własnej postaci (${name}).`);
    }
    if (effect && !f.form) { wear(b, f, effect); log(b, `${f.name}: ${effect.name} — postać ${f.form.name}.`); }
    // A character can enter the battle already changed.
    if (f.form && !b.monsterStatBlocks?.[f.monsterStatBlockId]) b.monsterStatBlocks = { ...b.monsterStatBlocks, [f.monsterStatBlockId]: formCard(f.form.id).statBlock };
  }
}

// What a creature can do with the body of a beast. Everything else belongs to the
// sheet: it cannot speak or cast spells, and its equipment has melded.
const bodily = new Set(['attack', 'damage', 'move', 'stand-up', 'hide', 'search', 'request', 'skip', 'dash', 'dodge', 'disengage', 'help', 'ready', 'first-aid', 'ability-check', 'grapple-escape', 'zone-escape', 'zone-activate', 'repeat-spell',
  'monster-feature', 'monster-recharge', 'monster-multiattack', 'monster-multiattack-step', 'spell-effect', 'spell-attack', 'graze', 'hex-transfer', 'dominate-order', 'energy-blast', 'holy-star', 'respite']);
export const possibleInForm = kind => bodily.has(kind);
