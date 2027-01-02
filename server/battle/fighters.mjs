import { sheetSource, storeTempHp } from '../temp-hp-sheet.mjs';
import { classLevel, subclassLevel, battleClassLevels } from '../../shared/class-levels.mjs';
import { withClasses, characterById } from '../characters.mjs';
import { storedKnockout } from '../knockout.mjs';
import { check as requireValue } from '../../shared/errors.mjs';
import { isParty } from '../../shared/sides.mjs';
import { bardResources } from '../bard.mjs';
import { defensiveEquipment } from '../armor-class.mjs';
import { itemDefinition } from '../items.mjs';
import { timedHpBonus } from '../../shared/timed-effects.mjs';
import { characterTimedEffects } from '../timed-effects.mjs';
import { warlockProfile } from '../../shared/warlock.mjs';
import { psiResources } from '../psi-warrior.mjs';
import { applyWildShape, wildShapeUses } from '../druid.mjs';
import { formOf, wear } from '../transformations.mjs';
import { druidProfile, druidForms, eligibleDruidForms, landWard } from '../../shared/druid.mjs';
import { fighterProfile } from '../fighter.mjs';
import { rageProfile } from '../../shared/barbarian.mjs';
import { randomUUID } from 'node:crypto';
import { changeReductions } from '../gm-vitals.mjs';
import { statisticsSummary } from '../statistics-summary.mjs';
import { applyEquipmentChange } from '../inventory-equipment.mjs';
import { emptyStatistics } from '../statistics.mjs';
import { characterTraits } from '../../shared/character-traits.mjs';
import { fightingStyleAttackBonus, fightingStyleDamageBonus, selectedFightingStyles, unarmedStrikeProfile } from '../../shared/fighting-style.mjs';
import { resourceState, secondWindMaximum, speciesResourceState } from '../spell-resources.mjs';
import { log } from '../battle-log.mjs';
import { attackSequenceProfile, isMonk, martialArtsDie } from '../attack-sequences.mjs';
import { weaponProficient } from '../../shared/weapon-mastery.mjs';

