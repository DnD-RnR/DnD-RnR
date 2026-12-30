import { dodgeAttackDisadvantage, dodging } from './dodge.mjs';
import { gainTempHp, swapTempHp } from '../shared/temp-hp.mjs';
import { canKnockOut, knockedOut } from '../shared/knockout.mjs';
import { handleFirstAid, knockOut, storedKnockout, syncKnockouts } from './knockout.mjs';
import { check as requireValue, RuleError, ruleMessage } from '../shared/errors.mjs';
import { resolveOnBehalf } from './on-behalf.mjs';
import { clericResources, handleCleric, syncTurnUndead, validDice } from './cleric.mjs';
import { bardResources, handleBard, restoreInitiativeInspiration } from './bard.mjs';
import { defensiveEquipment, equipmentAcBonus } from './armor-class.mjs';
import { itemDefinition } from './items.mjs';
import { handleEpicBoons, endEpicInvisible } from './epic-boons.mjs';
import { handleBarbarianFeatures, syncBarbarianFeatures, barbarianDamageParts, barbarianHit } from './barbarian-features.mjs';
import { lionDisadvantage, mindlessImmune } from '../shared/barbarian.mjs';
import { handleSpecies, syncSpecies, speciesHit, endSpeciesTurn, bindSpecies, releaseSpecies, endSpeciesHide } from './species.mjs';
import { speciesD20 } from '../shared/species.mjs';
import { handleFalling, syncFallingChecks } from './falling.mjs';
import { consumeDeathWard, instantDeath } from './death-ward.mjs';
import { castingProjection } from './counterspell.mjs';
import { advanceRetaliations, endProtectiveSpell, interceptSanctuary, queueRetaliations } from './protective-spells.mjs';
import { timedSize, timedFlySpeed, weaponSizeModifier } from '../shared/timed-effects.mjs';
import { prepareHasteAction, finishHasteAction, temporalSnapshot, validateSlowActions } from './temporal-actions.mjs';
import { hasTimedModifier } from '../shared/timed-effects.mjs';
import { bindConditionSources, syncSourceConditions, handleSourceConditions } from './source-conditions.mjs';
import { battleMonsterCatalog, monsterAttacks, monsterMultiattack } from './monsters.mjs';
import { cannotHarm, conditionSourcesOf, exhaustionPenalty } from '../shared/conditions.mjs';
import { canSeeConditionTarget, conditionsOf, conditionAttackModifiers, conditionSpeedZero, hasCondition, isIncapacitated } from '../shared/conditions.mjs';
import { persistConditionState, endCondition, syncConditionConsequences } from './conditions.mjs';
import { strongestEffects } from '../shared/timed-effects.mjs';
import { timedDarkvision, timedAc, timedHpBonus, timedRollModifier } from '../shared/timed-effects.mjs';
import { bindTimedEffects, characterTimedEffects, releaseTimedEffects, syncTimedEffects } from './timed-effects.mjs';
import { endConcentration } from './concentration.mjs';
import { spellSpeed, spellFlySpeed, spellClimbSpeed, enfeeblementReduction, consumeSpellAttack, endSpellTurn, startSpellTurn, syncSpellConditions, hasSpellCondition, healingBlocked, spellDisadvantage } from './spell-conditions.mjs';
import { handleWarlock, syncHex, reflectThoughtShield, luckBonus } from './warlock-features.mjs';
import { warlockProfile, bondAdvantage, hexActive, damageTypeName } from '../shared/warlock.mjs';
import { psiResources, handlePsi, psionicStrike } from './psi-warrior.mjs';
import { handlePaladin, syncDivineSense, activateVow, syncVows, vowAttackAdvantage } from './paladin.mjs';
import { handleDruid, syncWildShapes, applyWildShape, restoreEvergreen, syncNatureSanctuary, wildShapeUses } from './druid.mjs';
import { handleFiend, recordFiendDefeats } from './warlock.mjs';
import { druidProfile, druidForms, eligibleDruidForms, landWard, isDruid, isMoonDruid } from '../shared/druid.mjs';
import { handleFighter, prepareSurgeAction, finishSurgeAction, fighterIndomitable, fighterProfile, fighterShift, startFighterTurn, endFighterTurn, studiedAdvantage, studiedResult, selectMastery, masteryEffects, grazeOffer, openGraze, masteryAttackFlags, consumeMasteryAttack, clearMasterySource, applyWeaponMastery } from './fighter.mjs';
import { rageProfile, barbarianAttackAdvantage, wolfAttackAdvantage, frenzyDice } from '../shared/barbarian.mjs';
import { handleBarbarian, syncRage, extendRage, endRage, rageAttackDamage, rageEnemy, recordAttackRoll } from './barbarian.mjs';
import { awardInspiration, closeOffers, decideInspiration, inspirationKinds, spareInspirationView } from './inspiration.mjs';
import { isResting } from './rests.mjs';
import { randomUUID } from 'node:crypto';
import { changeReductions, reductionsOf } from './gm-vitals.mjs';
import { statisticsSummary } from './statistics-summary.mjs';
import { canMakeLightAttack } from '../shared/light-attack.mjs';
import { handleMonsterUsage, openLegendaryWindow } from './monster-usage.mjs';
import { applyEquipmentChange, planEquipmentChange } from './inventory-equipment.mjs';
import { emptyStatistics } from './statistics.mjs';
import { characterTraits } from '../shared/character-traits.mjs';
import { fightingStyleAttackBonus, fightingStyleDamageBonus, selectedFightingStyles, unarmedStrikeProfile } from '../shared/fighting-style.mjs';
import { casterData, publicCaster, resourceState, saveResources, secondWindMaximum, speciesResourceState, proficiencyBonus } from './spell-resources.mjs';
import { handleCombatSpell } from './spell-combat.mjs';
import { beginDelayedSpellDamage, dueSpellDamage, syncDelayedSpellDamage } from './delayed-spells.mjs';
import { dueStartZoneEvents, beginStartZoneEvent, beginZoneDamage, dueZoneDamage, handleSpellZone, restoreSpellZones, syncSpellZones, zoneMovementDue } from './spell-zones.mjs';
import { handleRepeatSpell, restoreRepeatSpells, syncRepeatSpells } from './repeat-spells.mjs';
import { log, readBattleLog, reconcileAttackMiss, saveBattleLog } from './battle-log.mjs';
import { attackSequenceProfile, isMonk, martialArtsDie } from './attack-sequences.mjs';
import { applyMonsterDefenses, defenseFromMultiplier, resolveDamageParts, weaponDamageContext } from './damage-defenses.mjs';
import { weaponProficient } from '../shared/weapon-mastery.mjs';
import { draconicOriginDamageTypes, hasDraconicOrigin } from '../shared/monster-usage.mjs';

const int = (n, min, max) => Number.isInteger(n) && n >= min && n <= max;
const reactionActions = new Set([
  'protection', 'protective-field', 'barb-branches', 'barb-revivification', 'species-stone', 'species-storm',
  'fall-water', 'bard-cutting', 'bard-countercharm', 'casting-pass', 'monster-counterspell-config',
]);
const fresh = f => {
  delete f.multiattack;
  delete f.pactAttackOnly;
  f.monkBonusAttacksLeft = 0;
  f.attackSpellsUsed = [];
  f.surgeAttackSpellsUsed = [];
  if (f.monsterStatBlockId) { f.monsterLegendarySpent = 0; f.monsterRechargeChecked = []; }
  if (f.shieldAC) { f.ac -= f.shieldAC; f.shieldAC = 0; }
  return Object.assign(f, { action: '', bonus: '', reaction: '', reactionDeferred: false, moved: 0, pounceMoved: 0, extraMove: 0, attacksLeft: 0, usedWeapons: [], usedLightWeapons: [], objectInteractionUsed: false, lightExtraUsed: false, dodge: false, attackRollMade: false, recklessActive: false, frenzyUsed: false, disengaged: false, psiStrikeUsed: false, psiReduction: 0, hasteActionUsed: false, extraFlyMove: 0, extraClimbMove: 0, actionSurgeUsedThisTurn: false, surgeAction: null, surgeAttacksLeft: 0, lastAbilityCheck: null, brutalStrikeUsed: false, divineFuryUsed: false, divineStrikeUsed: false, primalStrikeUsed: false, wildResurgenceUsed: false, epicProwessUsed: false });
};
const rogueSneakDice = character => character?.class === 'Łotrzyk (Rogue)' ? Math.ceil(character.level / 2) : 0;
const fastHands = character => Boolean(rogueSneakDice(character) && character.level >= 3 && character.subclass === 'Thief');
const clearProtection = (b, protectorId) => b.fighters.forEach(f => {
  if (Array.isArray(f.protectedBy)) {
    f.protectedBy = f.protectedBy.filter(id => id !== protectorId);
    f.attackDisadvantage = f.protectedBy.length > 0;
  }
});
const decode = row => row ? JSON.parse(row.data) : null;
const statsFor = (db, id) => decode(db.prepare('SELECT data FROM character_statistics WHERE character_id = ?').get(id)) ?? emptyStatistics();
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
    const martialDie = monkMartialArts && dice?.[1] === '1' ? Math.max(Number(dice[2]), martialArtsDie(c.level)) : Number(dice?.[2] ?? 0);
    attacks.push({ greatWeaponFighting, reach: properties.includes('zasięg') ? 10 : 5, roots: item.type !== 'dystansowa' && (properties.some(p => p.startsWith('ciężka')) || properties.some(p => p.startsWith('wszechstronna'))), melee: item.type !== 'dystansowa', ability, finesse: canUseDex || pact && item.type !== 'dystansowa', strengthBonus: strength == null ? null : strength + (proficient ? s.proficiency : 0) + fightingStyleAttackBonus(styles, weapon), strengthDamageBonus: weaponDamageBonus(strength ?? 0), strengthLightDamageBonus: lightDamageBonus(strength ?? 0), id: String(item.itemId), name: item.sourceId ? item.itemName : item.name, bonus: mod + (proficient ? s.proficiency : 0) + fightingStyleAttackBonus(styles, weapon), dice: dice ? Number(dice[1]) : 0,
      sides: martialDie, damageBonus: weaponDamageBonus(mod), lightDamageBonus: lightDamageBonus(mod), type: item.damage_type,
      ...(pactEligible && { pactEligible, pact }),
      ...(extraDamage && { extraDamage }),
      light: properties.includes('lekka'), offHand, mastery: (stats.choices?.weaponMastery ?? []).includes(item.id) ? item.mastery : null, nick: item.mastery === 'Nick' && (stats.choices?.weaponMastery ?? []).includes(item.id), disadvantage: Boolean(s.d20StrengthDexDisadvantage || (properties.includes('ciężka') && (stats.values[item.type === 'dystansowa' ? 'dex' : 'str'] ?? 0) < 13)) });
  }
  const strength = s.abilities.str.modifier, dex = s.abilities.dex.modifier;
  const unarmedAbility = monkMartialArts && dex != null && (strength == null || dex > strength) ? 'dex' : 'str';
  const unarmedMod = s.abilities[unarmedAbility].modifier;
  if (unarmedMod !== null) {
    const unarmed = unarmedStrikeProfile(styles, equippedWeapons, Boolean(shield), unarmedMod, traits.feats.includes('Tavern Brawler'));
    const martial = monkMartialArts ? { dice: 1, sides: Math.max(unarmed.sides, martialArtsDie(c.level)), damageBonus: unarmedMod,
      finesse: strength != null, strengthBonus: strength == null ? null : strength + s.proficiency, strengthDamageBonus: strength } : {};
    attacks.push({ melee: true, id: 'unarmed', ability: unarmedAbility, name: 'Cios bez broni', bonus: unarmedMod + s.proficiency, ...unarmed, ...martial, type: 'obuchowe', light: false });
  }
  const gear = { attacks, monkMartialArts, ac: s.ac, speed: s.speed ?? 0, wearingArmor: Boolean(armor), wearingAnyArmor: Boolean(armor),
    equipmentShieldBonus: s.untrainedShield ? 0 : Number.parseInt(shield?.armorClass ?? '0', 10) || 0,
    equipmentAcBonus: s.equipmentAcBonus, protectionAvailable: Boolean(shield) && styles.includes('protection'),
    climbSpeed: traits.climbSpeed == null ? 0 : s.speed, swimSpeed: traits.swimSpeed == null ? 0 : s.speed };
  return { gear, s, traits, styles };
}

