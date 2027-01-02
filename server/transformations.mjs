import { loseTempHp, poolEnded, unknownSource } from '../shared/temp-hp.mjs';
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
import { druidForms } from '../shared/druid.mjs';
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
  damageResistance: null, sleepImmune: false, species: '', poisonConditionImmune: false, mindWard: false, charmImmune: false, draconicFlightAvailable: false, proneFighting: false, speciesEffects: {},
  ...(f.divineForm && { divineForm: null }), ...(f.arcaneWard && { arcaneWard: null }) });

export const formOf = f => strongestEffects(f.timedEffects).find(effect => effect.modifiers.form);
export function wear(b, f, effect) {
  const card = formCard(effect.modifiers.form), block = card.statBlock, { movement, abilities, senses = {} } = block;
  const mods = Object.fromEntries(Object.entries(abilities).map(([id, value]) => [id, Math.floor((value - 10) / 2)]));
  const ownType = f.creatureType ?? b.monsterStatBlocks?.[f.monsterStatBlockId]?.type ?? null;
  b.monsterStatBlocks = { ...b.monsterStatBlocks, [formBlockId(effect.modifiers.form)]: block };
  const defenses = {};
  f.lastAbilityCheck = null;
  applyMonsterDefenses(defenses, block);
  putOn(f, 'form', { ...(f.characterId && withoutClass(f)), ...defenses, creatureType: ownType, monsterStatBlockId: formBlockId(effect.modifiers.form), ownAttacks: null, multiattack: null, monsterFeatureUses: {}, monsterRechargeChecked: [], monsterLegendarySpent: 0,
    ac: card.ac, speed: movement.walk ?? 0, climbSpeed: movement.climb ?? 0, flySpeed: movement.fly ?? 0, swimSpeed: movement.swim ?? 0, size: block.size, darkvision: senses.darkvision ?? 0, saves: card.saves, notes: '', evasion: null,
    proficiency: block.profBonus, strengthScore: abilities.str, strengthModifier: mods.str, dexModifier: mods.dex, constitutionModifier: mods.con, speciesCon: mods.con, speciesCha: mods.cha, psiInt: mods.int, attackAbilityModifiers: mods, formAbilities: mods,
    formSkills: Object.fromEntries(definitions.skills.map(skill => [skill.id, block.skills?.[skill.id] ?? mods[skill.ability]])),
  }, { effectId: effect.id, id: effect.modifiers.form, name: card.name, spell: effect.name });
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
  const { name, ac, statBlock: { movement, size, abilities, senses = {} } } = formCard(effect.modifiers.form);
  return { name, ac, speed: movement.walk ?? 0, fly: movement.fly, swim: movement.swim, climb: movement.climb ?? 0, size, dex: abilities.dex, darkvision: senses.darkvision ?? 0 };
}

export const formEnded = (f, { name, spell }) => `${f.name}: koniec ${spell} — wraca do własnej postaci (${name}).`;
// What goes on under the form of a character: it gives nothing now, but its time passes.
const ownWings = { flight: 'skrzydła gatunku', revelation: 'Celestial Revelation', large: 'Large Form', stonecunning: 'Stonecunning' };
export function suspended(f) {
  const { rage, wildShape, rageProfile, divineForm, speciesEffects } = f.form?.original ?? {};
  return [rage && `Szał${rageProfile?.persistent ? '' : ` (do końca własnej tury w rundzie ${rage.expiresRound}, chyba że zaatakuje wroga)`}`,
    divineForm && 'Rage of the Gods', wildShape && `Wild Shape: ${druidForms.find(form => form.id === wildShape.formId)?.name ?? wildShape.formId}`,
    ...Object.keys(speciesEffects ?? {}).map(key => ownWings[key])].filter(Boolean);
}
// After every action: who starts or stops being something else.
export function syncForms(db, b, persistVitals, log) {
  for (const f of b.fighters) {
    // The pool of the spell goes with it. Another one, whatever its size, stays.
    if (poolEnded(f.tempHpSource, f.timedEffects)) { loseTempHp(f); persistVitals(db, f); }
    // Just found out, see checkPools. Saved at once, so that the sheet does not know better.
    if (f.tempHpSource?.name === unknownSource.name && !f.tempHpSource.seal) {
      persistVitals(db, f); f.tempHpSource = { ...f.tempHpSource, seal: 'nowe' };
      log(b, `${f.name}: po zmianie wersji aplikacji nie wiadomo, skąd pochodzą tymczasowe PW (${f.tempHp}). Pula zostaje.`);
    }
    // The spell ends early on a target without Temporary Hit Points.
    if (!(f.tempHp > 0)) while (formOf(f)) endForm(db, b, f);
    const effect = formOf(f);
    if (f.form && f.form.effectId !== effect?.id) {
      const ended = formEnded(f, f.form);
      takeOff(f, 'form');
      log(b, ended);
    }
    if (effect && !f.form) { wear(b, f, effect); log(b, `${f.name}: ${effect.name} — postać ${f.form.name}.${f.tempHpSource?.effectId ? '' : ` Zostaje większa dotychczasowa pula tymczasowych PW: ${f.tempHp}.`}`); }
    // A character can enter the battle already changed.
    if (f.form && !b.monsterStatBlocks?.[f.monsterStatBlockId]) b.monsterStatBlocks = { ...b.monsterStatBlocks, [f.monsterStatBlockId]: formCard(f.form.id).statBlock };
  }
}