// A participant of a battle: built from the character sheet and kept in step with it.
export const int = (n, min, max) => Number.isInteger(n) && n >= min && n <= max;
export const fresh = f => {
  delete f.multiattack;
  delete f.pactAttackOnly;
  f.monkBonusAttacksLeft = 0;
  f.attackSpellsUsed = [];
  f.surgeAttackSpellsUsed = [];
  if (f.monsterStatBlockId) { f.monsterLegendarySpent = 0; f.monsterRechargeChecked = []; }
  if (f.shieldAC) { f.ac -= f.shieldAC; f.shieldAC = 0; }
  // A new turn also clears what waits under a form, or it would come back stale.
  const under = f.form?.original;
  if (under) Object.assign(under, { monkBonusAttacksLeft: 0, multiattack: null, ...(under.monsterStatBlockId && { monsterLegendarySpent: 0, monsterRechargeChecked: [] }) });
  return Object.assign(f, { action: '', bonus: '', reaction: '', moved: 0, pounceMoved: 0, extraMove: 0, attacksLeft: 0, usedWeapons: [], usedLightWeapons: [], objectInteractionUsed: false, lightExtraUsed: false, dodge: false, attackRollMade: false, recklessActive: false, frenzyUsed: false, disengaged: false, psiStrikeUsed: false, psiReduction: 0, hasteActionUsed: false, extraFlyMove: 0, extraClimbMove: 0, actionSurgeUsedThisTurn: false, surgeAction: null, surgeAttacksLeft: 0, lastAbilityCheck: null, brutalStrikeUsed: false, divineFuryUsed: false, divineStrikeUsed: false, primalStrikeUsed: false, wildResurgenceUsed: false, epicProwessUsed: false });
};
export const rogueSneakDice = character => Math.ceil(classLevel(character, 'Rogue') / 2);
export const fastHands = character => subclassLevel(character, 'Thief') >= 3;
export const decode = row => row ? JSON.parse(row.data) : null;
export const statsFor = (db, id) => decode(db.prepare('SELECT data FROM character_statistics WHERE character_id = ?').get(id)) ?? emptyStatistics();
function combatGear(db, c, stats, resources = resourceState(db, c.id)) {
  const equipment = defensiveEquipment(db, c.id);
  const s = statisticsSummary(c, stats, equipment);
  const traits = characterTraits(c, stats);
  const styles = selectedFightingStyles(stats.choices);
  const weaponDamageStyles = styles.filter(style => style !== 'two-weapon-fighting');
  const twoWeaponFighting = styles.includes('two-weapon-fighting');
  const attacks = [];
  const equippedWeapons = db.prepare(`SELECT i.id AS itemId, i.name AS itemName, i.source_id AS sourceId, i.slot, i.grip, w.*
    FROM character_items i JOIN weapon_catalog w ON w.id = i.weapon_id WHERE i.character_id = ? AND i.equipped = 1`).all(c.id)
    .map(item => ({ ...item, properties: JSON.parse(item.properties) }));
  const armor = equipment.find(item => item.equipped && item.armorCategory && item.armorCategory !== 'shield');
  const shield = equipment.find(item => item.equipped && item.armorCategory === 'shield');
  const monkMartialArts = isMonk(c) && !armor && !shield && equippedWeapons.every(item => item.type !== 'dystansowa'
    && (item.category === 'simple' || item.properties.includes('lekka')));
  const canBondPact = attackSequenceProfile(c, stats, resources).canBondPact;
  for (const item of equippedWeapons) {
    const properties = item.properties;
    const finesse = properties.some(p => p.startsWith('finezyjna'));
    const strength = s.abilities.str.modifier, dex = s.abilities.dex.modifier;
    const canUseDex = finesse || monkMartialArts;
    const normalAbility = canUseDex ? (strength != null && (dex == null || strength >= dex) ? 'str' : 'dex') : item.type === 'dystansowa' ? 'dex' : 'str';
    const pactEligible = canBondPact;
    const pact = pactEligible && resources.pactWeaponId === String(item.itemId);
    const cha = s.abilities.cha.modifier;
    const ability = pact && cha != null && cha >= (s.abilities[normalAbility].modifier ?? -99) ? 'cha' : normalAbility;
    const mod = s.abilities[ability].modifier;
    if (mod == null || mod === -99) continue;
    const proficient = pact || weaponProficient(traits.weapons, item);
    const versatile = item.grip === 'two' ? properties.find(p => p.startsWith('wszechstronna'))?.match(/(\d+)d(\d+)/) : null;
    const dice = versatile ?? item.damage.match(/(\d+)d(\d+)/);
    const offHand = item.slot === 'off-hand';
    const weapon = { ...item, properties };
    const greatWeaponFighting = item.type !== 'dystansowa' && styles.includes('great-weapon-fighting') &&
      (properties.some(property => property.startsWith('dwuręczna')) || Boolean(versatile));
    const fixedDamage = dice ? 0 : Number(item.damage) || 0;
    const weaponDamageBonus = abilityModifier => abilityModifier + fixedDamage + fightingStyleDamageBonus(weaponDamageStyles, weapon, equippedWeapons, abilityModifier);
    const lightDamageBonus = abilityModifier => weaponDamageBonus(abilityModifier) - (twoWeaponFighting ? 0 : Math.max(0, abilityModifier));
    const extraDamage = itemDefinition(item.sourceId)?.extraDamage;
    const martialDie = monkMartialArts && dice?.[1] === '1' ? Math.max(Number(dice[2]), martialArtsDie(classLevel(c, 'Monk'))) : Number(dice?.[2] ?? 0);
    attacks.push({ greatWeaponFighting, reach: properties.includes('zasięg') ? 10 : 5, roots: item.type !== 'dystansowa' && (properties.some(p => p.startsWith('ciężka')) || properties.some(p => p.startsWith('wszechstronna'))), melee: item.type !== 'dystansowa', ability, finesse: canUseDex || pact && item.type !== 'dystansowa', strengthBonus: strength == null ? null : strength + (proficient ? s.proficiency : 0) + fightingStyleAttackBonus(styles, weapon), strengthDamageBonus: weaponDamageBonus(strength ?? 0), strengthLightDamageBonus: lightDamageBonus(strength ?? 0), id: String(item.itemId), name: item.sourceId ? item.itemName : item.name, bonus: mod + (proficient ? s.proficiency : 0) + fightingStyleAttackBonus(styles, weapon), dice: dice ? Number(dice[1]) : 0,
      sides: martialDie, damageBonus: weaponDamageBonus(mod), lightDamageBonus: lightDamageBonus(mod), type: item.damage_type,
      ...(pactEligible && { pactEligible, pact }),
      ...(extraDamage && { extraDamage }),
      ...(isMonk(c) && item.type !== 'dystansowa' && (item.category === 'simple' || properties.includes('lekka')) && { monk: true }),
      light: properties.includes('lekka'), offHand, mastery: (stats.choices?.weaponMastery ?? []).includes(item.id) ? item.mastery : null, nick: item.mastery === 'Nick' && (stats.choices?.weaponMastery ?? []).includes(item.id), disadvantage: Boolean(s.d20StrengthDexDisadvantage || (properties.includes('ciężka') && (stats.values[item.type === 'dystansowa' ? 'dex' : 'str'] ?? 0) < 13)) });
  }
  const strength = s.abilities.str.modifier, dex = s.abilities.dex.modifier;
  const unarmedAbility = monkMartialArts && dex != null && (strength == null || dex > strength) ? 'dex' : 'str';
  const unarmedMod = s.abilities[unarmedAbility].modifier;
  if (unarmedMod !== null) {
    const unarmed = unarmedStrikeProfile(styles, equippedWeapons, Boolean(shield), unarmedMod, traits.feats.includes('Tavern Brawler'));
    const martial = monkMartialArts ? { dice: 1, sides: Math.max(unarmed.sides, martialArtsDie(classLevel(c, 'Monk'))), damageBonus: unarmedMod,
      finesse: strength != null, strengthBonus: strength == null ? null : strength + s.proficiency, strengthDamageBonus: strength } : {};
    attacks.push({ melee: true, id: 'unarmed', ability: unarmedAbility, name: 'Cios bez broni', bonus: unarmedMod + s.proficiency, ...unarmed, ...martial, type: 'obuchowe', light: false });
  }
  // Polearm Master: a strike with the other end after an attack with such a weapon.
  if (traits.feats.includes('Polearm Master')) for (const a of attacks) if (a.melee && polearm(equippedWeapons.find(w => String(w.itemId) === a.id))) a.poleStrike = true;
  const gear = { attacks, monkMartialArts, ac: s.ac, speed: s.speed ?? 0, wearingArmor: Boolean(armor), wearingAnyArmor: Boolean(armor),
    equipmentShieldBonus: s.untrainedShield ? 0 : Number.parseInt(shield?.armorClass ?? '0', 10) || 0,
    equipmentAcBonus: s.equipmentAcBonus, stealthDisadvantage: Boolean(s.stealthDisadvantage), untrainedArmor: Boolean(s.untrainedArmor),
    climbSpeed: traits.climbSpeed == null ? 0 : s.speed, swimSpeed: traits.swimSpeed == null ? 0 : s.speed };
  return { gear, s, traits, styles };
}