function characterFighter(db, sessionId, memberId) {
  const c = db.prepare(`SELECT c.*, m.id AS memberId FROM characters c JOIN game_members m ON m.character_id = c.id
    JOIN session_participants p ON p.member_id = m.id WHERE p.session_id = ? AND m.id = ? AND m.status = 'accepted'`).get(sessionId, memberId);
  requireValue(c, 'Wybrana postać nie uczestniczy w sesji.');
  const timedEffects = characterTimedEffects(db, c.id);
  const stats = statsFor(db, c.id);
  const resources = resourceState(db, c.id);
  const { gear, s, traits, styles } = combatGear(db, c, stats, resources);
  requireValue(s.hp !== null && s.maxHp !== null && s.ac !== null, `Uzupełnij PW i KP postaci ${c.name} przed walką.`);
  const secondWindMax = secondWindMaximum(c);
  const speciesResources = speciesResourceState(db, c.id, c);
  const fighter = fresh({ id: randomUUID(), name: c.name, memberId, characterId: c.id, ownerId: c.user_id, level: c.level, timedEffects, appliedTimedHpBonus: timedHpBonus(timedEffects), hp: s.hp, maxHp: s.maxHp + timedHpBonus(timedEffects), tempHp: s.tempHp ?? 0, knockedOut: storedKnockout(resources, s.hp),
    ...gear, ...attackSequenceProfile(c, stats, resources), dexModifier: s.abilities.dex.modifier, sneakAttackDice: rogueSneakDice(c), fastHands: fastHands(c),
    conditionSources: resources.conditionSources ?? [], exhaustion: resources.exhaustion ?? 0, seenInvisibleIds: [], manualConditions: resources.manualConditions ?? [], prone: resources.prone === true, concentrationKey: resources.concentrationKey ?? null, saves: s.savingThrows, notes: '', concentration: resources.concentration ?? null,
    divineSense: resources.divineSense?.expiresAt > Date.now() ? resources.divineSense : null,
    wildShapeUses: wildShapeUses(c, resources), wildCompanion: resources.wildCompanion ?? null,
    bard: bardResources(c, s.abilities.cha.modifier, resources),
    epicBoons: traits.feats.filter(name => name.startsWith('Boon of ')), epicOffense: traits.feats.includes('Boon of Irresistible Offense'), epicOffenseScore: stats.values[(stats.levelFeats ?? []).find(f => f.name === 'Boon of Irresistible Offense')?.ability ?? 'str'], epicNightSpirit: traits.feats.includes('Boon of the Night Spirit'), proficiency: s.proficiency, strengthScore: stats.values.str, strengthModifier: s.abilities.str.modifier, attackAbilityModifiers: Object.fromEntries(Object.entries(s.abilities).map(([id, a]) => [id, a.modifier])), zealotDiceSpent: resources.zealotDiceSpent ?? 0, rageProfile: rageProfile(c), rageUses: Math.min(rageProfile(c).max, resources.rageUses ?? rageProfile(c).max), relentlessRageDC: resources.relentlessRageDC ?? 10, rageRecoveryOffered: rageProfile(c).persistent && resources.persistentRageAvailable !== false,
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
    creatureType: traits.creatureType, darkvision: traits.darkvision, size: traits.size,
    draconicFlightAvailable: speciesResources.draconicFlightAvailable,
    proneFighting: styles.includes('prone-fighting'),
    deathSuccesses: s.deathSuccesses ?? 0, deathFailures: s.deathFailures ?? 0 });
  const form = druidForms.find(form => form.id === resources.wildShape?.formId);
  if (druidProfile(c).max && form && eligibleDruidForms(c).some(f => f.id === form.id) && resources.wildShape.expiresAt > Date.now()) applyWildShape(fighter, form, c, stats, resources.wildShape);
  return { fighter, initiativeModifier: s.initiative };
}

function refreshCombatGear(db, actor) {
  const character = db.prepare('SELECT * FROM characters WHERE id = ?').get(actor.characterId);
  const { gear } = combatGear(db, character, statsFor(db, actor.characterId));
  Object.assign(actor, gear);
  return gear;
}

// Values taken from the sheet, after an ability score or the Hit Point maximum changed.
const sheetValues = ['attacks', 'saves', 'dexModifier', 'constitutionModifier', 'strengthScore', 'strengthModifier', 'attackAbilityModifiers',
  'speciesCon', 'speciesCha', 'psiInt', 'breathWeaponDC', 'epicOffenseScore', 'carryingCapacity', 'bard', 'maxHp'];
function changeReducedValues(db, b, f, body) {
  requireValue(f?.characterId && f.deathFailures < 3, 'Wybierz żywą postać gracza.');
  requireValue(!f.wildShape, 'Cechy zmienisz po zakończeniu Wild Shape.');
  const { note } = changeReductions(db, f.characterId, body);
  const { fighter } = characterFighter(db, b.sessionId, f.memberId);
  for (const key of sheetValues) f[key] = fighter[key];
  f.ac = fighter.ac + (f.shieldAC || 0);
  f.hp = Math.min(f.hp, f.maxHp);
  persistVitals(db, f);
  log(b, `${f.name}: ${note}.`);
}

function changeCombatGear(db, b, actor, plan, reason) {
  actor.usedLightWeapons ??= actor.usedWeapons.filter(id => actor.attacks.some(attack => attack.id === id && attack.light));
  applyEquipmentChange(db, plan);
  refreshCombatGear(db, actor);
  log(b, `${actor.name}: ${plan.change === 'equip' ? 'wyposaża' : 'chowa'} ${plan.item.name} (${reason}).`);
}
function persistVitals(db, f) {
  if (!f.characterId) return;
  const stats = statsFor(db, f.characterId);
  Object.assign(stats.values, { hp: f.hp, tempHp: f.tempHp, deathSuccesses: f.deathSuccesses, deathFailures: f.deathFailures });
  db.prepare(`INSERT INTO character_statistics (character_id, data) VALUES (?, ?)
    ON CONFLICT(character_id) DO UPDATE SET data = excluded.data`).run(f.characterId, JSON.stringify(stats));
}
function catalogAttacks(battle, fighter) {
  return monsterAttacks(battle.monsterStatBlocks?.[fighter.monsterStatBlockId]);
}

function spendMonsterAttack(actor, attackId) {
  const plan = actor.multiattack;
  if (!plan?.groups) return;
  // Use a dedicated slot before a slot that accepts multiple attack types.
  const group = plan.groups.find(group => group.count > 0 && group.ids.length === 1 && group.ids.includes(attackId))
    ?? plan.groups.find(group => group.count > 0 && (!attackId || group.ids.includes(attackId)));
  requireValue(group, 'Ten atak nie pasuje do pozostałych ataków z karty potwora.');
  group.count--;
}