// What a creature can do with the body of a beast. Everything else belongs to the
// sheet: it cannot speak or cast spells, and its equipment has melded (FORM-01).
const bodily = new Set(['attack', 'damage', 'move', 'stand-up', 'hide', 'search', 'request', 'skip', 'dash', 'dodge', 'disengage', 'help', 'ready', 'first-aid', 'ability-check', 'grapple-escape', 'zone-escape', 'zone-activate', 'repeat-spell',
  'monster-feature', 'monster-recharge', 'monster-multiattack', 'monster-multiattack-step', 'spell-effect', 'spell-attack', 'graze', 'energy-blast', 'holy-star', 'respite',
  // A curse that moves and bonds of the mind: neither needs a voice or hands.
  'hex-transfer', 'dominate-order', 'companion-dismiss', 'companion-recall', 'companion-release', 'companion-senses']);
// Decisions that a creature makes also when it cannot act, but by an ability of its sheet.
export const sheetDecisions = new Set(['bard-font', 'pool-change']);
export const possibleInForm = ({ kind, response }) => bodily.has(kind) && !(kind === 'ready' && response === 'spell');
export const refusedInForm = name => `${name}: w tej postaci nie mówisz, nie rzucasz czarów i nie używasz zdolności ani ekwipunku z karty.`;

// A spell cast before the change works on, unless it needs casting again, speech or
// something this body cannot do. The GM says it once for each spell and form (FORM-05).
const ownSpells = { 'energy-blast': () => 'Elminster’s Effulgent Spheres', 'holy-star': () => 'Holy Star of Mystra', respite: () => 'Alustriel’s Mooncloak',
  'repeat-spell': (b, body) => b.repeatSpells?.find(effect => effect.id === body.effectId)?.name, 'zone-activate': (b, body) => b.spellZones?.find(zone => zone.id === body.zoneId)?.name };
export const spellInForm = (b, f, body) => f?.form && f.characterId && Object.hasOwn(ownSpells, body.kind) ? ownSpells[body.kind](b, body) : null;
export function confirmSpellInForm(f, spell) {
  if (f.form.allowed?.includes(spell)) return;
  agree(confirmed(f, [other(`${f.form.name}: dalsze działanie ${spell} nie wymaga ponownego rzucenia, mówienia ani czynności niemożliwej dla tej bestii.`)], spell), `MG: ${f.form.name} nie może teraz kierować czarem ${spell}.`);
  f.form.allowed = [...(f.form.allowed ?? []), spell];
}

// The sheet outside a battle: the spell on the character can be ended, and what does
// not come from the class, the species, a feat or equipment stays possible.
const sheetInForm = new Set(['end-concentration', 'dismiss-effect', 'spend-hit-die', 'pass-inspiration', 'inspiring-magic', 'companion-dismiss', 'companion-recall', 'companion-release', 'companion-edit']);
export const sheetPossibleInForm = body => sheetInForm.has(body.kind) || body.kind === 'species-outside' && body.ability === 'species-inspiration';