// Quarterstaff, Spear, or a melee weapon with Heavy and Reach.
export function polearm(weapon) {
  const has = name => (typeof weapon?.properties === 'string' ? JSON.parse(weapon.properties) : weapon?.properties ?? []).some(p => p.startsWith(name));
  return ['quarterstaff', 'spear'].includes(weapon?.id) || Boolean(weapon) && weapon.type !== 'dystansowa' && has('ciężka') && has('zasięg');
}

// "known" is a character outside any session.
export function characterFighter(db, sessionId, memberId, known = null) {
  const c = memberId == null && known ? { ...known, memberId } : withClasses(db, db.prepare(`SELECT c.*, m.id AS memberId FROM characters c JOIN game_members m ON m.character_id = c.id
    JOIN session_participants p ON p.member_id = m.id WHERE p.session_id = ? AND m.id = ? AND m.status = 'accepted'`).get(sessionId, memberId));
  requireValue(c, 'Wybrana postać nie uczestniczy w sesji.');
  const timedEffects = characterTimedEffects(db, c.id);
  const stats = statsFor(db, c.id);
  const resources = resourceState(db, c.id);
  const { gear, s, traits, styles } = combatGear(db, c, stats, resources);
  requireValue(s.hp !== null && s.maxHp !== null && s.ac !== null, `Uzupełnij PW i KP postaci ${c.name} przed walką.`);
  const secondWindMax = secondWindMaximum(c);
  const speciesResources = speciesResourceState(db, c.id, c);
  const fighter = fresh({ id: randomUUID(), name: c.name, memberId, characterId: c.id, ownerId: c.user_id, level: c.level, ...(c.classes && { classLevels: battleClassLevels(c) }), timedEffects, appliedTimedHpBonus: timedHpBonus(timedEffects), hp: s.hp, maxHp: s.maxHp + timedHpBonus(timedEffects), tempHp: s.tempHp ?? 0, ...(s.tempHp > 0 && stats.tempHpSource && { tempHpSource: sheetSource(db, c.id, stats) }), knockedOut: storedKnockout(resources, s.hp),
    ...gear, ...attackSequenceProfile(c, stats, resources), dexModifier: s.abilities.dex.modifier, sneakAttackDice: rogueSneakDice(c), fastHands: fastHands(c),
    conditionSources: resources.conditionSources ?? [], exhaustion: resources.exhaustion ?? 0, seenInvisibleIds: [], manualConditions: resources.manualConditions ?? [], prone: resources.prone === true, concentrationKey: resources.concentrationKey ?? null, saves: s.savingThrows, notes: '', concentration: resources.concentration ?? null,
    ...(resources.arcaneWard && { arcaneWard: { ...resources.arcaneWard } }), ...(resources.hpDebts && { hpDebts: resources.hpDebts }),
    divineSense: resources.divineSense?.expiresAt > Date.now() ? resources.divineSense : null,
    wildShapeUses: wildShapeUses(c, resources), wildCompanion: resources.wildCompanion ?? null,
    bard: bardResources(c, s.abilities.cha.modifier, resources),
    ...(traits.feats.includes('Alert') && { alert: true }), ...(traits.feats.includes('Survivor') && { hypervigilant: true }), ...(traits.feats.includes('War Caster') && { concentrationAdvantage: true }), epicBoons: traits.feats.filter(name => name.startsWith('Boon of ')), epicOffense: traits.feats.includes('Boon of Irresistible Offense'), epicOffenseScore: stats.values[(stats.levelFeats ?? []).find(f => f.name === 'Boon of Irresistible Offense')?.ability ?? 'str'], epicNightSpirit: traits.feats.includes('Boon of the Night Spirit'), proficiency: s.proficiency, strengthScore: stats.values.str, strengthModifier: s.abilities.str.modifier, attackAbilityModifiers: Object.fromEntries(Object.entries(s.abilities).map(([id, a]) => [id, a.modifier])), zealotDiceSpent: resources.zealotDiceSpent ?? 0, rageProfile: rageProfile(c), rageUses: Math.min(rageProfile(c).max, resources.rageUses ?? rageProfile(c).max), relentlessRageDC: resources.relentlessRageDC ?? 10, rageRecoveryOffered: rageProfile(c).persistent && resources.persistentRageAvailable !== false,
    ...psiResources(c, resources), psiInt: s.abilities.int.modifier,
    secondWindUses: secondWindMax ? Math.min(secondWindMax, resources.secondWindUses ?? secondWindMax) : 0, secondWindMax,
    fighter: fighterProfile(c, resources), constitutionModifier: s.abilities.con.modifier,
    actionSurgeMax: fighterProfile(c).surgeMax, actionSurgeUses: fighterProfile(c, resources).surgeUses,
    adrenalineRushUses: speciesResources.adrenalineRushUses, adrenalineRushMax: speciesResources.maxAdrenalineRush,
    relentlessEnduranceAvailable: speciesResources.relentlessEnduranceAvailable,
    breathWeaponUses: speciesResources.breathWeaponUses, breathWeaponMax: speciesResources.maxBreathWeapon,
    breathWeaponDamage: speciesResources.breathWeaponDamage, breathWeaponType: speciesResources.breathWeaponType,
    breathWeaponDC: speciesResources.maxBreathWeapon && s.abilities.con.modifier !== null ? 8 + s.abilities.con.modifier + s.proficiency : null,
    goliathAncestry: speciesResources.goliathAncestry, giantAncestryUses: speciesResources.giantAncestryUses, giantAncestryMax: speciesResources.maxGiantAncestry,
    largeFormAvailable: speciesResources.largeFormAvailable,
    warlockResistance: warlockProfile(c, stats.values.cha, resources).resistance, thoughtShield: warlockProfile(c, stats.values.cha, resources).thoughtShield, warlockBond: warlockProfile(c, stats.values.cha, resources).awakenedMind, hex: resources.hex?.expiresAt > Date.now() && resources.concentration === resources.hex.name ? { ...resources.hex, defeatedRound: resources.hex.targetDefeated ? 0 : resources.hex.defeatedRound } : null,
    damageResistance: traits.ancestry?.damageType ?? traits.fiendishLegacy?.damageType ?? null,
    sleepImmune: traits.sleepImmune, carryingCapacity: traits.carryingCapacity, species: c.species, speciesCon: s.abilities.con.modifier, speciesCha: s.abilities.cha.modifier, damageResistances: traits.damageResistances, poisonConditionImmune: Boolean(landWard(c, stats.spells.choices)), speciesEffects: resources.speciesEffects ?? {},
    ...(subclassLevel(c, 'Fey Wanderer') >= 7 && { mindWard: true }), ...(subclassLevel(c, 'Archfey Patron') >= 10 && { charmImmune: true }),
    creatureType: traits.creatureType, darkvision: traits.darkvision, size: traits.size,
    draconicFlightAvailable: speciesResources.draconicFlightAvailable,
    proneFighting: styles.includes('prone-fighting'), ...keenSight(traits, styles, stats),
    deathSuccesses: s.deathSuccesses ?? 0, deathFailures: s.deathFailures ?? 0 });
  const form = druidForms.find(form => form.id === resources.wildShape?.formId);
  if (druidProfile(c).max && form && eligibleDruidForms(c).some(f => f.id === form.id) && resources.wildShape.expiresAt > Date.now()) applyWildShape(fighter, form, c, stats, resources.wildShape);
  const changed = fighter.tempHp > 0 && formOf(fighter);
  if (changed) wear({}, fighter, changed);
  return { fighter, initiativeModifier: changed ? fighter.dexModifier : s.initiative };
}