function damage(db, f, amount, critical = false, damageType = null, alreadyResolved = false, extraDamage = null, defenseContext = {}) {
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
const takesPart = (db, sessionId, f) => !f.characterId || Boolean(db.prepare(`SELECT 1 FROM session_participants p JOIN game_members m ON m.id = p.member_id
  WHERE p.session_id = ? AND p.member_id = ? AND m.character_id = ? AND m.status = 'accepted'`).get(sessionId, f.memberId, f.characterId));

// The attacker decides before the damage lands; it covers every part of this action.
function spare(b, target, body, allowed) {
  requireValue(body.knockOut == null || typeof body.knockOut === 'boolean', 'Niepoprawny wybór ogłuszenia.');
  if (!body.knockOut) return;
  requireValue(allowed, 'Ogłuszyć można tylko atakiem wręcz.');
  target.sparing = true;
}

function finishSparing(b) {
  for (const f of b.fighters) {
    if (f.sparing && knockedOut(f)) log(b, `${f.name} traci przytomność zamiast zginąć.`);
    delete f.sparing;
  }
}

function removeDeadMonsters(b) {
  const previous = b.fighters;
  const dead = previous.filter(f => !f.characterId && f.hp <= 0);
  if (!dead.length) return;
  const oldTurn = b.turn, current = previous[oldTurn];
  b.defeatedMonsters = [...(b.defeatedMonsters ?? []), ...dead.map(f => ({ id: f.id, name: f.name, damageTaken: f.damageTaken ?? Math.max(0, f.maxHp - f.hp), overkillDamage: f.overkillDamage ?? 0, lastDamage: f.lastDamage ?? null }))];
  for (const f of dead) log(b, `${f.name} umiera i opuszcza pole bitwy.`);
  b.fighters = previous.filter(f => f.characterId || f.hp > 0);
  if (b.pending && dead.some(f => f.id === b.pending.actorId || f.id === b.pending.targetId)) b.pending = null;
  if (!b.fighters.length) { b.active = false; b.turn = 0; log(b, 'Walka zakończona: brak uczestników na polu bitwy.'); return; }
  const currentIndex = b.fighters.findIndex(f => f.id === current.id);
  if (currentIndex >= 0) { b.turn = currentIndex; return; }
  // If the current monster died, start the next surviving participant's turn.
  let nextIndex = (oldTurn + 1) % previous.length;
  while (!b.fighters.some(f => f.id === previous[nextIndex].id)) nextIndex = (nextIndex + 1) % previous.length;
  if (nextIndex <= oldTurn) b.round++;
  b.turn = b.fighters.findIndex(f => f.id === previous[nextIndex].id);
  b.slotCasters = [];
  fresh(b.fighters[b.turn]);
  log(b, `Runda ${b.round}: tura ${b.fighters[b.turn].name}.`);
}

// Deleting a character is refused during a battle, but older records and
// finished battles can still name one that no longer exists.
function removeDeletedCharacters(db, b) {
  const exists = db.prepare('SELECT 1 FROM characters WHERE id = ?');
  const gone = b.fighters.filter(f => f.characterId && !exists.get(f.characterId));
  if (!gone.length) return;
  const previous = b.fighters, oldTurn = b.turn, ids = new Set(gone.map(f => f.id));
  b.fighters = previous.filter(f => !ids.has(f.id));
  for (const f of gone) clearMasterySource(b, f);
  for (const f of gone) log(b, `${f.name} opuszcza walkę: postać została usunięta.`);
  if (!b.fighters.length) { b.active = false; b.turn = 0; b.pending = null; return; }
  const involved = p => p && (ids.has(p.actorId) || ids.has(p.sourceId) || ids.has(p.targetId) || p.targets?.some(t => ids.has(t.id)));
  if (involved(b.pending)) b.pending = null;
  if (involved(b.suspendedAction)) b.suspendedAction = null;
  if (involved(b.retaliationSuspended)) b.retaliationSuspended = null;
  if (!ids.has(previous[oldTurn].id)) { b.turn = b.fighters.findIndex(f => f.id === previous[oldTurn].id); return; }
  let next = (oldTurn + 1) % previous.length;
  while (ids.has(previous[next].id)) next = (next + 1) % previous.length;
  if (next <= oldTurn) b.round++;
  b.turn = b.fighters.findIndex(f => f.id === previous[next].id);
  if (b.active) fresh(b.fighters[b.turn]);
}

// Only on the GM's explicit decision: the battle ends without the remaining
// rolls and damage, so nothing can keep a session open forever.
function discardUnresolved(b) {
  Object.assign(b, { pending: null, suspendedAction: null, legendaryWindow: null, retaliations: [], retaliationSuspended: null, delayedSpellDamage: [] });
  delete b.weaponAfterAttack;
  for (const zone of b.spellZones ?? []) zone.fires = [];
  for (const f of b.fighters) {
    Object.assign(f, { falling: false, fallLiquid: false, concentrationDC: null, concentrationChecks: [], relentlessRagePending: null });
    f.spellConditions = (f.spellConditions ?? []).filter(e => e.kind !== 'heated-metal');
  }
}

function beginNextTurn(db, b) {
  b.legendaryWindow = null;
  b.slotCasters = [];
  // The choice between two pools is open until the end of the character's own turn.
  delete b.fighters[b.turn].tempHpChoice;
  if (++b.turn === b.fighters.length) { b.turn = 0; b.round++; }
  const next = b.fighters[b.turn];
  startSpellTurn(b, next);
  clearProtection(b, next.id);
  clearMasterySource(b, next);
  startFighterTurn(db, b, next, persistVitals, log);
  fresh(next);
  log(b, `Runda ${b.round}: tura ${next.name}.`);
}

// Lasting effects that change attack rolls of the current creature. They depend on
// data the players do not receive, so the server says how many dice to roll.
function attackHints(b, visible) {
  const actor = b.active && b.fighters[b.turn];
  if (!actor || !visible(actor)) return undefined;
  return Object.fromEntries(b.fighters.filter(target => target.id !== actor.id).map(target => {
    const master = masteryAttackFlags(actor, target);
    return [target.id, {
      advantage: Boolean(master.advantage || studiedAdvantage(actor, target) || actor.moonlightStepAdvantage || vowAttackAdvantage(actor, target) || wolfAttackAdvantage(b, actor, target)),
      disadvantage: Boolean(master.disadvantage || lionDisadvantage(b, actor, target)),
    }];
  }).filter(([, hint]) => hint.advantage || hint.disadvantage));
}

export function handleBattles(db, user, path, method, body, send, { reactionsEnabled = false } = {}) {
  const route = path.match(/^\/api\/games\/([1-9]\d*)\/battle(?:\/(start|act|next|end|equipment-preview))?$/);
  if (!route) return false;
  const reply = (status, data) => { send(status, data); return true; };
  const gameId = Number(route[1]), action = route[2];
  const game = db.prepare('SELECT * FROM games WHERE id = ?').get(gameId);
  const gm = game && user.role === 'gm' && game.gm_id === user.id;
  const session = db.prepare('SELECT id FROM game_sessions WHERE game_id = ? AND ended_at IS NULL').get(gameId);
  if (!game || !session) return reply(404, { error: 'Ta sesja gry nie jest aktywna.' });
  const participating = db.prepare(`SELECT 1 FROM session_participants p JOIN game_members m ON m.id = p.member_id JOIN characters c ON c.id = m.character_id
    WHERE p.session_id = ? AND c.user_id = ? AND m.status = 'accepted'`).get(session.id, user.id);
  if (!gm && !participating) return reply(404, { error: 'Nie masz dostępu do tej walki.' });
  if ((!action && method !== 'GET') || (action && method !== 'POST')) return reply(405, { error: 'Niedozwolona metoda.' });
  let battle = decode(db.prepare('SELECT data FROM session_battles WHERE session_id = ?').get(session.id));
  if (battle) {
    battle.reactionsEnabled = reactionsEnabled;
    battle.log = readBattleLog(db, battle);
    removeDeletedCharacters(db, battle);
    for (const fighter of battle.fighters) if (!fighter.characterId) {
      applyMonsterDefenses(fighter, battle.monsterStatBlocks?.[fighter.monsterStatBlockId]);
    }
  }
  if (battle?.active) for (const f of battle.fighters) if (f.characterId) {
    if (f.sneakAttackDice == null || f.fastHands == null) {
      const character = db.prepare('SELECT class, subclass, level FROM characters WHERE id = ?').get(f.characterId);
      f.sneakAttackDice ??= rogueSneakDice(character);
      f.fastHands ??= fastHands(character);
    }
    if (!Object.hasOwn(f, 'attackSpellLevel')) {
      const character = db.prepare('SELECT * FROM characters WHERE id = ?').get(f.characterId);
      const stats = statsFor(db, f.characterId);
      const sequence = attackSequenceProfile(character, stats, resourceState(db, f.characterId));
      const previousMax = f.maxAttacks;
      if (f.wildShape) sequence.maxAttacks = previousMax;
      else if (isMonk(character) || sequence.canBondPact) refreshCombatGear(db, f);
      Object.assign(f, sequence);
      if (f.action === 'Atak' && sequence.maxAttacks > previousMax) f.attacksLeft += sequence.maxAttacks - previousMax;
    }
    const wearer = f.wildShape?.original ?? f;
    const bonus = equipmentAcBonus(defensiveEquipment(db, f.characterId));
    const change = bonus - (wearer.equipmentAcBonus ?? 0);
    if (!change) continue;
    if (wearer.ac != null) wearer.ac += change;
    wearer.equipmentAcBonus = bonus;
  }
  for (const f of battle?.fighters ?? []) if (f.characterId && f.rageProfile?.worldTree === undefined) {
    const c = db.prepare('SELECT * FROM characters WHERE id = ?').get(f.characterId);
    if (!c) continue;
    const stats = statsFor(db, f.characterId), summary = statisticsSummary(c, stats), traits = characterTraits(c, stats);
    Object.assign(f, { rageProfile: rageProfile(c), proficiency: summary.proficiency, strengthScore: stats.values.str, strengthModifier: summary.abilities.str.modifier, attackAbilityModifiers: Object.fromEntries(Object.entries(summary.abilities).map(([id, a]) => [id, a.modifier])), epicBoons: traits.feats.filter(name => name.startsWith('Boon of ')), epicOffense: traits.feats.includes('Boon of Irresistible Offense'), epicOffenseScore: stats.values[(stats.levelFeats ?? []).find(e => e.name === 'Boon of Irresistible Offense')?.ability ?? 'str'], epicNightSpirit: traits.feats.includes('Boon of the Night Spirit') });
    if (f.rage && !f.rage.id) f.rage.id = randomUUID();
  }
  // Older saved battles predate the shared species profile.
  for (const f of battle?.fighters ?? []) if (f.characterId && !Object.hasOwn(f, 'species')) {
    const c = db.prepare('SELECT * FROM characters WHERE id = ?').get(f.characterId);
    if (!c) continue;
    const stats = statsFor(db, f.characterId), traits = characterTraits(c, stats);
    Object.assign(f, { species: c.species, speciesCon: stats.values.con == null ? null : Math.floor((stats.values.con - 10) / 2), speciesCha: stats.values.cha == null ? null : Math.floor((stats.values.cha - 10) / 2), damageResistances: traits.damageResistances, poisonConditionImmune: Boolean(landWard(c, stats.spells.choices)), sleepImmune: traits.sleepImmune, carryingCapacity: traits.carryingCapacity, creatureType: traits.creatureType, speciesEffects: resourceState(db, f.characterId).speciesEffects ?? {} });
  }
  for (const f of battle?.fighters ?? []) if (f.characterId && !Object.hasOwn(f, 'bard')) {
    const c = db.prepare('SELECT class, subclass, level FROM characters WHERE id = ?').get(f.characterId);
    const stats = statsFor(db, f.characterId);
    f.bard = bardResources(c, statisticsSummary(c, stats).abilities.cha.modifier, resourceState(db, f.characterId));
  }
  for (const f of battle?.fighters ?? []) if (f.characterId && !f.fighter) {
    const character = db.prepare('SELECT class, level, subclass FROM characters WHERE id = ?').get(f.characterId);
    const ability = statsFor(db, f.characterId).values.con;
    const stats = statsFor(db, f.characterId);
    for (const attack of f.attacks ?? []) if (!Object.hasOwn(attack, 'mastery') && /^[1-9]\d*$/.test(attack.id)) {
      const weapon = db.prepare('SELECT w.id, w.mastery FROM character_items i JOIN weapon_catalog w ON w.id = i.weapon_id WHERE i.id = ? AND i.character_id = ?').get(Number(attack.id), f.characterId);
      attack.mastery = weapon && stats.choices?.weaponMastery?.includes(weapon.id) ? weapon.mastery : null;
    }
    const profile = fighterProfile(character, resourceState(db, f.characterId));
    f.fighter = profile;
    f.constitutionModifier = ability == null ? null : Math.floor((ability - 10) / 2);
    f.actionSurgeMax = profile.surgeMax;
    f.actionSurgeUses = profile.surgeUses;
  }
  const owns = f => f.characterId ? f.ownerId === user.id : gm;
  // Widened below only when the GM finishes a roll for an absent player.
  let canControl = owns, activeMember = takesPart;
  if (action === 'equipment-preview') {
    const actor = battle?.fighters[battle.turn];
    if (!battle?.active || !actor?.characterId || actor.wildShape || !canControl(actor) || !activeMember(db, session.id, actor)) return reply(404, { error: 'Zmiana ekwipunku jest dostępna w turze twojej postaci.' });
    db.exec('SAVEPOINT preview_equipment');
    try {
      const plan = planEquipmentChange(db, actor.characterId, body, { combat: true, weaponOnly: true });
      applyEquipmentChange(db, plan);
      return reply(200, { attacks: refreshCombatGear(db, actor).attacks });
    } catch (error) { return reply(409, { error: ruleMessage(error) }); }
    finally { db.exec('ROLLBACK TO preview_equipment; RELEASE preview_equipment'); }
  }
  const publicLog = () => {
    const monsterPrefixes = gm ? [] : [...battle.fighters.filter(f => !f.characterId), ...(battle.defeatedMonsters ?? [])]
      .map(f => `${f.name} → `);
    return battle.log.filter(entry => !entry.endsWith(': Pominięto.') || entry.startsWith('GM: ')).map(entry => {
      const clean = entry.replace(/ vs KP -?\d+/g, '');
      return monsterPrefixes.some(prefix => clean.startsWith(prefix))
        ? clean.replace(/: \d+ \+ -?\d+:/, ':').replace(/ · wynik ataku -?\d+\.$/, '.')
        : clean;
    });
  };
  const response = () => ({
    battle: battle ? { ...battle,
      monsterStatBlocks: gm ? battle.monsterStatBlocks : undefined,
      defeatedMonsters: gm ? battle.defeatedMonsters : battle.defeatedMonsters?.map(f => ({ id: f.id, name: f.name, damageTaken: f.damageTaken })),
      fighters: battle.fighters.map(f => !gm && !f.characterId ? {
        id: f.id, name: f.name, hidden: true, ...(f.falling ? { falling: true } : {}), attackDisadvantage: dodgeAttackDisadvantage(f, battle.fighters.find(a => a.id === battle.pending?.actorId) ?? battle.fighters[battle.turn]),
        ...(knockedOut(f) ? { knockedOut: true } : {}),
        ...(f.seenInvisibleIds?.length ? { seenInvisibleIds: f.seenInvisibleIds } : {}),
        ...(conditionsOf(f).size ? { visibleConditions: [...conditionsOf(f)] } : {}),
        ...(masteryEffects(f).length ? { masteryEffects: masteryEffects(f) } : {}),
        damageTaken: f.damageTaken ?? Math.max(0, f.maxHp - f.hp),
      } : { ...f, attacks: f.characterId ? f.attacks.map(a => ({ ...a, reach: (a.reach ?? 5) + (f.rageProfile?.worldTree && f.level >= 10 && a.roots && battle.fighters[battle.turn].id === f.id ? 10 : 0) })) : catalogAttacks(battle, f), ...(!f.characterId && { monsterMultiattack: monsterMultiattack(battle.monsterStatBlocks?.[f.monsterStatBlockId]) }), swimSpeed: f.swimSpeed ? spellSpeed({ ...f, speed: f.swimSpeed }) : 0, tremorsense: f.speciesEffects?.stonecunning ? 60 : 0, size: timedSize(f), flySpeed: spellFlySpeed(f), climbSpeed: spellClimbSpeed(f), darkvision: timedDarkvision(f), canHover: Boolean(f.divineForm) || (f.timedEffects?.some(e => e.modifiers.hover) ?? false), ac: timedAc(f), speed: spellSpeed(f), dodge: dodging(f), divineSense: f.divineSense?.expiresAt > Date.now() && f.hp > 0 && !f.incapacitated && !f.unconscious && !(f.deathFailures >= 3) ? f.divineSense : null, ...(f.characterId && (gm || f.ownerId === user.id) ? { spellcasting: publicCaster(db, f.characterId), reductions: reductionsOf(resourceState(db, f.characterId, { persistDefault: false })) } : {}) }),
      pending: battle.pending?.kind === 'casting' ? castingProjection(battle.pending) : battle.pending?.fanaticalTargetId && battle.fighters.find(f => f.id === battle.pending.fanaticalTargetId)?.ownerId === user.id ? { kind: 'spell', actorId: battle.pending.actorId, spellName: battle.pending.spellName, stage: 'save', fanaticalTargetId: battle.pending.fanaticalTargetId, dc: battle.pending.dc, attackBonus: 0, spec: { mode: 'save', save: battle.pending.spec.save, dice: 0, sides: 0 }, targets: [{ id: battle.pending.fanaticalTargetId, saved: false }] } : !gm && battle.pending && !(battle.pending.reactive && battle.fighters.find(f => f.id === battle.pending.sourceId)?.ownerId === user.id) && !battle.fighters.find(f => f.id === battle.pending.actorId)?.characterId
        ? { kind: 'waiting', actorId: battle.pending.actorId } : battle.pending?.kind === 'sanctuary' ? { kind: 'sanctuary', actorId: battle.pending.actorId, targetId: battle.pending.targetId, dc: battle.pending.dc, stage: battle.pending.stage, visited: battle.pending.visited } : !gm && battle.pending?.kind === 'spell'
          ? { ...battle.pending, targets: battle.pending.targets.map(({ multiplier, ...target }) => target) } : battle.pending,
      bardRoll: battle.lastRoll && { kind: battle.lastRoll.kind, actorId: battle.lastRoll.actorId, targetId: battle.lastRoll.targetId, failed: battle.lastRoll.hit === undefined ? Number.isFinite(battle.lastRoll.dc) && battle.lastRoll.total < battle.lastRoll.dc : !battle.lastRoll.hit },
      grazeOffer: openGraze(battle) && { actorId: battle.lastRoll.actorId, targetId: battle.lastRoll.targetId, amount: openGraze(battle).amount, melee: openGraze(battle).melee },
      attackHints: attackHints(battle, f => gm || owns(f)),
      lastRoll: undefined, suspendedAction: undefined, retaliations: undefined, retaliationSuspended: undefined, weaponAfterAttack: undefined,
      logOffset: undefined, log: publicLog(),
    } : null,
    gm: Boolean(gm), controlledIds: battle?.fighters.filter(f => takesPart(db, session.id, f) && owns(f)).map(f => f.id) ?? [],
    ...(gm && { absentIds: battle?.fighters.filter(f => !takesPart(db, session.id, f)).map(f => f.id) ?? [] }),
  });
  if (!action) return reply(200, response());
  let unresolved = false;
  db.exec('SAVEPOINT battle_action');
  try {
    if (battle) syncSpecies(db, battle);
    const damageBefore = new Map((battle?.fighters ?? []).map(f => [f.id, f.damageTaken ?? 0]));
    if (battle && !['epic-fate', 'epic-prowess', 'bard-use', 'bard-peerless', 'bard-cutting', 'bard-countercharm', 'graze', 'species-inspiration', 'award-inspiration', ...inspirationKinds].includes(body.kind)) battle.lastRoll = null;
    if (battle?.cleave && !(action === 'act' && (body.kind === 'attack' && body.cleave === true
      || ['concentration', 'spell-defense', 'spell-save', 'spell-effect'].includes(body.kind)))) battle.cleave = null;
    const slotsBefore = new Map((battle?.fighters ?? []).map(f => [f.id, [f.action, f.bonus, f.reaction]]));
    if (battle && body.kind !== 'species-storm') battle.fighters.forEach(f => { f.speciesDamageEvent = null; });
    if (battle && (action === 'next' || action === 'act' && !(body.kind === 'attack' && body.slot === 'reaction') && !['concentration', 'relentless-rage', 'barb-fanatical', 'barb-fanatical-check'].includes(body.kind))) battle.fighters.forEach(f => { f.barbarianDamageEvent = null; });
    const temporalBefore = battle ? temporalSnapshot(battle) : new Map();
    const hpBefore = new Map((battle?.fighters ?? []).map(f => [f.id, f.hp]));
    const pendingBefore = battle?.pending;
    const pendingStageBefore = pendingBefore?.stage;
    let damageSourceId = ['damage', 'spell-effect', 'resolve'].includes(body.kind) ? pendingBefore?.sourceId ?? pendingBefore?.actorId ?? null
      : body.kind === 'graze' ? battle?.lastRoll?.actorId ?? null : null;
    requireValue(body.sessionId === session.id, 'Sesja zmieniła się. Odśwież widok.');
    requireValue(body.version === (battle?.version ?? 0), 'Walka została zaktualizowana. Odświeżono widok; powtórz wybór.');
    requireValue(action !== 'act' || typeof body.kind === 'string', 'Wybierz działanie.');
    requireValue([body.damageType, body.attack?.id].every(value => value == null || typeof value === 'string')
      && (body.excludedIds == null || Array.isArray(body.excludedIds)), 'Niepoprawne dane działania.');
    if (battle && ['next', 'end'].includes(action)) delete battle.weaponAfterAttack;
    if (battle?.active && action === 'next') {
      // A surplus is given at once. The GM can decide for a player who is away.
      const undecided = battle.fighters.find(f => f.characterId && spareInspirationView(db, f.characterId));
      requireValue(!undecided, `${undecided?.name} ma nadmiarową heroiczną inspirację. Najpierw trzeba ją oddać albo z niej zrezygnować.`);
      for (const f of battle.fighters.filter(f => f.characterId)) {
        const state = resourceState(db, f.characterId);
        if (state.inspiringMagicOpen) { delete state.inspiringMagicOpen; saveResources(db, f.characterId, state); }
      }
    }
    if (action === 'start') {
      requireValue(gm && !battle?.active, 'Tylko GM może rozpocząć nową walkę, gdy inna nie trwa.');
      requireValue(Array.isArray(body.fighters) && body.fighters.length >= 2 && body.fighters.length <= 50, 'Wybierz od 2 do 50 uczestników.');
      const seen = new Set();
      const monsterStatBlocks = {};
      const findMonster = battleMonsterCatalog(db, user.id, gameId);
      requireValue(body.fighters.every(entry => entry && typeof entry === 'object' && (!entry.memberId || Number.isSafeInteger(entry.memberId))), 'Niepoprawna lista uczestników.');
      const fighters = body.fighters.map(entry => {
        if (entry.initiativeRoll == null) requireValue(int(entry.initiative, -99, 99), 'Podaj inicjatywę każdego uczestnika.');
        let f;
        let initiativeModifier = 0;
        if (entry.memberId) {
          requireValue(!seen.has(entry.memberId), 'Postać może wystąpić w walce tylko raz.'); seen.add(entry.memberId);
          const character = characterFighter(db, session.id, entry.memberId);
          f = character.fighter;
          requireValue(!isResting(db, f.characterId), 'Drużyna odpoczywa, a rzut na inicjatywę to przerywa. Wróć do gry i oznacz przerwanie odpoczynku tych postaci.');
          initiativeModifier = character.initiativeModifier;
        } else {
          const m = findMonster(entry.enemyId, entry.enemySource);
          requireValue(m, 'Nie znaleziono potwora w bestiariuszu ani katalogu GM.');
          f = fresh({ id: randomUUID(), name: m.name, hp: m.hp, maxHp: m.hp, tempHp: 0, ac: m.ac, speed: m.speed, saves: m.saves, notes: m.notes, attacks: [], maxAttacks: 1, deathSuccesses: 0, deathFailures: 0 });
          if (m.statBlock) {
            const statBlockId = entry.enemySource === 'srd' ? `srd:${m.id}` : m.id;
            monsterStatBlocks[statBlockId] ??= m.statBlock;
            f.monsterStatBlockId = statBlockId;
            applyMonsterDefenses(f, m.statBlock);
            f.monsterInLair = entry.inLair === true;
            initiativeModifier = m.statBlock.initiativeModifier ?? 0;
          }
        }
        if (entry.initiativeRoll != null) {
          const advantage = f.rageProfile?.feralInstinct || f.fighter?.athlete;
          requireValue(int(entry.initiativeRoll, 1, 20), 'Podaj wynik k20 inicjatywy od 1 do 20.');
          requireValue(!advantage || int(entry.initiativeRoll2, 1, 20), 'Przy ułatwieniu inicjatywy podaj wyniki obu k20.');
          requireValue(initiativeModifier != null, `Uzupełnij Zręczność postaci ${f.name} na karcie postaci.`);
          const roll = advantage ? Math.max(entry.initiativeRoll, entry.initiativeRoll2) : entry.initiativeRoll;
          return { ...f, initiative: roll + initiativeModifier - exhaustionPenalty(f) };
        }
        return { ...f, initiative: entry.initiative };
      }).sort((a, b) => b.initiative - a.initiative);
      battle = { sessionId: session.id, startedAt: Date.now(), version: battle?.version ?? 0, active: true, round: 1, turn: 0, fighters, pending: null, log: ['Walka rozpoczęta.'], reactionsEnabled };
      if (Object.keys(monsterStatBlocks).length) battle.monsterStatBlocks = monsterStatBlocks;
      for (const f of battle.fighters.filter(f => f.characterId)) { const state = resourceState(db, f.characterId); state.epicFateUsed = false; delete state.hitDiceOpen; delete state.fastCraftOpen; closeOffers(state); restoreInitiativeInspiration(f, state);
        const character = db.prepare('SELECT class, level, subclass FROM characters WHERE id = ?').get(f.characterId);
        restoreEvergreen(character, state);
        f.wildShapeUses = wildShapeUses(character, state);
        saveResources(db, f.characterId, state); }
      startFighterTurn(db, battle, battle.fighters[battle.turn], persistVitals, log);
      bindSpecies(db, battle);
      bindConditionSources(battle);
      bindTimedEffects(db, battle);
      restoreSpellZones(db, battle);
      restoreRepeatSpells(db, battle);
    } else {
      requireValue(battle?.active, 'Walka nie trwa.');
      const b = battle, current = b.fighters[b.turn];
      if (action === 'end' && gm) {
        if (body.discardUnresolved === true) {
          discardUnresolved(b);
          log(b, 'MG kończy walkę mimo nierozliczonych działań. Pominięto oczekujące rzuty i obrażenia.');
        } else unresolved = true;
      }
      syncTurnUndead(b);
      syncNatureSanctuary(b);
      syncSourceConditions(db, b);
      syncRage(db, b); syncBarbarianFeatures(db, b, persistVitals);
      syncSpellConditions(b, db);
      syncTimedEffects(db, b, persistVitals);
      if (syncConditionConsequences(db, b)) { syncSpellConditions(b, db); syncTimedEffects(db, b, persistVitals); }
      syncWildShapes(db, b);
      syncDivineSense(db, b);
      requireValue(!b.fighters.some(f => f.relentlessRagePending) || action === 'act' && body.kind === 'relentless-rage', 'Najpierw rozstrzygnij Relentless Rage.');
      syncDelayedSpellDamage(b);
      syncSpellZones(db, b);
      syncRepeatSpells(db, b);
      // The synchronisation above may bring some of them back.
      if (action === 'end' && gm && body.discardUnresolved === true) discardUnresolved(b);
      if (action === 'end') { requireValue(!b.fighters.some(f => f.falling), 'Rozlicz lądowanie lub zatrzymaj spadanie przed zakończeniem walki.'); requireValue(b.pending?.kind !== 'casting', 'Najpierw rozstrzygnij rzucany czar.'); requireValue(!b.spellZones?.some(z => z.fires?.some(f => !f.expired)), 'Rozlicz wypalanie płonących fragmentów Web albo koniec czaru przed zakończeniem walki.'); requireValue(gm, 'Tylko GM może zakończyć walkę.'); requireValue(!b.fighters.some(f => f.spellConditions?.some(e => e.kind === 'heated-metal')), 'Dokończ krótki skutek Heat Metal do początku następnej tury rzucającego.'); requireValue(b.pending?.stage !== 'heat-save', 'Najpierw rozlicz CON po Heat Metal.'); requireValue(!b.pending?.reactive && !b.retaliations?.length && !b.retaliationSuspended, 'Najpierw rozlicz automatyczne obrażenia osłon.'); requireValue(!b.pending?.zoneId, 'Najpierw rozlicz działanie strefy.'); requireValue(!(b.delayedSpellDamage ?? []).length, 'Dokończ tury celów i rozlicz obrażenia opóźnione przed zakończeniem walki.'); requireValue(!b.fighters.some(f => f.concentrationDC), 'Najpierw rozstrzygnij rzuty koncentracji.'); b.active = false; b.pending = null; b.suspendedAction = null; log(b, 'GM zakończył walkę.'); }
      else if (action === 'next' && b.legendaryWindow) {
        requireValue(gm && !b.pending && !b.fighters.some(f => f.concentrationDC), 'MG musi rozstrzygnąć akcje legendarne przed następną turą.');
        beginNextTurn(db, b);
      }
      else if (action === 'next' && dueStartZoneEvents(b, current).length) {
        requireValue(gm || current.ownerId === user.id && activeMember(db, session.id, current), 'To nie jest twoja tura.');
        requireValue(!zoneMovementDue(b) && !b.fighters.some(f => f.concentrationDC), 'Najpierw odtwórz pozycje stref i rozlicz koncentrację.');
        beginStartZoneEvent(b, current);
      }
      else if (action === 'next') {
        requireValue(b.pending?.kind !== 'casting', 'Najpierw rozstrzygnij rzucany czar.');
        b.fighters.forEach(f => { f.lastAbilityCheck = null; });
        requireValue(!b.fighters.some(f => f.concentrationDC), 'Najpierw rozstrzygnij rzuty koncentracji.');
        requireValue(gm || (current.ownerId === user.id && activeMember(db, session.id, current)), 'To nie jest twoja tura.');
        requireValue(!b.pending || gm, 'Najpierw rozstrzygnij rozpoczęte działanie.');
        requireValue(!b.pending?.delayedDamageId, 'Najpierw rozlicz obrażenia opóźnione.');
        requireValue(b.pending?.stage !== 'heat-save', 'Najpierw rozlicz CON po Heat Metal.'); requireValue(!b.pending?.reactive && !b.retaliations?.length && !b.retaliationSuspended, 'Najpierw rozlicz automatyczne obrażenia osłon.'); requireValue(!b.pending?.zoneId, 'Najpierw rozlicz działanie strefy.');
        requireValue(!zoneMovementDue(b), 'MG musi odtworzyć położenie stref lub potwierdzić przesunięcie chmury na początku tury.');
        requireValue(!(current.barbarianFears ?? []).some(e => e.lastSave !== `${b.round}:${b.turn}`), 'Powtórz rzuty przeciw Intimidating Presence przed końcem tury.');
        requireValue(!(current.spellConditions ?? []).some(e => e.concentrationKey && e.lastSaveRound !== b.round), 'Powtórz rzuty obronne na koniec tury.');
        requireValue(!strongestEffects(current.timedEffects).some(e => e.modifiers.repeatSave && e.lastSaveRound !== b.round), 'Powtórz rzuty obronne na koniec tury.');
        if (dueZoneDamage(b, current).length) {
          beginZoneDamage(b, dueZoneDamage(b, current)[0], [current.id], true);
          log(b, `${current.name}: rozlicz strefę na koniec tury przed przejściem dalej.`);
        } else if (dueSpellDamage(b, current).length) {
          requireValue(!b.pending, 'Najpierw rozstrzygnij rozpoczęte działanie.');
          beginDelayedSpellDamage(b, current);
          log(b, `${current.name}: obrażenia opóźnione na koniec tury — rozlicz czar przed przejściem dalej.`);
        } else {
          endSpeciesTurn({ db, b, f: current, damage, log });
          endSpellTurn(b, current);
          endFighterTurn(current);
          current.moonlightStepAdvantage = false;
          b.pending = null;
          b.suspendedAction = null;
          if (current.mockery && current.mockery.expiresRound <= b.round) current.mockery = null;
          if (current.rage && !current.rageProfile.persistent && b.round >= current.rage.expiresRound) { endRage(current); log(b, `${current.name}: Szał wygasł.`); }
          current.rageRecoveryOffered = false;
          if (!openLegendaryWindow(b, current)) beginNextTurn(db, b);
        }
      } else {
        requireValue(reactionsEnabled || body.slot !== 'reaction' && !reactionActions.has(body.kind), 'Reakcje są tymczasowo wyłączone.');
        if (body.onBehalf === true) {
          const behalf = resolveOnBehalf(b, body, gm, f => takesPart(db, b.sessionId, f));
          canControl = f => f.id === behalf.id || owns(f);
          activeMember = (db, sessionId, f) => f.id === behalf.id || takesPart(db, sessionId, f);
          log(b, behalf.note);
        }
        requireValue(!b.legendaryWindow || ['monster-feature', 'resolve', 'concentration', 'relentless-rage', 'condition', 'condition-source'].includes(body.kind), 'Najpierw rozstrzygnij akcje legendarne.');
        const ward = interceptSanctuary({ db, b, body, canControl, activeMember, log });
        if (!ward.waiting) {
        body = ward.body;
        const kind = body.kind;
        if (b.pending?.kind === 'casting') requireValue(['casting-pass', 'casting-continue', 'counterspell-save'].includes(kind) || ['cast', 'monster-cast'].includes(kind) && body.spellId === 'counterspell', 'Najpierw rozstrzygnij rzucany czar.');
        requireValue(!dueStartZoneEvents(b, current).length || ['zone-start', 'zone-place', 'zone-leave', 'zone-end', 'zone-free', 'zone-fire-members', 'spell-save', 'spell-defense', 'spell-effect', 'condition', 'condition-source', 'condition-sight', 'exhaustion', 'flight-state', 'base-size', 'concentration', 'end-concentration', 'death', 'relentless-rage', 'resolve'].includes(kind), 'Najpierw rozlicz wyzwalacze początku tury w Web.');
        requireValue(!zoneMovementDue(b) || ['flight-state', 'base-size', 'condition-source', 'condition-sight', 'exhaustion', 'zone-move', 'zone-place', 'zone-end', 'end-concentration', 'concentration', 'spell-defense', 'spell-save', 'spell-effect', 'relentless-rage', 'condition', 'resolve'].includes(kind), 'MG musi odtworzyć położenie stref lub potwierdzić przesunięcie chmury na początku tury.');
        const acting = b.fighters.find(f => f.id === (body.actorId ?? (['spell-effect', 'spell-attack'].includes(kind) ? b.pending?.actorId : null) ?? current.id));
        if (!(kind === 'spell-effect' && (b.pending?.delayedDamageId || b.pending?.zoneEvent || b.pending?.reactive)) && !['species-inspiration', 'award-inspiration', ...inspirationKinds, 'zone-start', 'zone-free', 'zone-fire', 'zone-fire-members', 'flight-state', 'fall-start', 'fall-stop', 'fall-land', 'fall-water', 'base-size', 'condition-source', 'condition-sight', 'exhaustion', 'heat-save', 'repeat-contacts', 'repeat-end', 'zone-update', 'zone-wall-enter', 'zone-wall-leave', 'zone-enter', 'zone-leave', 'zone-move', 'zone-place', 'zone-end', 'zone-end-turn', 'delayed-spell', 'condition-save', 'spell-save', 'casting-pass', 'casting-continue', 'counterspell-save', 'dispel-check', 'concentration', 'saving-throw', 'condition', 'reduced-values', 'temp-hp-choice', 'resolve', 'spell-defense', 'death', 'bard-use', 'bard-font', 'end-concentration', 'dismiss-effect', 'relentless-rage'].includes(kind)) requireValue(!acting || (!isIncapacitated(acting) || ['move', 'stand-up'].includes(kind)) && (acting.id !== current.id || acting.spellTurnEnded !== b.round), 'Paraliż lub zakończenie tury uniemożliwia działanie.');
        if (kind === 'attack') requireValue(!cannotHarm(acting, b.fighters.find(f => f.id === body.targetId)), 'Charmed: nie możesz atakować sprawcy.');
        if (kind === 'move' && conditionSourcesOf(acting, 'frightened').length) requireValue(body.confirmedFearSafe === true, 'Frightened: MG musi potwierdzić, że dobrowolny ruch nie zbliża do żadnego źródła strachu.');
        syncVows(b);
        if (!['tactical-mind', 'bard-use', 'bard-cutting', 'bard-peerless', 'species-inspiration', 'award-inspiration', ...inspirationKinds].includes(kind)) b.fighters.forEach(f => { f.lastAbilityCheck = null; });
        if (acting && (body.slot === 'reaction' || ['protection', 'protective-field'].includes(kind)) && hasSpellCondition(acting, 'no-reactions')) throw new RuleError('Arms of Hadar: reakcje są zablokowane.');
        if (acting && body.kind === 'request' && body.slot === 'reaction' && hasSpellCondition(acting, 'shocking-grasp') && body.opportunityAttack) throw new RuleError('Shocking Grasp: brak ataków okazyjnych.');
        if (acting && hasTimedModifier(acting, 'slow') && ['action-surge'].includes(kind)) throw new RuleError('Slow blokuje dodatkowe akcje.');
        const hasteState = prepareHasteAction(b, body, canControl);
        const surgeState = prepareSurgeAction(b, body, canControl);
        if (kind === 'monster-damage-origin') {
          const block = acting && !acting.characterId && b.monsterStatBlocks?.[acting.monsterStatBlockId];
          const type = damageTypeName(body.damageType);
          requireValue(gm && !b.pending && hasDraconicOrigin(block) && draconicOriginDamageTypes.includes(type),
            'Wybierz typ smoczego pochodzenia potwora poza rozstrzyganiem działania.');
          acting.draconicDamageType = type;
          applyMonsterDefenses(acting, block);
        } else if (kind === 'reduced-values') {
          requireValue(gm && !b.pending && !b.fighters.some(f => f.concentrationDC), 'Obniżone wartości zapisuje MG poza rozstrzyganiem działania.');
          changeReducedValues(db, b, b.fighters.find(f => f.id === body.targetId), body);
        } else if (kind === 'award-inspiration') {
          const target = b.fighters.find(f => f.id === body.targetId);
          requireValue(gm && target?.characterId && activeMember(db, session.id, target) && target.deathFailures < 3, 'Heroiczną inspirację przyznaje MG postaci z tej sesji.');
          const awarded = awardInspiration(db, target.characterId, body.available);
          log(b, body.available ? `MG przyznaje heroiczną inspirację. ${awarded}` : awarded);
        } else if (inspirationKinds.includes(kind)) {
          const owner = b.fighters.find(f => f.id === body.actorId);
          requireValue(owner?.characterId && activeMember(db, session.id, owner) && (canControl(owner) || gm && kind === 'pass-inspiration'), 'Nie możesz decydować o inspiracji tej postaci.');
          log(b, decideInspiration(db, owner.characterId, body));
        } else if (kind === 'temp-hp-choice') {
          const target = b.fighters.find(f => f.id === body.actorId);
          requireValue(!b.pending && target?.tempHpChoice && canControl(target) && activeMember(db, session.id, target), 'Wybór puli tymczasowych PW jest niedostępny.');
          swapTempHp(target);
          persistVitals(db, target);
          log(b, `${target.name}: wybiera pulę ${target.tempHp} tymczasowych PW (pule się nie sumują).`);
        } else if (handleMonsterUsage(b, body, gm, log)) {
          // The feature spends its use before the GM resolves its effect.
        } else if (handleFalling({ db, b, body, gm, canControl, activeMember, damage, log, persistVitals })) {
          // Landing is confirmed by the GM; falling geometry stays manual.
        } else if (handleSourceConditions({ db, b, body, gm, canControl, activeMember, log, persistVitals })) {
          // Source-aware conditions and grapple escape.
        } else if (handleFirstAid({ db, b, body, gm, canControl, activeMember, log, persistVitals })) {
          // A successful check wakes a creature that was knocked out.
        } else if (handleRepeatSpell({ db, b, body, gm, log, canControl, activeMember })) {
          // Sustained spells spend a bonus action, never another spell slot.
        } else if (handleSpellZone({ db, b, body, gm, log, canControl, activeMember, persistVitals })) {
          // Geometry and zone triggers are confirmed by the GM.
        } else if (handleWarlock({ db, b, body, gm, canControl, activeMember, log })) {
          // Warlock features persist in this battle transaction.
        } else if (handleFiend({ db, b, body, gm, activeMember, persistVitals, log })) {
          // Nearby defeats require GM confirmation because the battle has no positions.
        } else if (handlePsi({ db, b, body, canControl, activeMember, log })) {
          // Psionic resources share the battle transaction.
        } else if (handleSpecies({ db, b, body, gm, canControl, activeMember, damage, persistVitals, log })) {
        } else if (handleFighter({ db, b, body, canControl, activeMember, log })) {
          // Fighter resources use the same transaction as the battle.
        } else if (handlePaladin({ db, b, body, canControl, activeMember, persistVitals, log })) {
          // Paladin resources share the battle transaction.
        } else if (handleDruid({ db, b, body, canControl, activeMember, persistVitals, gm, log })) {
          // Druid resources share the battle transaction.
        } else if (handleCleric({ db, b, body, canControl, activeMember, casterData, persistVitals, log })) {
        } else if (handleBard({ db, b, body, canControl, activeMember, casterData, log })) {
        } else if (handleEpicBoons({ db, b, body, canControl, activeMember, log })) {
        } else if (handleBarbarianFeatures({ db, b, body, gm, canControl, activeMember, persistVitals, damage, log })) {
        } else if (handleBarbarian({ db, b, body, gm, canControl, activeMember, persistVitals, log })) {
          // Barbarian actions share the battle transaction.
        } else if (handleCombatSpell({ db, user, gm, b, body, canControl, activeMember, damage, persistVitals, log, spare })) {
          // The spell handler shares this action's SQL savepoint and cloud commit.
        } else if (kind === 'resolve') {
          requireValue(gm && (!b.pending || b.pending.kind === 'request' && !b.pending.warlockBond), 'Najpierw rozlicz trafienie.');
          requireValue(typeof body.note === 'string' && body.note.trim() && body.note.length <= 1000, 'Opisz rozstrzygnięcie.');
          requireValue(!body.rageTrigger || body.targetId, 'Wybierz cel rzutu podtrzymującego Szał.');
          let outcome = '';
          if (body.targetId) {
            const target = b.fighters.find(f => f.id === body.targetId);
            const { effect } = body;
            requireValue(target && ['none', 'damage', 'heal', 'instant-death'].includes(effect)
              && (!['damage', 'heal'].includes(effect) || int(body.amount, 0, 9999)), 'Wybierz cel, efekt i wartość.');
            const source = b.fighters.find(f => f.id === (body.sourceId || pendingBefore?.actorId));
            const strengthAttack = body.rageTrigger === 'strength-attack';
            if (body.rageTrigger) {
              requireValue(source?.rage && source.id !== target.id && ['attack', 'strength-attack', 'save'].includes(body.rageTrigger)
                && (strengthAttack ? effect === 'damage' : ['none', 'damage'].includes(effect)), 'Potwierdź rzut barbarzyńcy w Szale i jego cel.');
              if (rageEnemy(source, target)) extendRage(b, source);
            }
            if (effect === 'instant-death') {
              requireValue(target.deathFailures < 3, 'Cel już nie żyje.');
              const killed = instantDeath(db, target, persistVitals);
              log(b, `${target.name}: ${killed ? 'natychmiastowa śmierć bez obrażeń' : 'Death Ward neguje śmierć i kończy się'}.`);
              outcome = ' (efekt śmierci bez obrażeń)';
            } else if (effect === 'damage') {
              requireValue(body.multiplier == null || [0, 0.5, 1, 2].includes(body.multiplier), 'Wybierz poprawny modyfikator obrażeń.');
              const rageBonus = strengthAttack ? rageAttackDamage(source, 'str') : 0;
              const damageType = damageTypeName(body.damageType || (pendingBefore?.breathWeapon ? source?.breathWeaponType : null));
              if (source) damageSourceId = source.id;
              // The GM confirms that the described attack was a melee attack.
              spare(b, target, body, true);
              damage(db, target, body.amount + rageBonus, false, damageType, false, null, {
                manual: { [damageType]: defenseFromMultiplier(body.multiplier) }, ignorePhysicalResistance: source?.epicOffense,
              });
              const appliedDamage = target.lastDamage.amount;
              outcome = ` (obrażenia: ${appliedDamage}${rageBonus ? `, premia Szału +${rageBonus}` : ''})`;
              if (target.thoughtShield && damageTypeName(damageType) === 'psychiczne' && appliedDamage > 0) {
                requireValue(source && source.id !== target.id, 'Thought Shield: wskaż sprawcę obrażeń psychicznych.');
                reflectThoughtShield(db, b, target, source, damageType, appliedDamage, damage, log);
              }
            } else if (effect === 'heal') {
              requireValue(!healingBlocked(target), 'Cel nie może teraz odzyskiwać PW.');
              requireValue(target.deathFailures < 3, 'Zwykłe leczenie nie przywraca życia.');
              target.hp = Math.min(target.maxHp, target.hp + body.amount);
              if (target.hp > 0) { target.deathFailures = 0; target.deathSuccesses = 0; }
              persistVitals(db, target);
              outcome = ` (leczenie: ${body.amount})`;
            }
          }
          log(b, `GM: ${body.note}${outcome}`);
          if (!(body.continueMonsterFeature === true && body.targetId && b.pending?.monsterFeature)) b.pending = null;
        } else {
          const actor = kind === 'damage' ? b.fighters.find(f => f.id === b.pending?.actorId) : (kind === 'request' && body.slot === 'reaction' || kind === 'protection' || kind === 'attack' && body.slot === 'reaction') ? b.fighters.find(f => f.id === body.actorId) : current;
          requireValue(!b.fighters.some(f => f.concentrationDC), 'Najpierw rozstrzygnij rzuty koncentracji.');
          requireValue(actor && activeMember(db, session.id, actor) && canControl(actor), 'Nie możesz sterować tym uczestnikiem.');
          if (kind === 'death') {
            requireValue(!b.pending && actor.characterId && actor.hp === 0 && actor.deathFailures < 3 && actor.deathSuccesses < 3 && !actor.action, 'Rzut przeciw śmierci jest teraz niedostępny.');
            requireValue(int(body.roll, 1, 20), 'Podaj wynik k20 (1–20).');
            const survivor = actor.fighter?.survivor;
            requireValue(!survivor || int(body.roll2, 1, 20), 'Defy Death wymaga dwóch kości k20.');
            const first = speciesD20(actor, body.roll, body.halflingRoll);
            body = { ...body, roll: survivor ? Math.max(first, speciesD20(actor, body.roll2, body.halflingRoll2)) : first };
            const modifier = luckBonus(db, actor.characterId, body.luckRoll) - exhaustionPenalty(actor);
            const revivalRoll = survivor ? 18 : 20;
            const captured = {};
            const original = body.roll >= revivalRoll ? Math.max(10, body.roll + modifier) : body.roll === 1 ? Math.min(9, body.roll + modifier) : body.roll + modifier;
            const total = fighterIndomitable(db, actor, body, original, 10, modifier, Boolean(survivor), false, message => log(b, message), captured);
            body = { ...body, roll: captured.roll ?? body.roll };
            if (body.roll >= revivalRoll) { actor.hp = 1; actor.deathSuccesses = 0; actor.deathFailures = 0; }
            else if (body.roll !== 1 && total >= 10) actor.deathSuccesses = Math.min(3, actor.deathSuccesses + 1);
            else actor.deathFailures = Math.min(3, actor.deathFailures + (body.roll === 1 ? 2 : 1));
            actor.action = actor.hp > 0 ? '' : 'Rzut przeciw śmierci'; persistVitals(db, actor); log(b, `${actor.name}: rzut przeciw śmierci ${body.roll}.`);
          } else {
            requireValue(actor.hp > 0 && actor.deathFailures < 3 && (!isIncapacitated(actor) || ['move', 'stand-up'].includes(kind)), 'Ten uczestnik nie może teraz działać.');
            if (kind === 'protection') {
              requireValue(!b.pending && actor.protectionAvailable && !actor.reaction && body.targetId, 'Protection wymaga dostępnej reakcji, tarczy i wybranego celu.');
              const target = b.fighters.find(f => f.id === body.targetId);
              requireValue(target && target.id !== actor.id && target.hp > 0 && target.deathFailures < 3, 'Wybierz pobliski cel Protection.');
              actor.reaction = 'Protection';
              target.protectedBy = [...(target.protectedBy ?? []), actor.id];
              target.attackDisadvantage = true;
              log(b, `${actor.name}: Protection chroni ${target.name} do początku następnej tury.`);
            } else if (kind === 'damage') {
              const p = b.pending;
              requireValue(p?.kind === 'damage' && p.actorId === actor.id, 'Brak trafienia do rozliczenia.');
              const count = p.attack.dice * (p.critical ? 2 : 1);
              requireValue(Array.isArray(body.rolls) && body.rolls.length === count && body.rolls.every(n => int(n, 1, p.attack.sides)), 'Podaj wynik każdej kości obrażeń.');
              const frenzyCount = (p.frenzyDice ?? 0) * (p.critical ? 2 : 1);
              requireValue(!frenzyCount || Array.isArray(body.frenzyRolls) && body.frenzyRolls.length === frenzyCount && body.frenzyRolls.every(n => int(n, 1, 6)), 'Podaj wyniki wszystkich kosci k6 Frenzy.');
              const frenzyDamage = frenzyCount ? body.frenzyRolls.reduce((sum, n) => sum + n, 0) : 0;
              let sneakDamage = 0;
              if (body.sneakAttackRolls != null) {
                const sneak = p.sneakAttack;
                const turn = `${b.round}:${current.id}`;
                requireValue(sneak && actor.sneakAttackTurn !== turn && (sneak.withAdvantage || sneak.allyIds.includes(body.sneakAttackAllyId)), 'Sneak Attack wymaga ułatwienia albo potwierdzonego sojusznika przy celu oraz wolnego użycia w tej turze.');
                requireValue(validDice(body.sneakAttackRolls, sneak.dice * (p.critical ? 2 : 1), 6), 'Podaj wszystkie kości k6 obrażeń Sneak Attack.');
                sneakDamage = body.sneakAttackRolls.reduce((sum, n) => sum + n, 0);
                actor.sneakAttackTurn = turn;
              }
              requireValue(!hasSpellCondition(actor, 'enfeebled') || int(body.enfeeblementRoll, 1, 8), 'Ray of Enfeeblement: podaj k8 odejmowane od obrażeń.');
              let amount = Math.max(0, frenzyDamage + sneakDamage + body.rolls.reduce((sum, n) => sum + (p.attack.greatWeaponFighting && p.hit?.melee ? Math.max(3, n) : n), 0) + p.attack.damageBonus - (hasSpellCondition(actor, 'enfeebled') ? body.enfeeblementRoll : 0));
              if (p.sizeModifier) {
                const count = p.sizeModifier > 0 && p.critical ? 2 : 1;
                requireValue(Array.isArray(body.sizeRolls) && body.sizeRolls.length === count && body.sizeRolls.every(n => int(n, 1, 4)), 'Enlarge/Reduce: podaj poprawne kości k4 modyfikatora broni / ciosu.');
                amount = Math.max(p.sizeModifier < 0 ? 1 : 0, amount + Math.sign(p.sizeModifier) * body.sizeRolls.reduce((sum, n) => sum + n, 0));
              }
              const target = b.fighters.find(f => f.id === p.targetId);
              const extraDamage = [];
              const itemDamage = p.attack.extraDamage;
              if (itemDamage) {
                const dice = itemDamage.dice * (p.critical ? 2 : 1);
                requireValue(validDice(body.extraDamageRolls, dice, itemDamage.sides), `${p.attack.name}: podaj wyniki wszystkich ${dice}k${itemDamage.sides} obrażeń (${itemDamage.type}).`);
                const itemDamageAmount = Math.max(0, body.extraDamageRolls.reduce((sum, roll) => sum + roll, itemDamage.modifier ?? 0));
                extraDamage.push({ amount: itemDamageAmount, type: itemDamage.type });
              }
              if (body.divineStrikeRolls != null) {
                const caster = actor.characterId && casterData(db, actor.characterId);
                const profile = caster && clericResources(caster.character, caster.state, caster.stats.spells.choices);
                const dice = (actor.level >= 14 ? 2 : 1) * (p.critical ? 2 : 1);
                requireValue(profile?.strikes === 'strike' && actor.id === current.id && !actor.divineStrikeUsed &&
                  p.attack.id !== 'unarmed' && !p.attack.id.startsWith('beast:') && ['Necrotic', 'Radiant'].includes(body.divineStrikeType) &&
                  validDice(body.divineStrikeRolls, dice, 8), 'Divine Strike wymaga trafienia bronią we własnej turze, właściwych kości i typu obrażeń.');
                actor.divineStrikeUsed = true;
                extraDamage.push({ amount: body.divineStrikeRolls.reduce((sum, roll) => sum + roll, 0), type: body.divineStrikeType });
              }
              if (body.primalStrikeRolls != null) {
                const caster = actor.characterId && casterData(db, actor.characterId);
                const dice = (actor.level >= 15 ? 2 : 1) * (p.critical ? 2 : 1);
                requireValue(isDruid(caster?.character) && actor.level >= 7 && caster.stats.spells.choices.elementalFury === 'strike' &&
                  actor.id === current.id && !actor.primalStrikeUsed && p.attack.id !== 'unarmed' &&
                  (!p.attack.id.startsWith('beast:') || actor.wildShape) && ['Cold', 'Fire', 'Lightning', 'Thunder'].includes(body.primalStrikeType) &&
                  validDice(body.primalStrikeRolls, dice, 8), 'Primal Strike wymaga trafienia bronią lub w Wild Shape w swojej turze oraz poprawnych kości.');
                actor.primalStrikeUsed = true;
                extraDamage.push({ amount: body.primalStrikeRolls.reduce((sum, roll) => sum + roll, 0), type: body.primalStrikeType });
              }
              let attackType = p.attack.type;
              if (body.lunarRadiance === true || body.improvedLunarRolls != null) {
                const character = actor.characterId && db.prepare('SELECT class, level, subclass FROM characters WHERE id = ?').get(actor.characterId);
                requireValue(isMoonDruid(character) && actor.level >= 6 && actor.wildShape && p.attack.id.startsWith('beast:'),
                  'Lunar Radiance wymaga druida Circle of the Moon w Wild Shape.');
                if (body.lunarRadiance === true) attackType = 'Radiant';
                if (body.improvedLunarRolls != null) {
                  const turn = `${b.round}:${current.id}`;
                  requireValue(actor.level >= 14 && actor.improvedLunarTurn !== turn && validDice(body.improvedLunarRolls, p.critical ? 4 : 2, 10),
                    'Improved Lunar Radiance wymaga 14. poziomu i działa raz na turę.');
                  actor.improvedLunarTurn = turn;
                  extraDamage.push({ amount: body.improvedLunarRolls.reduce((sum, roll) => sum + roll, 0), type: 'Radiant' });
                }
              }
              extraDamage.push(...barbarianDamageParts(actor, p, body, attackType));
              if (hexActive(actor, target)) {
                const hexCount = p.critical ? 2 : 1;
                requireValue(validDice(body.hexRolls, hexCount, 6), 'Hex: podaj dodatkowe k6 (dwie przy trafieniu krytycznym).');
                extraDamage.push({
                  amount: Math.max(0, body.hexRolls.reduce((sum, roll) => sum + roll, 0) - enfeeblementReduction(actor, body.hexEnfeeblementRoll)),
                  type: actor.hex.damageType ?? 'nekrotyczne',
                });
              }
              spare(b, target, body, canKnockOut(p));
              queueRetaliations(b, target, actor, p.hit);
              if (amount > 0) endProtectiveSpell(db, actor, 'sanctuary');
              const damageParts = damage(db, target, Math.max(0, amount + (p.epicOverwhelming ? actor.epicOffenseScore ?? 0 : 0) - (p.cuttingWordsReduction ?? 0)), p.critical, attackType, false, extraDamage, weaponDamageContext(actor, p.attack));
              const dealt = target.lastDamage.amount;
              const types = damageParts.length === 1 ? damageParts[0].type : damageParts.map(part => `${part.amount} ${part.type}`).join(' + ');
              const result = p.critical ? 'trafienie krytyczne' : 'trafienie';
              const attackRoll = p.attackTotal == null ? '' : ` · wynik ataku ${p.attackTotal}`;
              log(b, `${actor.name} → ${target.name}: ${result}, ${dealt} obrażeń${types ? ` (${types})` : ''}${attackRoll}.`);
              const psychicDamage = damageParts.find(part => part.type === 'psychiczne')?.amount;
              if (psychicDamage) reflectThoughtShield(db, b, target, actor, 'psychiczne', psychicDamage, damage, log);
              barbarianHit({ db, b, actor, target, p, body, log });
              speciesHit({ db, b, actor, target, body, damage, log, attackRoll: true, critical: p.critical, dealt: target.lastDamage?.amount ?? amount });
              if (body.criticalMoveFeet != null) {
                requireValue(actor.fighter?.athlete && p.critical && body.confirmedMovement === true, 'Remarkable Athlete wymaga trafienia krytycznego i potwierdzonego ruchu.');
                fighterShift(b, actor, body.criticalMoveFeet, log, 'Remarkable Athlete');
              }
              const masteryPending = applyWeaponMastery(b, actor, target, p, body, target.lastDamage?.amount ?? 0, log);
              if (p.attack.mastery === 'Cleave' && p.hit?.melee && actor.id === current.id && actor.cleaveTurn !== `${b.round}:${current.id}`)
                b.cleave = { actorId: actor.id, attackId: p.attack.id, targetId: target.id };
              psionicStrike(db, b, actor, body, amount, damage, target, log);
              b.pending = masteryPending;
            } else {
              requireValue(!b.pending, 'Najpierw rozstrzygnij rozpoczęte działanie.');
              if (kind === 'monk-bonus-attacks') {
                const flurry = body.mode === 'flurry';
                requireValue(body.slot === 'bonus' && !actor.bonus && !actor.wildShape && actor.attacks.some(a => a.id === 'unarmed')
                  && (flurry ? actor.monkFocus > 0 : body.mode === 'martial-arts' && actor.monkMartialArts), 'Ta akcja dodatkowa mnicha jest niedostępna.');
                actor.bonus = flurry ? 'Grad ciosów' : 'Sztuki walki';
                actor.monkBonusAttacksLeft = flurry ? actor.monkFlurryAttacks : 1;
                if (flurry) {
                  const state = resourceState(db, actor.characterId);
                  state.monkFocusSpent = (state.monkFocusSpent ?? 0) + 1;
                  actor.monkFocus--;
                  saveResources(db, actor.characterId, state);
                }
                log(b, `${actor.name}: ${actor.bonus}.`);
              } else if (kind === 'pact-weapon') {
                const weapon = actor.attacks.find(a => a.id === body.attackId && a.pactEligible);
                requireValue(body.slot === 'bonus' && actor.canBondPact && !actor.wildShape && !actor.bonus && weapon && !weapon.pact
                  && body.confirmedPact === true, 'Pact of the Blade wymaga wolnej akcji dodatkowej i potwierdzonej broni.');
                const state = resourceState(db, actor.characterId);
                state.pactWeaponId = weapon.id;
                saveResources(db, actor.characterId, state);
                refreshCombatGear(db, actor);
                actor.bonus = 'Pact of the Blade';
                log(b, `${actor.name}: Pact of the Blade — ${weapon.name}.`);
              } else if (kind === 'monster-multiattack') {
                const profile = !actor.characterId && monsterMultiattack(b.monsterStatBlocks?.[actor.monsterStatBlockId]);
                requireValue(gm && profile && !actor.action, 'Potwór potrzebuje Multiattack z karty i wolnej akcji.');
                const count = profile.groups ? profile.groups.reduce((total, group) => total + group.count, 0) : body.count;
                requireValue(Number.isSafeInteger(count) && count > 0, 'Podaj liczbę ataków i użyć zdolności według karty.');
                actor.multiattack = { groups: profile.groups, manual: profile.groups ? profile.manual : count };
                actor.action = 'Atak';
                actor.attacksLeft = hasTimedModifier(actor, 'slow') ? 1 : count;
                log(b, `${actor.name}: Multiattack (${actor.attacksLeft}).`);
              } else if (kind === 'monster-multiattack-step') {
                requireValue(gm && actor.multiattack?.manual > 0 && actor.attacksLeft > 0, 'Brak wolnego miejsca na ręczne rozliczenie Multiattack.');
                requireValue(typeof body.description === 'string' && body.description.trim() && body.description.length <= 1000
                  && (body.roll == null || int(body.roll, 1, 20)), 'Opisz atak lub zdolność z karty i podaj ewentualny wynik k20.');
                spendMonsterAttack(actor);
                actor.multiattack.manual--;
                actor.attacksLeft--;
                b.pending = { kind: 'request', actorId: actor.id, description: body.description, monsterFeature: 'Multiattack', ...(body.roll != null && { roll: body.roll }) };
              } else if (kind === 'stand-up') {
                const cost = Math.floor(spellSpeed(actor) / 2);
                requireValue(hasCondition(actor, 'prone') && !conditionSpeedZero(actor) && spellSpeed(actor) > 0 && actor.moved + cost <= spellSpeed(actor) + actor.extraMove, 'Nie możesz teraz wstać.');
                actor.moved += cost; endCondition(db, actor, 'prone');
                log(b, `${actor.name}: wstaje, koszt ${cost} stóp ruchu.`);
              } else if (kind === 'move') {
                requireValue(!conditionSpeedZero(actor), 'Szybkość wynosi 0 i nie może wzrosnąć.');
                const dragged = body.draggedIds ?? [];
                requireValue(Array.isArray(dragged) && new Set(dragged).size === dragged.length && dragged.every(id => b.fighters.some(f => f.id === id && conditionSourcesOf(f, 'grappled').some(e => e.sourceId === actor.id))), 'Możesz przeciągać tylko pochwycone przez siebie cele.');
                const terrain = body.terrainFeet ?? 0;
                requireValue(Number.isInteger(terrain) && terrain >= 0 && terrain <= body.feet && (!actor.zoneDifficultTerrain || body.terrainFeet !== undefined), 'MG musi określić liczbę stóp trudnego terenu (0 do długości ruchu).');
                const cost = body.feet * (1 + (hasCondition(actor, 'prone') ? 1 : 0) + (dragged.length && body.confirmedDragExempt !== true ? 1 : 0)) + terrain;
                requireValue(body.movementMode !== 'swim' || actor.swimSpeed > 0, 'Brak szybkości pływania.');
                requireValue(body.movementMode !== 'climb' || spellClimbSpeed(actor) > 0, 'Brak dostępnej szybkości wspinaczki.');
                requireValue(body.movementMode !== 'fly' || spellFlySpeed(actor) > 0, 'Brak dostępnej szybkości lotu.');
                requireValue(!actor.aloft || body.movementMode === 'fly' || body.confirmedGrounded === true, 'MG musi potwierdzić lądowanie przed ruchem po ziemi.');
                requireValue(int(body.feet, 1, 999) && actor.moved + cost <= (body.movementMode === 'fly' ? spellFlySpeed(actor) + (actor.extraFlyMove ?? 0) : body.movementMode === 'climb' ? spellClimbSpeed(actor) + (actor.extraClimbMove ?? 0) : body.movementMode === 'swim' ? spellSpeed({ ...actor, speed: actor.swimSpeed }) + actor.extraMove : spellSpeed(actor) + actor.extraMove), 'Przekroczono dostępny ruch.');
                actor.aloft = body.movementMode === 'fly';
                actor.moved += cost; log(b, `${actor.name}: ruch ${body.feet} stóp.`);
              } else if (kind === 'equipment') {
                requireValue(actor.characterId && !actor.wildShape, 'Zmiana noszonego ekwipunku wymaga zwykłej postaci w jej turze.');
                const plan = planEquipmentChange(db, actor.characterId, { ...body, slot: body.equipmentSlot ?? body.slot }, { combat: true });
                if (body.mode === 'utilize') {
                  requireValue(!actor.action, 'Zmiana wymaga dostępnej akcji Użycie (Utilize).');
                  actor.action = 'Użycie (Utilize)';
                } else if (body.mode === 'fast-hands') {
                  requireValue(actor.fastHands && !actor.bonus, 'Fast Hands wymaga dostępnej akcji dodatkowej Złodzieja.');
                  actor.bonus = 'Fast Hands: Użycie';
                } else {
                  requireValue(body.mode === 'interact' && !actor.objectInteractionUsed && plan.item.armorCategory !== 'shield',
                    'Masz jedną darmową interakcję na turę. Tarcza zawsze wymaga akcji Użycie (Utilize).');
                  actor.objectInteractionUsed = true;
                }
                const reason = body.mode === 'interact' ? 'darmowa interakcja' : body.mode === 'fast-hands' ? 'Fast Hands' : 'Użycie';
                changeCombatGear(db, b, actor, plan, reason);
              } else if (kind === 'attack') {
                const slot = body.slot;
                requireValue(['action', 'bonus', 'reaction'].includes(slot), 'Wybierz akcję lub akcję bonusową.');
                const weaponChange = body.weaponChange;
                if (weaponChange != null) {
                  requireValue(actor.characterId && !actor.wildShape && slot === 'action' && ['before', 'after'].includes(weaponChange.timing), 'Jedną broń dobywasz lub chowasz przed albo po ataku w ramach akcji Atak.');
                  const plan = planEquipmentChange(db, actor.characterId, weaponChange, { combat: true, weaponOnly: true });
                  if (weaponChange.timing === 'before') changeCombatGear(db, b, actor, plan, 'przed atakiem');
                  else b.weaponAfterAttack = { actorId: actor.id, plan };
                }
                const catalogAttack = !actor.characterId && catalogAttacks(b, actor).find(a => a.id === body.attackId);
                let attack = actor.characterId ? actor.attacks.find(a => a.id === body.attackId) : catalogAttack;
                if (!actor.characterId && !attack) {
                  requireValue(typeof body.attackId !== 'string' || !body.attackId.startsWith('monster:'), 'Wybierz atak z karty tego potwora.');
                  requireValue(gm && body.attack && typeof body.attack.name === 'string' && body.attack.name.trim() && body.attack.name.length <= 80 && int(body.attack.bonus, -30, 40)
                    && int(body.attack.dice, 0, 20) && int(body.attack.sides, 0, 100) && (body.attack.dice === 0 || body.attack.sides >= 2) && int(body.attack.damageBonus, -30, 100), 'Podaj parametry ataku potwora.');
                  requireValue(body.attack.type == null || typeof body.attack.type === 'string' && body.attack.type.length <= 40, 'Podaj typ obrażeń.');
                  attack = { ...body.attack, type: body.attack.type || 'wg opisu potwora', ability: null, light: false };
                }
                requireValue(attack, 'Wybierz dostępną broń.');
                let attackRange = body.attackRange;
                if (catalogAttack) {
                  requireValue(slot === 'action', 'Atak z karty potwora wymaga akcji.');
                  if (attack.chooseRange) requireValue(['melee', 'ranged'].includes(attackRange), 'Wybierz atak wręcz lub dystansowy.');
                  else attackRange = attack.melee ? 'melee' : 'ranged';
                }
                attack = selectMastery(actor, attack, body.mastery);
                if (body.ability === 'str') {
                  requireValue(attack.finesse && attack.strengthBonus != null, 'Ta broń nie pozwala wybrać Siły.');
                  attack = { ...attack, ability: 'str', bonus: attack.strengthBonus, damageBonus: attack.strengthDamageBonus, lightDamageBonus: attack.strengthLightDamageBonus };
                }
                const nickExtra = slot === 'action' && actor.action === 'Atak' && !body.useHaste && body.useNick !== false && attack.nick && canMakeLightAttack(actor, attack);
                const monkBonus = slot === 'bonus' && actor.monkBonusAttacksLeft > 0;
                if (slot === 'bonus' && !monkBonus || nickExtra) attack = { ...attack, damageBonus: attack.lightDamageBonus ??
                  (attack.offHand ? attack.damageBonus : attack.damageBonus - Math.max(0, actor.attackAbilityModifiers?.[attack.ability] ?? 0)) };
                const cleave = body.cleave === true;
                if (cleave) {
                  const offer = b.cleave;
                  requireValue(offer?.actorId === actor.id && offer.attackId === attack.id && attack.mastery === 'Cleave' &&
                    body.targetId !== offer.targetId && body.confirmedCleave === true && body.attackRange !== 'ranged' && slot === 'action',
                    'Cleave wymaga innego stworzenia w zasięgu broni, najwyżej 5 stóp od pierwszego celu.');
                  actor.cleaveTurn = `${b.round}:${current.id}`;
                  b.cleave = null;
                  attack = { ...attack, damageBonus: attack.damageBonus - Math.max(0, actor.attackAbilityModifiers?.[attack.ability] ?? 0) };
                } else if (slot === 'reaction') {
                  requireValue(!actor.reaction && !actor.reactionDeferred && attack.melee, 'Atak reakcyjny wymaga dostępnej reakcji i broni do walki wręcz.');
                  if (body.opportunityAttack === true) {
                    requireValue(actor.id !== current.id && body.targetId === current.id && !current.disengaged &&
                      canSeeConditionTarget(actor, current) && !hasSpellCondition(actor, 'shocking-grasp') && body.confirmedOpportunity === true, 'Atak okazyjny wymaga potwierdzenia wyzwalacza i widocznego celu opuszczającego zasięg.');
                    actor.reaction = 'Atak okazyjny';
                  } else {
                    requireValue(actor.rageProfile?.berserker && actor.level >= 10 && actor.barbarianDamageEvent?.sourceId === body.targetId && actor.barbarianDamageEvent.amount > 0 && body.within5Feet === true, 'Retaliation wymaga obrażeń od istoty w 5 stopach.');
                    actor.reaction = 'Retaliation'; actor.barbarianDamageEvent = null;
                  }
                } else if (monkBonus) {
                  requireValue(attack.id === 'unarmed' && !actor.wildShape, 'Akcja dodatkowa mnicha wymaga ciosu bez broni.');
                  actor.monkBonusAttacksLeft--;
                } else if (slot === 'bonus') {
                  requireValue(actor.characterId, 'Atak bonusowy potwora wymaga konkretnej zdolności. Rozstrzygnij ją jako zdolność specjalną GM.');
                  requireValue(!actor.bonus && canMakeLightAttack(actor, attack), 'Brak dostępnego ataku bonusowego inną lekką bronią.');
                  actor.lightExtraUsed = true;
                  actor.bonus = 'Atak';
                } else {
                  requireValue(!actor.action || actor.action === 'Atak' && (actor.attacksLeft > 0 || nickExtra), 'Akcja została wykorzystana.');
                  if (actor.multiattack && !body.useHaste) spendMonsterAttack(actor, attack.id);
                  if (!actor.action) {
                    actor.epicBlinkReady = true;
                    const pactExtra = !body.useHaste && !hasTimedModifier(actor, 'slow') && attack.pact && actor.pactAttackLimit > actor.maxAttacks;
                    if (pactExtra) actor.pactAttackOnly = attack.id;
                    actor.attacksLeft = hasTimedModifier(actor, 'slow') ? 1 : pactExtra ? actor.pactAttackLimit : actor.maxAttacks;
                  }
                  requireValue(!actor.pactAttackOnly || body.useHaste || nickExtra || attack.id === actor.pactAttackOnly && attack.pact,
                    'Dodatkowe ataki z inwokacji wymagają tej samej broni paktu.');
                  actor.action = 'Atak';
                  if (nickExtra) actor.lightExtraUsed = true;
                  else actor.attacksLeft--;
                  actor.usedLightWeapons ??= actor.usedWeapons.filter(id => actor.attacks.some(weapon => weapon.id === id && weapon.light));
                  actor.usedWeapons.push(attack.id);
                  if (attack.light) actor.usedLightWeapons.push(attack.id);
                }
                const target = b.fighters.find(f => f.id === body.targetId);
                requireValue(target && target.id !== actor.id && target.deathFailures < 3, 'Wybierz cel ataku.');
                if (body.vowTargetId != null) {
                  requireValue(slot === 'action' && actor.usedWeapons.length === 1, 'Vow of Enmity aktywuj przy rozpoczęciu akcji Atak.');
                  activateVow(db, b, actor, body.vowTargetId);
                  log(b, `${actor.name}: Vow of Enmity (1 minuta; zasięg i widoczność potwierdza GM).`);
                }
                const rageBonus = rageAttackDamage(actor, attack.ability);
                if (rageBonus) attack = { ...attack, damageBonus: attack.damageBonus + rageBonus };
                if (body.sanctuaryLost) { log(b, `${actor.name}: Sanctuary — traci ten atak.`); } else {
                const conditionModifiers = conditionAttackModifiers(actor, target, body);
                const master = masteryAttackFlags(actor, target);
                const disadvantage = Boolean(master.disadvantage || conditionModifiers.disadvantage || spellDisadvantage(actor, attack.ability) || attack.disadvantage || bondAdvantage(target, actor) || dodgeAttackDisadvantage(target, actor) || target.attackDisadvantage || body.disadvantage || lionDisadvantage(b, actor, target) || actor.mockery);
                endProtectiveSpell(db, actor, 'sanctuary');
                recordAttackRoll(b, actor, target, body, log); endSpeciesHide(db, actor);
                let advantage = Boolean(master.advantage || studiedAdvantage(actor, target) || actor.id === current.id && actor.moonlightStepAdvantage || conditionModifiers.advantage || body.advantage || hasSpellCondition(target, 'guiding-bolt') || hasSpellCondition(target, 'paralyzed') || bondAdvantage(actor, target) || vowAttackAdvantage(actor, target) || barbarianAttackAdvantage(actor, target, attack.ability) || wolfAttackAdvantage(b, actor, target));
                if (body.brutal) { requireValue(actor.rageProfile?.brutalDice && actor.recklessActive && attack.ability === 'str' && actor.id === current.id && !actor.brutalStrikeUsed && advantage && !disadvantage, 'Brutal Strike wymaga Reckless Attack, ataku STR z ułatwieniem, bez utrudnienia; raz na turę.'); advantage = false; actor.brutalStrikeUsed = true; }
                requireValue(int(body.roll, 1, 20) && (disadvantage === advantage || int(body.roll2, 1, 20)), 'Podaj wynik k20; przy ułatwieniu lub utrudnieniu podaj dwie kości.');
                const first = speciesD20(actor, body.roll, body.halflingRoll), second = speciesD20(actor, body.roll2, body.halflingRoll2);
                const roll = disadvantage === advantage ? first : disadvantage ? Math.min(first, second) : Math.max(first, second);
                actor.mockery = null;
                if (actor.id === current.id) actor.moonlightStepAdvantage = false;
                consumeSpellAttack(actor);
                consumeMasteryAttack(actor, target);
                target.spellConditions = (target.spellConditions ?? []).filter(e => e.kind !== 'guiding-bolt');
                const sundering = target.brutalEffects?.find(e => e.kind === 'sundering' && e.sourceId !== actor.id);
                const attackModifier = timedRollModifier(actor, body) + (sundering ? 5 : 0);
                if (sundering) target.brutalEffects = target.brutalEffects.filter(e => e !== sundering);
                const critThreshold = attack.id === 'unarmed' || !attack.id?.startsWith('beast:') ? actor.fighter?.criticalThreshold ?? 20 : 20;
                const naturalCritical = roll >= critThreshold;
                const hit = roll !== 1 && (naturalCritical || roll + attack.bonus + attackModifier - exhaustionPenalty(actor) >= timedAc(target));
                const missMessage = `${actor.name} → ${target.name}: ${roll} + ${attack.bonus}: pudło.`;
                const frenzy = hit ? frenzyDice(b, actor, attack.ability) : 0;
                if (frenzy) actor.frenzyUsed = true;
                const divineFury = hit && actor.rageProfile?.zealot && actor.rage && !actor.divineFuryUsed && actor.id === current.id;
                if (divineFury) actor.divineFuryUsed = true;
                const attackPending = { epicOverwhelming: actor.epicOffense && roll === 20, brutal: body.brutal === true, divineFury: Boolean(divineFury), hit: { melee: attackRange === 'melee' || attackRange !== 'ranged' && attack.melee === true, within5Feet: body.within5Feet === true }, sizeModifier: weaponSizeModifier(actor) && (attack.id === 'unarmed' || actor.characterId && !attack.id.startsWith('beast:') || body.sizeWeaponConfirmed === true) ? weaponSizeModifier(actor) : 0, kind: 'damage', actorId: actor.id, targetId: target.id, attack, frenzyDice: frenzy, critical: naturalCritical || conditionModifiers.criticalOnHit, attackTotal: roll + attack.bonus + attackModifier - exhaustionPenalty(actor) };
                const sneakTurn = `${b.round}:${current.id}`;
                if (actor.sneakAttackDice && actor.sneakAttackTurn !== sneakTurn && (attack.finesse || attack.melee === false)) {
                  const withAdvantage = advantage && !disadvantage;
                  const allyIds = advantage === disadvantage ? b.fighters.filter(ally => ally.id !== actor.id && ally.id !== target.id &&
                    ally.characterId && activeMember(db, session.id, ally) && ally.hp > 0 && !isIncapacitated(ally)).map(ally => ally.id) : [];
                  if (withAdvantage || allyIds.length) attackPending.sneakAttack = { dice: actor.sneakAttackDice, withAdvantage, allyIds };
                }
                b.lastRoll = { kind: 'attack', actorId: actor.id, targetId: target.id, natural: roll, total: attackPending.attackTotal, dc: timedAc(target), hit, critThreshold, pending: attackPending, missMessage, ...(!hit && { graze: grazeOffer(actor, attack, attackPending.hit.melee) }) };
                studiedResult(b, actor, target, hit);
                if (hit) b.pending = attackPending;
                }
              } else if (kind === 'graze') {
                const offer = openGraze(b), source = b.fighters.find(f => f.id === b.lastRoll?.actorId);
                requireValue(offer && canControl(source) && activeMember(db, session.id, source), 'Graze można zastosować tylko zaraz po własnym nietrafionym ataku opanowaną bronią.');
                const target = b.fighters.find(f => f.id === b.lastRoll.targetId);
                spare(b, target, body, offer.melee);
                damage(db, target, offer.amount, false, offer.attack.type, false, null, weaponDamageContext(source, offer.attack));
                b.lastRoll = null;
                log(b, `${source.name} → ${target.name}: Graze zadaje ${target.lastDamage.amount} obrażeń mimo pudła.`);
              } else if (kind === 'second-wind') {
                requireValue(actor.characterId && actor.secondWindMax > 0, 'Drugi oddech jest dostępny tylko dla wojownika.');
                requireValue(body.slot === 'bonus', 'Drugi oddech wymaga akcji bonusowej.');
                requireValue(!actor.bonus, 'Akcja bonusowa została już wykorzystana.');
                requireValue((actor.hp < actor.maxHp || actor.fighter?.tacticalShift && body.shiftFeet != null), 'Drugi oddech nie jest teraz potrzebny.');
                requireValue(actor.secondWindUses > 0, 'Brak dostępnych użyć Drugiego oddechu.');
                requireValue(int(body.roll, 1, 10), 'Podaj wynik k10 (1–10).');
                if (body.shiftFeet != null) {
                  requireValue(actor.fighter?.tacticalShift && body.confirmedMovement === true, 'Tactical Shift wymaga 5. poziomu wojownika i potwierdzonego ruchu.');
                  fighterShift(b, actor, body.shiftFeet, log, 'Tactical Shift');
                }
                const healed = healingBlocked(actor) ? 0 : Math.min(actor.maxHp - actor.hp, body.roll + actor.level);
                actor.hp += healed;
                actor.bonus = 'Drugi oddech';
                actor.secondWindUses--;
                const state = resourceState(db, actor.characterId);
                state.secondWindUses = actor.secondWindUses;
                saveResources(db, actor.characterId, state);
                persistVitals(db, actor);
                log(b, `${actor.name}: Drugi oddech przywraca ${healed} PW.`);
              } else if (kind === 'adrenaline-rush') {
                requireValue(actor.characterId && actor.adrenalineRushMax > 0, 'Adrenaline Rush jest dostępne tylko dla Orka.');
                requireValue(body.slot === 'bonus' && !actor.bonus, 'Adrenaline Rush wymaga dostępnej akcji bonusowej.');
                requireValue(actor.adrenalineRushUses > 0, 'Brak dostępnych użyć Adrenaline Rush.');
                actor.bonus = 'Adrenaline Rush';
                actor.extraMove += spellSpeed(actor); actor.extraFlyMove = (actor.extraFlyMove ?? 0) + spellFlySpeed(actor); actor.extraClimbMove = (actor.extraClimbMove ?? 0) + spellClimbSpeed(actor);
                gainTempHp(actor, proficiencyBonus(actor.level));
                actor.adrenalineRushUses--;
                const state = resourceState(db, actor.characterId);
                state.adrenalineRushUses = actor.adrenalineRushUses;
                saveResources(db, actor.characterId, state);
                persistVitals(db, actor);
                log(b, `${actor.name}: Adrenaline Rush — Zryw; tymczasowe PW: ${actor.tempHp} (nie sumują się).`);
              } else if (kind === 'breath-weapon') {
                requireValue(actor.characterId && actor.breathWeaponMax > 0, 'Broń Oddechowa jest dostępna tylko dla Smokowca z wybranym przodkiem.');
                requireValue(body.slot === 'action' && (!actor.action || actor.action === 'Atak' && actor.attacksLeft > 0), 'Broń Oddechowa zastępuje jeden atak akcji Atak.');
                requireValue(!actor.pactAttackOnly, 'Dodatkowe ataki czarnoksiężnika wymagają broni paktu.');
                requireValue(actor.breathWeaponUses > 0, 'Brak dostępnych użyć Broni Oddechowej.');
                if (!actor.action) { actor.epicBlinkReady = true; actor.attacksLeft = hasTimedModifier(actor, 'slow') ? 1 : actor.maxAttacks; }
                actor.action = 'Atak'; actor.attacksLeft--;
                actor.breathWeaponUses--;
                const state = resourceState(db, actor.characterId);
                state.breathWeaponUses = actor.breathWeaponUses;
                saveResources(db, actor.characterId, state);
                b.pending = { kind: 'request', actorId: actor.id, slot: 'action', description: `Broń Oddechowa: stożek 15 stóp lub linia 5 × 30 stóp; rzut obronny na ZR, ST ${actor.breathWeaponDC}; obrażenia ${actor.breathWeaponDamage}k10 (${actor.breathWeaponType}). GM wybiera cele i rozstrzyga obszar.`, breathWeapon: true };
                log(b, `${actor.name}: Broń Oddechowa (${actor.breathWeaponType}), pozostałe użycia: ${actor.breathWeaponUses}.`);
              } else if (kind === 'draconic-flight') {
                requireValue(actor.characterId && actor.draconicFlightAvailable, 'Lot Smoka jest niedostępny.');
                requireValue(body.slot === 'bonus' && !actor.bonus, 'Lot Smoka wymaga dostępnej akcji bonusowej.');
                actor.bonus = 'Lot Smoka';
                actor.speciesEffects ??= {};
                actor.speciesEffects.flight = { expiresAt: Date.now() + 600000, battleId: b.startedAt, endRound: b.round + 100 };
                actor.flying = true;
                actor.draconicFlightAvailable = false;
                const state = resourceState(db, actor.characterId);
                state.draconicFlightAvailable = false; state.speciesEffects = actor.speciesEffects;
                saveResources(db, actor.characterId, state);
                log(b, `${actor.name}: Lot Smoka — szybkość lotu ${spellFlySpeed(actor)} stóp przez 10 minut.`);
              } else if (kind === 'request') {
                requireValue(['action', 'bonus', 'reaction'].includes(body.slot) && !actor[body.slot], 'Ten rodzaj działania został wykorzystany.');
                requireValue(typeof body.description === 'string' && body.description.trim() && body.description.length <= 1000 && (body.roll == null || int(body.roll, 1, 20)), 'Opisz działanie i ewentualny wynik k20.');
                actor[body.slot] = 'Rozstrzyga GM'; b.pending = { kind: 'request', actorId: actor.id, slot: body.slot, description: body.description, ...(body.roll ? { roll: body.roll } : {}) };
                log(b, `${actor.name}: ${body.description}${body.roll ? ` (k20: ${body.roll})` : ''} — oczekuje na GM.`);
              } else {
                requireValue(['skip', 'dash', 'dodge', 'disengage', 'help'].includes(kind), 'Nieznane działanie.');
                const slot = kind === 'skip' ? body.slot : 'action';
                const skipAttacks = kind === 'skip' && (slot === 'action' && actor.action === 'Atak' && actor.attacksLeft > 0 || slot === 'bonus' && actor.monkBonusAttacksLeft > 0);
                requireValue(['action', 'bonus', 'reaction'].includes(slot) && (!actor[slot] || skipAttacks), 'Działanie zostało już wykorzystane.');
                const labels = { skip: 'Pominięto', dash: 'Zryw', dodge: 'Unik', disengage: 'Wycofanie', help: 'Pomoc' };
                if (kind === 'skip' && slot === 'reaction') actor.reactionDeferred = true;
                else actor[slot] = labels[kind];
                if (skipAttacks && slot === 'action') actor.attacksLeft = 0;
                if (skipAttacks && slot === 'bonus') actor.monkBonusAttacksLeft = 0;
                if (kind === 'dash') { actor.extraMove += spellSpeed(actor); actor.extraFlyMove = (actor.extraFlyMove ?? 0) + spellFlySpeed(actor); actor.extraClimbMove = (actor.extraClimbMove ?? 0) + spellClimbSpeed(actor); }
                if (kind === 'dodge') actor.dodge = true;
                if (kind === 'disengage') actor.disengaged = true;
                if (kind !== 'skip') log(b, `${actor.name}: ${labels[kind]}.`);
              }
            }
          }
        }
        finishSurgeAction(current, surgeState);
        finishHasteAction(current, hasteState);
        }
      }
    }
    if (battle.active && !battle.pending && battle.suspendedAction) {
      const p = battle.suspendedAction;
      const targetId = p.kind === 'damage' ? p.targetId : p.kind === 'spell' ? p.targets[0]?.id : null;
      const target = battle.fighters.find(f => f.id === targetId);
      if (target?.shieldAC && !p.peerless && !p.critical && p.attackTotal != null && p.attackTotal < timedAc(target)) {
        log(battle, `${target.name}: Shield blokuje trafienie.`);
        if (p.kind === 'spell' && p.spec.missHalf) {
          p.missed = true; p.targets[0].saved = true; p.stage = 'effect'; p.critical = false; p.hexDice = 0;
          battle.pending = p;
        }
      }
      else battle.pending = p;
      battle.suspendedAction = null;
    }
    if (action === 'act') validateSlowActions(battle, temporalBefore, body);
    const save = battle.pending;
    if (save?.kind === 'spell' && save.stage === 'save' && (save !== pendingBefore || pendingStageBefore !== 'save')) {
      const source = battle.fighters.find(f => f.id === (save.sourceId ?? save.actorId));
      if (source?.rage && save.targets.some(t => rageEnemy(source, battle.fighters.find(f => f.id === t.id)))) extendRage(battle, source);
    }
    finishSparing(battle);
    syncFallingChecks(battle);
    syncSourceConditions(db, battle);
    syncRage(db, battle);
    syncWildShapes(db, battle);
    syncDivineSense(db, battle);
    syncVows(battle);
    syncSpecies(db, battle);
    syncBarbarianFeatures(db, battle, persistVitals);
    for (const f of battle.fighters) { const before = slotsBefore.get(f.id); if (before && f.epicNightInvisible && body.kind !== 'epic-shadows' && ([f.action, f.bonus, f.reaction].some((value, i) => value && value !== before[i]) && f.action !== 'Atak' || f.action === 'Atak' && !f.attacksLeft && !battle.pending)) endEpicInvisible(db, f); }
    if (damageSourceId) for (const target of battle.fighters) if ((target.damageTaken ?? 0) > (damageBefore.get(target.id) ?? 0)) { target.speciesDamageEvent = { sourceId: damageSourceId, amount: target.lastDamage.amount }; target.barbarianDamageEvent = { sourceId: damageSourceId, amount: target.lastDamage.amount }; }
    if (action === 'act') recordFiendDefeats({ db, b: battle, before: hpBefore, sourceId: damageSourceId, activeMember, persistVitals, log });
    syncHex(db, battle);
    syncSpellConditions(battle, db);
    syncTimedEffects(db, battle, persistVitals);
    if (syncConditionConsequences(db, battle)) { syncSpellConditions(battle, db); syncTimedEffects(db, battle, persistVitals); }
    if (!battle.active) { battle.legendaryWindow = null; for (const f of battle.fighters) { f.rage = null; f.divineForm = null; } syncBarbarianFeatures(db, battle, persistVitals); releaseTimedEffects(db, battle); releaseSpecies(db, battle); }
    syncTurnUndead(battle);
    syncNatureSanctuary(battle);
    advanceRetaliations(battle);
    if (!battle.pending && !battle.suspendedAction && battle.weaponAfterAttack) {
      const { actorId, plan } = battle.weaponAfterAttack;
      const actor = battle.fighters.find(f => f.id === actorId);
      if (actor?.hp > 0 && !isIncapacitated(actor) && !actor.wildShape) changeCombatGear(db, battle, actor, plan, 'po ataku');
      delete battle.weaponAfterAttack;
    }
    const previousCurrent = battle.fighters[battle.turn]?.id;
    if (!battle.legendaryWindow || !battle.active) removeDeadMonsters(battle);
    const newCurrent = battle.fighters[battle.turn];
    if (battle.active && newCurrent.id !== previousCurrent) {
      clearMasterySource(battle, newCurrent);
      startFighterTurn(db, battle, newCurrent, persistVitals, log);
    }
    syncDelayedSpellDamage(battle);
    syncSpellZones(db, battle);
    syncRepeatSpells(db, battle);
    if (!battle.active && !battle.summary) battle.summary = {
      endedAt: Date.now(), rounds: battle.round,
      defeatedMonsterCount: battle.defeatedMonsters?.length ?? 0,
      remainingMonsterCount: battle.fighters.filter(f => !f.characterId).length,
      knockedOutMonsterCount: battle.fighters.filter(f => !f.characterId && knockedOut(f)).length,
    };
    if (!battle.pending) battle.fighters.forEach(f => { f.psiReduction = 0; });
    reconcileAttackMiss(battle);
    syncKnockouts(db, battle, log, persistVitals);
    battle.version++;
    const battleState = { ...battle, log: undefined, reactionsEnabled: undefined };
    db.prepare(`INSERT INTO session_battles (session_id, data) VALUES (?, ?) ON CONFLICT(session_id) DO UPDATE SET data = excluded.data`).run(session.id, JSON.stringify(battleState));
    saveBattleLog(db, battle);
    db.exec('RELEASE battle_action');
    return reply(200, response());
  } catch (e) { db.exec('ROLLBACK TO battle_action; RELEASE battle_action'); return reply(409, { error: ruleMessage(e), ...(unresolved && { unresolved }) }); }
}