// Blindsight or Truesight in feet: such a creature sees through Blur.
const keenSight = (traits, styles, stats) => { const feet = Math.max(traits.feats.includes('Boon of Truesight') ? 60 : 0, stats.traits?.invocations?.includes('witch-sight') ? 30 : 0, styles.includes('blind-fighting') ? 10 : 0); return feet ? { keenSight: feet } : {}; };

export function refreshCombatGear(db, actor) {
  const character = characterById(db, actor.characterId);
  const { gear } = combatGear(db, character, statsFor(db, actor.characterId));
  Object.assign(actor, gear);
  return gear;
}

// Values taken from the sheet, after an ability score or the Hit Point maximum changed.
const sheetValues = ['attacks', 'saves', 'dexModifier', 'constitutionModifier', 'strengthScore', 'strengthModifier', 'attackAbilityModifiers',
  'speciesCon', 'speciesCha', 'psiInt', 'breathWeaponDC', 'epicOffenseScore', 'carryingCapacity', 'bard', 'maxHp'];
export function changeReducedValues(db, b, f, body) {
  requireValue(f?.characterId && f.deathFailures < 3, 'Wybierz żywą postać gracza.');
  requireValue(!f.wildShape && !f.form, 'Cechy zmienisz po powrocie do własnej postaci.');
  const { note } = changeReductions(db, f.characterId, body);
  const { fighter } = characterFighter(db, b.sessionId, f.memberId);
  for (const key of sheetValues) f[key] = fighter[key];
  f.ac = fighter.ac + (f.shieldAC || 0);
  f.hp = Math.min(f.hp, f.maxHp);
  persistVitals(db, f);
  log(b, `${f.name}: ${note}.`);
}

export function changeCombatGear(db, b, actor, plan, reason) {
  actor.usedLightWeapons ??= actor.usedWeapons.filter(id => actor.attacks.some(attack => attack.id === id && attack.light));
  applyEquipmentChange(db, plan);
  refreshCombatGear(db, actor);
  log(b, `${actor.name}: ${plan.change === 'equip' ? 'wyposaża' : 'chowa'} ${plan.item.name} (${reason}).`);
}
export function persistVitals(db, f) {
  if (!f.characterId) return;
  const stats = statsFor(db, f.characterId);
  storeTempHp(db, f.characterId, stats, f);
  Object.assign(stats.values, { hp: f.hp, deathSuccesses: f.deathSuccesses, deathFailures: f.deathFailures });
  db.prepare(`INSERT INTO character_statistics (character_id, data) VALUES (?, ?)
    ON CONFLICT(character_id) DO UPDATE SET data = excluded.data`).run(f.characterId, JSON.stringify(stats));
}
// The caster of Dominate who can give orders to this creature now.
export function masterIn(b, f) {
  const effect = f?.timedEffects?.find(effect => effect.modifiers.dominate), master = effect && b.fighters.find(other => other.id === effect.sourceFighterId);
  return master && master !== f && master.hp > 0 && master.concentrationKey === effect.concentrationKey ? master : null;
}
// Who decides for a creature: its player, the owner of a summoned one, or the GM.
// Whoever dominates a character can carry out an order, so the player cannot refuse it.
export function controls(b, f, user, gm) {
  const master = f.characterId && masterIn(b, f);
  if (master && (isParty(master) ? master.ownerId === user.id : gm)) return true;
  if (f.characterId) return f.ownerId === user.id;
  return Boolean(gm) || f.ownerId === user.id;
}
export const takesPart = (db, sessionId, f) => !f.characterId || Boolean(db.prepare(`SELECT 1 FROM session_participants p JOIN game_members m ON m.id = p.member_id
  WHERE p.session_id = ? AND p.member_id = ? AND m.character_id = ? AND m.status = 'accepted'`).get(sessionId, f.memberId, f.characterId));
