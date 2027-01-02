import { classLevel, subclassLevel, proficiencyBonus } from '../shared/class-levels.mjs';
import { characterById } from './characters.mjs';
import { poolLeft, poolMax, restPools } from '../shared/class-pools.mjs';
import { abilityKinds, chargesWard, chargeWard, featureCast, isFeatureCast, passAbilityTime, poolsFor, restAbilities, spendFeatureCast, useAbility } from './class-abilities.mjs';
import { check, RuleError, ruleMessage } from '../shared/errors.mjs';
import { Question } from './reactions/flow.mjs';
import { inActiveCombat } from './active-battle.mjs';
import { selectedFightingStyles, wizardCantrips } from '../shared/fighting-style.mjs';
import { fighterProfile } from './fighter.mjs';
import { advanceWildShape, convertDruidResources, druidConversionKinds, payWildCompanion, restDruid, wildShapeUses } from './druid.mjs';
import { clericResources, divineIntervention, interventionAllows, restCleric } from './cleric.mjs';
import { activeInspiration, bardResources, isBard, recoverInspiration } from './bard.mjs';
import { advanceSpeciesTime } from './species.mjs';
import { speciesOutside } from './species-outside.mjs';
import { characterZoneConditions } from './spell-zones.mjs';
import { endProtectiveSpell } from './protective-spells.mjs';
import { formsUpTo, timedSpeedMultiplier, timedFlySpeed, timedSize, timedDarkvision } from '../shared/timed-effects.mjs';
import { formOf, refusedInForm, sheetForm, sheetPossibleInForm } from './transformations.mjs';
import { spellClimbSpeed } from './spell-conditions.mjs';
import { conditionsOf, conditionSpeedZero, isIncapacitated } from '../shared/conditions.mjs';
import { restWarlock, useWarlockFeature } from './warlock-features.mjs';
import { psiResources, restPsi } from './psi-warrior.mjs';
import { paladinResources } from './paladin.mjs';
import { canCastInWildShape, druidCantripRange, druidProfile, druidForms, isDruid, isLandDruid, isMoonDruid, landWard } from '../shared/druid.mjs';
import { warlockProfile } from '../shared/warlock.mjs';
import { rageProfile } from '../shared/barbarian.mjs';
import { selectedOriginFeats, originSpellGrants } from '../shared/origin-feats.mjs';
import { spellcastingProfile, spellcastingStats, spellById, validateSpellSelection } from '../shared/spellcasting.mjs';
import { spellEffects, spellAction } from '../shared/combat-spells.mjs';
import { statisticsSummary } from './statistics-summary.mjs';
import { defensiveEquipment } from './armor-class.mjs';
import { emptyStatistics } from './statistics.mjs';
import { characterTraits, dragonbornAncestryProfile, goliathAncestryProfile, tieflingLegacyProfile } from '../shared/character-traits.mjs';
import { advanceEffectTime, characterTimedEffects, formOnSheet, applyTimedEffect, dismissTimedEffect, endOnSheets } from './timed-effects.mjs';
import { timedAc, timedHpBonus, timedSpeedBonus, timedSpellDefinitions } from '../shared/timed-effects.mjs';
import { endConcentration, startConcentration } from './concentration.mjs';
import { isTireless, tirelessProfile } from './ranger.mjs';
import { craftItem, finishLongRestCrafting } from './crafting.mjs';
import { closeOffers, decideInspiration, describeGrants, inspirationKinds, inspiringMagicView, noteIllusion, spareInspirationView, understandingOfDeathReady, knowledgeFromTheDead } from './inspiration.mjs';
import { playSong, songView } from './musician.mjs';
import { advanceKnockout, storedKnockout } from './knockout.mjs';
import { finishLongRest, hitDiceStatus, spendHitDie } from './rest-vitals.mjs';
import { isWizard } from './rest-recovery.mjs';
import { isResting, partyRest, restOf } from './rests.mjs';
import { randomUUID } from 'node:crypto';
import { takeDeathWard } from './death-ward.mjs';
import { callCompanion, companionKinds, publicCompanions, restCompanions, useCompanion } from './companions.mjs';
import { companionSources } from '../shared/companions.mjs';
import { isBattleMaster } from '../shared/maneuvers.mjs';

export const resourceState = (db, id, { persistDefault = true } = {}) => {
  const row = db.prepare('SELECT data FROM character_spell_resources WHERE character_id = ?').get(id);
  if (row) return JSON.parse(row.data);
  const initial = { spent: Array(9).fill(0), pactSpent: 0, arcanum: {}, tieflingLegacyUses: {}, secondWindUses: null, adrenalineRushUses: null, breathWeaponUses: null, giantAncestryUses: null, largeFormAvailable: true, draconicFlightAvailable: true, relentlessEnduranceAvailable: true, heroicInspirationAvailable: null, version: 0 };
  if (persistDefault) db.prepare('INSERT INTO character_spell_resources (character_id, data) VALUES (?, ?)').run(id, JSON.stringify(initial));
  return initial;
};
export { proficiencyBonus };
export const speciesResourceState = (db, id, character = null) => {
  const c = character ?? characterById(db, id);
  const state = resourceState(db, id, { persistDefault: false });
  const maxAdrenalineRush = c?.species === 'Ork (Orc)' ? proficiencyBonus(c.level) : 0;
  const row = db.prepare('SELECT data FROM character_statistics WHERE character_id = ?').get(id);
  const stats = row ? JSON.parse(row.data) : emptyStatistics();
  const traits = character ? characterTraits(character, stats) : null;
  const dragonborn = c?.species === 'Smokowiec (Dragonborn)' ? traits?.ancestry ?? dragonbornAncestryProfile(stats.traits?.dragonbornAncestry?.[0]) : null;
  const maxBreathWeapon = dragonborn ? proficiencyBonus(c.level) : 0;
  const tieflingLegacy = c?.species === 'Diabelstwo (Tiefling)' ? tieflingLegacyProfile(stats.traits?.tieflingLegacy?.[0]) : null;
  const maxFlight = dragonborn && c.level >= 5 ? 1 : 0;
  const goliathAncestry = c?.species === 'Goliat (Goliath)'
    ? traits?.goliathAncestry ?? goliathAncestryProfile(stats.traits?.giantAncestry?.[0])
    : null;
  const maxGiantAncestry = goliathAncestry ? proficiencyBonus(c.level) : 0;
  const maxLargeForm = goliathAncestry && c.level >= 5 ? 1 : 0;
  const human = c?.species === 'Człowiek (Human)';
  if (maxAdrenalineRush && state.adrenalineRushUses == null) state.adrenalineRushUses = maxAdrenalineRush;
  if (maxBreathWeapon && state.breathWeaponUses == null) state.breathWeaponUses = maxBreathWeapon;
  if (state.draconicFlightAvailable == null) state.draconicFlightAvailable = true;
  if (state.relentlessEnduranceAvailable == null) state.relentlessEnduranceAvailable = true;
  if (human && state.heroicInspirationAvailable == null) state.heroicInspirationAvailable = true;
  if (maxGiantAncestry && state.giantAncestryUses == null) state.giantAncestryUses = maxGiantAncestry;
  if (state.largeFormAvailable == null) state.largeFormAvailable = true;
  return {
    name: c?.species ?? '', level: c?.level ?? 1,
    effects: Object.fromEntries(Object.entries(state.speciesEffects ?? {}).filter(([key, e]) => e.expiresAt > Date.now())),
    healingHandsAvailable: c?.species === 'Aasimar' && !state.healingHandsUsed,
    revelationAvailable: c?.species === 'Aasimar' && c.level >= 3 && !state.revelationUsed,
    stonecunningRemaining: c?.species === 'Krasnolud (Dwarf)' ? Math.max(0, proficiencyBonus(c.level) - (state.stonecunningUses ?? 0)) : 0,
    gnomeDevices: (state.gnomeDevices ?? []).filter(d => d.expiresAt > Date.now()),
    rockGnome: c?.species === 'Gnom (Gnome)' && stats.traits?.gnomeLineage?.[0] === 'rock',
    maxAdrenalineRush, adrenalineRushUses: Math.min(maxAdrenalineRush, state.adrenalineRushUses ?? maxAdrenalineRush),
    maxBreathWeapon, breathWeaponUses: Math.min(maxBreathWeapon, state.breathWeaponUses ?? maxBreathWeapon),
    breathWeaponDamage: maxBreathWeapon ? (c.level >= 17 ? 4 : c.level >= 11 ? 3 : c.level >= 5 ? 2 : 1) : 0,
    breathWeaponType: dragonborn?.damageType ?? null, draconicFlightAvailable: Boolean(maxFlight && state.draconicFlightAvailable !== false),
    goliathAncestry, giantAncestry: goliathAncestry, maxGiantAncestry, giantAncestryUses: Math.min(maxGiantAncestry, state.giantAncestryUses ?? maxGiantAncestry),
    largeFormAvailable: Boolean(maxLargeForm && state.largeFormAvailable !== false),
    tieflingLegacy, tieflingLegacyUses: tieflingLegacy ? Object.fromEntries(tieflingLegacy.spells.filter((spell, index) => index > 0 && (c.level >= (index === 1 ? 3 : 5))).map(spell => [spell, state.tieflingLegacyUses?.[spell] !== true])) : {},
    relentlessEnduranceAvailable: c?.species === 'Ork (Orc)' && state.relentlessEnduranceAvailable !== false,
    heroicInspirationAvailable: state.heroicInspirationAvailable ?? human,
  };
};
export const secondWindMaximum = character => poolMax('second-wind', character);
export function saveResources(db, id, state) {
  state.version = (state.version || 0) + 1;
  // How many saves come from a version that knows the source of Temporary Hit Points.
  state.saved = (state.saved ?? 0) + 1;
  db.prepare(`INSERT INTO character_spell_resources (character_id, data) VALUES (?, ?)
    ON CONFLICT(character_id) DO UPDATE SET data = excluded.data`).run(id, JSON.stringify(state));
}
export function casterData(db, id) {
  characterTimedEffects(db, id);
  const character = characterById(db, id);
  const row = db.prepare('SELECT data FROM character_statistics WHERE character_id = ?').get(id);
  const stats = row ? JSON.parse(row.data) : emptyStatistics();
  const profile = spellcastingProfile(character, stats.spells, stats.traits);
  const error = validateSpellSelection(character, stats.spells);
  const arcaneWarrior = selectedFightingStyles(stats.choices).includes('arcane-warrior') ? stats.choices.arcaneWarrior : null;
  const validArcaneAbility = ['int', 'wis', 'cha'].includes(arcaneWarrior?.ability);
  const ids = new Set(profile.automatic.map(s => s.id));
  for (const group of profile.groups.filter(g => g.id !== 'book')) for (const id of stats.spells.selections[group.id] ?? []) if (group.options.some(s => s.id === id)) ids.add(id);
  const arcaneCantrips = new Set(validArcaneAbility ?
    (arcaneWarrior.cantrips ?? []).filter(id => !ids.has(id) && wizardCantrips.some(spell => spell.id === id)) : []);
  for (const id of arcaneCantrips) ids.add(id);
  const bookRituals = new Set();
  for (const id of stats.spells.selections.book ?? []) {
    if (!ids.has(id) && profile.groups.find(g => g.id === 'book')?.options.some(s => s.id === id && /\bor Ritual\b/i.test(s.castingTime))) { bookRituals.add(id); ids.add(id); }
  }
  const equipment = defensiveEquipment(db, id);
  const state = resourceState(db, id, { persistDefault: false }), s = statisticsSummary(character, stats, equipment);
  const slots = profile.pactSlotLevel ? [] : profile.slots.map((base, i) => base + (isDruid(character) ? state.druidCreatedSlots?.[i + 1] ?? 0 : 0)).map((total, i) => ({ level: i + 1, total, remaining: Math.max(0, total - (state.spent[i] ?? 0)), source: 'slot' })).filter(s => s.total);
  if (profile.pactSlotLevel) slots.push({ level: profile.pactSlotLevel, total: profile.slots[0], remaining: Math.max(0, profile.slots[0] - state.pactSpent), source: 'pact' });
  const originGrants = originSpellGrants(selectedOriginFeats(character, stats.traits), stats.traits);
  const species = speciesResourceState(db, id, character);
  // Spell Thief: a stolen spell is prepared here and lost to its caster.
  for (const stolen of state.stolenSpells ?? []) ids.add(stolen.spellId);
  for (const lost of state.lostSpells ?? []) ids.delete(lost.spellId);
  const own = { character, stats, state }, pools = poolsFor(own, s), channel = clericResources(character, state, stats.spells?.choices)?.channelRemaining ?? 0;
  const spells = [...ids].map(id => spellById.get(id)).filter(Boolean).map(spell => {
    const arcanum = profile.groups.find(g => g.id.startsWith('arcanum') && stats.spells.selections[g.id]?.includes(spell.id));
    const origin = originGrants.find(g => g.id === spell.id);
    const automatic = profile.automatic.find(s => s.id === spell.id);
    if (automatic?.speciesFreeMaximum) species.tieflingLegacyUses[spell.id] = (state.speciesSpellUses?.[spell.id] ?? 0) < automatic.speciesFreeMaximum;
    const spellcastingAbility = arcaneCantrips.has(spell.id) ? arcaneWarrior.ability : automatic?.spellcastingAbility ?? origin?.ability ?? profile.ability;
    const modifier = s.abilities[spellcastingAbility]?.modifier ?? null;
    const druidCantrip = isDruid(character) && spell.level === 0 && (spell.classes.includes('druid') && stats.spells.selections.cantrips?.includes(spell.id) || automatic?.reason === character.subclass);
    return {
      ...spell,
      ...(druidCantrip ? { range: druidCantripRange(character, spell, stats.spells.choices), druidCantrip } : {}),
      speciesFreeRemaining: automatic?.speciesFreeMaximum ? Math.max(0, automatic.speciesFreeMaximum - (state.speciesSpellUses?.[spell.id] ?? 0)) : undefined,
      speciesFreeMaximum: automatic?.speciesFreeMaximum,
      legacySpell: Object.hasOwn(species.tieflingLegacyUses, spell.id),
      legacyFreeCast: species.tieflingLegacyUses[spell.id] === true,
      spellcastingAbility,
      ability: modifier,
      ...spellcastingStats(modifier, s.proficiency),
      ritualOnly: automatic?.ritualOnly === true || bookRituals.has(spell.id),
      originAbility: origin?.ability,
      originFreeCast: originGrants.some(g => g.id === spell.id && g.freeCast && !state.originSpellUses?.[g.reason]),
      signatureFreeCast: classLevel(character, 'Wizard') >= 20 && spell.level === 3 &&
        stats.spells.selections.signature?.includes(spell.id) && !state.signatureSpellUses?.[spell.id],
      naturalRecoveryFreeCast: subclassLevel(character, 'Circle of the Land') >= 6 && spell.level > 0 &&
        profile.automatic.some(g => g.id === spell.id && g.reason === 'Circle of the Land') && !state.naturalRecoveryCastUsed,
      action: spellAction(spell),
      effect: spellEffects[spell.id] ?? null,
      featureCast: featureCast({ character, pools, channel }, spell.id),
      arcanum: Boolean(arcanum),
      arcanumRemaining: arcanum ? !state.arcanum[spell.id] : false,
    };
  });
  return { character, stats, summary: s, profile, state, equipment, pools, blocked: s.spellcastingBlocked && !(state.wildShape?.expiresAt > Date.now()), ability: s.abilities[profile.ability]?.modifier ?? null, attack: s.spellAttack, dc: s.spellDc, slots, spells, species, error };
}
// Filled by outside-abilities.mjs. It works by the rules of a battle, which import this
// file, so an import here would close a circle.
export const outsideBattle = { list: () => [], includes: () => false, use: null };
// The sheet also lists the abilities that can be used outside a battle.
export const sheetView = (db, id) => ({ ...publicCaster(db, id), abilities: outsideBattle.list(db, id) });
export function publicCaster(db, id, c = casterData(db, id)) {
  const { summary } = c;
  const timedEffects = c.state.activeEffects ?? [];
  // Under Polymorph the species and the class give nothing.
  const shape = sheetForm(timedEffects), speciesEffects = shape ? {} : c.species.effects;
  const conditionSubject = { poisonConditionImmune: !shape && Boolean(landWard(c.character, c.stats.spells.choices)), speciesEffects, zoneConditions: characterZoneConditions(db, id), hp: summary.hp, knockedOut: c.state.knockedOut, conditionSources: c.state.conditionSources, exhaustion: c.state.exhaustion, manualConditions: c.state.manualConditions, timedEffects, prone: c.state.prone };
  if (isIncapacitated(conditionSubject)) delete speciesEffects.flight;
  const conditions = [...conditionsOf(conditionSubject)];
  const wild = c.state.wildShape?.expiresAt > Date.now() ? druidForms.find(f => f.id === c.state.wildShape.formId) : null, form = shape ?? wild;
  const traits = characterTraits(c.character, c.stats);
  const walk = form?.speed ?? summary.speed;
  const baseAc = form && form === wild && isMoonDruid(c.character) ? Math.max(form.ac, 13 + (summary.abilities.wis.modifier ?? 0)) : form?.ac ?? summary.ac;
  const effectiveStats = {
    hp: summary.hp,
    maxHp: summary.maxHp == null ? null : summary.maxHp + timedHpBonus(timedEffects),
    ac: timedAc({ ac: baseAc, timedEffects, dexModifier: form ? Math.floor((form.dex - 10) / 2) : summary.abilities.dex.modifier,
      wearingArmor: !form && c.equipment.some(i => i.equipped && i.armorCategory && i.armorCategory !== 'shield'),
      equipmentShieldBonus: form || summary.untrainedShield ? 0 : Number.parseInt(c.equipment.find(i => i.equipped && i.armorCategory === 'shield')?.armorClass ?? '0', 10) || 0,
      equipmentAcBonus: form ? 0 : summary.equipmentAcBonus }),
    speed: conditionSpeedZero(conditionSubject) ? 0 : walk == null ? null : Math.floor(Math.max(0, walk + timedSpeedBonus(conditionSubject) - 5 * (c.state.exhaustion ?? 0)) * timedSpeedMultiplier(conditionSubject)),
  };
  const flight = timedFlySpeed({ ...conditionSubject, speed: walk ?? 0, flySpeed: form?.fly ?? 0 });
  effectiveStats.flySpeed = conditionSpeedZero(conditionSubject) || !flight ? 0 : Math.floor(Math.max(0, flight + timedSpeedBonus(conditionSubject) - 5 * (c.state.exhaustion ?? 0)) * timedSpeedMultiplier(conditionSubject));
  effectiveStats.tremorsense = speciesEffects.stonecunning ? 60 : 0;
  effectiveStats.size = timedSize({ size: form?.size ?? traits.size, timedEffects, speciesEffects });
  effectiveStats.darkvision = timedDarkvision({ darkvision: form ? form.darkvision ?? 0 : traits.darkvision, timedEffects });
  effectiveStats.swimSpeed = spellClimbSpeed({ ...conditionSubject, speed: walk ?? 0, climbSpeed: form ? form.swim ?? 0 : traits.swimSpeed == null ? 0 : walk ?? 0 });
  effectiveStats.climbSpeed = spellClimbSpeed({ ...conditionSubject, speed: form?.speed ?? summary.speed ?? 0, climbSpeed: form?.climb ?? (traits.climbSpeed == null ? 0 : summary.speed ?? 0) });
  const rest = restOf(db, id, c.state);
  const view = { level: c.character.level, conditions, resting: rest && { kind: rest.kind, stopped: Boolean(rest.stopped) }, knockedOut: Boolean(storedKnockout(c.state, summary.hp)), effectiveStats, fighter: fighterProfile(c.character, c.state), cleric: clericResources(c.character, c.state, c.stats.spells.choices), bard: bardResources(c.character, c.ability, c.state), bardicInspiration: activeInspiration(c.state), hitDice: hitDiceStatus(c.character, c.stats, c.state), fastCraftOpen: c.state.fastCraftOpen === true, song: songView(db, c.character, c.stats, c.state), spareInspiration: spareInspirationView(db, id, c.state), inspiringMagic: inspiringMagicView(db, id, c.state), understandingOfDeath: understandingOfDeathReady(db, id, c.state, traits.feats), knowledgeFromTheDead: knowledgeFromTheDead(db, id, traits.feats), tireless: tirelessProfile(c.character, c.stats.values.wis, c.state), activeEffects: publicEffects(c.state.activeEffects), concentration: c.state.concentration ?? null, warlock: warlockProfile(c.character, c.stats.values.cha, c.state), psiWarrior: psiResources(c.character, c.state), paladin: { ...paladinResources(c.character, c.state), channelDivinityDc: c.dc }, druid: { ...druidProfile(c.character), uses: wildShapeUses(c.character, c.state), wildResurgenceSlotAvailable: classLevel(c.character, 'Druid') >= 5 && !c.state.wildResurgenceSlotUsed, natureMagicianAvailable: druidProfile(c.character).archdruid && !c.state.natureMagicianUsed, naturalRecoveryCastAvailable: subclassLevel(c.character, 'Circle of the Land') >= 6 && !c.state.naturalRecoveryCastUsed, naturalRecoverySlotsAvailable: subclassLevel(c.character, 'Circle of the Land') >= 6 && !c.state.naturalRecoverySlotsUsed, moonlightStepRemaining: poolLeft('moonlight-step', c.character, c.state, { wis: c.ability }), forms: c.stats.traits?.druidForms ?? [], wildShape: c.state.wildShape?.expiresAt > Date.now() ? c.state.wildShape : null, companion: c.state.wildCompanion ?? null }, slots: c.slots, spells: c.spells, ability: c.ability, attack: c.attack, dc: c.dc, error: c.error, species: c.species, barbarian: { ...rageProfile(c.character), uses: Math.min(rageProfile(c.character).max, c.state.rageUses ?? rageProfile(c.character).max), relentlessDC: c.state.relentlessRageDC ?? 10, recoveryAvailable: c.state.persistentRageAvailable !== false }, pools: c.pools, arcaneWard: c.state.arcaneWard ?? null, cosmicOmen: c.state.cosmicOmen ?? null, hpDebts: c.state.hpDebts ?? [], stolenSpells: c.state.stolenSpells ?? [], lostSpells: c.state.lostSpells ?? [], reactionSettings: c.state.reactionSettings ?? null, companions: publicCompanions(c), invocations: c.stats.traits?.invocations ?? [], maneuvers: isBattleMaster(c.character) ? c.stats.traits?.maneuvers ?? [] : [], resourceVersion: c.state.version };
  return shape ? { ...view, ...withoutSheet(view), shape: { spell: formOf({ timedEffects }).name, name: shape.name } } : view;
}
// What the page would offer, but the shape of a beast does not allow.
const withoutSheet = ({ species, warlock }) => ({ song: null, fastCraftOpen: false, understandingOfDeath: false, knowledgeFromTheDead: false, tireless: null,
  species: { ...species, effects: {}, healingHandsAvailable: false, revelationAvailable: false, stonecunningRemaining: 0, rockGnome: false, maxAdrenalineRush: 0, largeFormAvailable: false, draconicFlightAvailable: false },
  warlock: { ...warlock, luckRemaining: 0, greatOldOne: false, clairvoyantCombatant: false, thoughtShield: false } });
// The DC of an effect that a monster has put on the character is known only to the GM, who sees it in the battle.
const publicEffects = (effects = []) => effects.map(({ dc, attack, ...effect }) => effect.sourceCharacterId ? { ...effect, dc, attack } : effect);
// Spells that Divine Intervention can cast now, read when the player opens its form.
export function interventionSpells(db, id) {
  const c = casterData(db, id), profile = clericResources(c.character, c.state);
  if (!profile?.interventionAvailable) return [];
  return [...spellById.values()].filter(spell => interventionAllows(profile, spell)).map(spell => ({ ...interventionSpell(spell), spellcastingAbility: 'wis', ability: c.ability, attack: c.attack, dc: c.dc }));
}
const interventionSpell = spell => ({ ...spell, components: spell.components.replace(/(,\s*)?\bM\b(\s*\(.*\))?\s*$/, ''), action: 'action', effect: spellEffects[spell.id] ?? null });
export function spendSpell(db, id, ...rest) {
  const cast = spendCasting(db, id, ...rest);
  if (noteIllusion(cast.character, cast.stats, cast.state, cast.spell)) saveResources(db, id, cast.state);
  return cast;
}
function spendCasting(db, id, spellId, level, source, options = {}) {
  const c = casterData(db, id);
  if (c.state.activeEffects?.some(effect => effect.modifiers.form)) throw new RuleError('Polymorph: w postaci bestii nie mówisz i nie rzucasz czarów.');
  if (source === 'divine-intervention') {
    const original = spellById.get(spellId);
    divineIntervention(c.character, c.state, original, level, options.interventionRolls);
    const spell = interventionSpell(original);
    saveResources(db, id, c.state);
    return { ...c, spell, castingLevel: level };
  }
  const spell = c.spells.find(s => s.id === spellId);
  if (c.state.wildShape?.expiresAt > Date.now() && !canCastInWildShape(c.character, spell)) throw new RuleError('Tego czaru nie można rzucić w Wild Shape.');
  if (c.error || !spell) throw new RuleError(c.error || 'Ten czar nie jest przygotowany ani dostępny dla postaci.');
  if (spell.ritualOnly && !options.ritual) throw new RuleError('Ten czar jest dostępny wyłącznie jako rytuał poza walką.');
  if (!spell.action && !options.outsideCombat) throw new RuleError('Ten czar wymaga dłuższego czasu rzucania; rozstrzyga go GM.');
  if (source === 'ritual') {
    if (!options.outsideCombat || !options.ritual || !(spell.ritualOnly || /\bor Ritual\b/i.test(spell.castingTime)) || level !== spell.level) throw new RuleError('Rytuał jest niedostępny albo ma niepoprawny krąg.');
  } else if (source === 'legacy') {
    if (!spell.legacyFreeCast || level !== spell.level) throw new RuleError('Czar gatunku: brak bezpłatnego użycia lub niepoprawny krąg czaru.');
    const speciesGrant = c.profile.automatic.find(s => s.id === spellId && s.speciesFreeMaximum);
    if (speciesGrant) {
      c.state.speciesSpellUses ??= {};
      c.state.speciesSpellUses[spellId] = (c.state.speciesSpellUses[spellId] ?? 0) + 1;
    } else {
      c.state.tieflingLegacyUses ??= {};
      c.state.tieflingLegacyUses[spellId] = true;
    }
    saveResources(db, id, c.state);
  } else if (spell.originFreeCast && source === 'origin') {
    if (level !== spell.level) throw new RuleError('Bezpłatny czar atutu używa swojego podstawowego kręgu.');
    const grant = originSpellGrants(selectedOriginFeats(c.character, c.stats.traits), c.stats.traits).find(g => g.id === spellId && g.freeCast && !c.state.originSpellUses?.[g.reason]);
    c.state.originSpellUses ??= {};
    c.state.originSpellUses[grant.reason] = true;
    saveResources(db, id, c.state);
  } else if (source === 'signature') {
    if (!spell.signatureFreeCast || level !== spell.level) throw new RuleError('Signature Spells wymaga wolnego użycia czaru z 3. kręgu.');
    c.state.signatureSpellUses ??= {};
    c.state.signatureSpellUses[spellId] = true;
    saveResources(db, id, c.state);
  } else if (source === 'natural-recovery') {
    if (!spell.naturalRecoveryFreeCast || level !== spell.level) throw new RuleError('Natural Recovery wymaga dostępnego użycia czaru kręgu w jego podstawowym kręgu.');
    c.state.naturalRecoveryCastUsed = true;
    saveResources(db, id, c.state);
  } else if (isFeatureCast(source)) {
    if (spell.featureCast !== source || level !== spell.level) throw new RuleError('Ta zdolność nie pozwala teraz rzucić tego czaru.');
    const change = spendFeatureCast(c, spell, source);
    saveResources(db, id, c.state);
    return { ...c, ability: spell.ability, attack: spell.attack, dc: spell.dc, spell, castingLevel: level, ...change };
  } else if (source === 'paladin-smite') {
    if (spellId !== 'divine-smite' || level !== 1 || !paladinResources(c.character, c.state).smiteAvailable) throw new RuleError('Paladin’s Smite jest teraz niedostępny.');
    c.state.paladinSmiteUsed = true; saveResources(db, id, c.state);
  } else if (spell.level === 0) {
    if (level !== 0) throw new RuleError('Sztuczki nie zużywają miejsc na czary.');
  } else if (source === 'arcanum') {
    if (!spell.arcanum || !spell.arcanumRemaining || level !== spell.level) throw new RuleError('Mystic Arcanum jest niedostępne.');
    c.state.arcanum[spell.id] = true; saveResources(db, id, c.state);
  } else {
    // Pact Magic has a single pool whose level is set by the class progression.
    const slot = c.slots.find(s => s.source === source && s.remaining > 0 && (source === 'pact' || s.level === level));
    if (!slot || slot.level < spell.level) throw new RuleError('Brak miejsca na czar odpowiedniego kręgu.');
    level = slot.level;
    if (source === 'pact') c.state.pactSpent++; else c.state.spent[level - 1] = (c.state.spent[level - 1] ?? 0) + 1;
    saveResources(db, id, c.state);
  }
  return { ...c, ability: spell.ability, attack: spell.attack, dc: spell.dc, spell, castingLevel: level };
}
export function handleSpellResources(db, user, path, method, body, send, { casting = null } = {}) {
  const prayer = path.match(/^\/api\/characters\/([1-9]\d*)\/intervention-spells$/);
  if (prayer && method === 'GET') {
    const id = Number(prayer[1]), mine = db.prepare('SELECT 1 FROM characters WHERE id = ? AND user_id = ?').get(id, user.id);
    send(mine ? 200 : 404, mine ? { spells: interventionSpells(db, id) } : { error: 'Nie znaleziono postaci.' });
    return true;
  }
  const own = path.match(/^\/api\/characters\/([1-9]\d*)\/spell-resources$/);
  const rest = path.match(/^\/api\/games\/([1-9]\d*)\/spell-rest$/);
  if (!own && !rest) return false;
  const reply = (status, data) => { send(status, data); return true; };
  if (own) {
    const id = Number(own[1]);
    if (!db.prepare('SELECT 1 FROM characters WHERE id = ? AND user_id = ?').get(id, user.id)) return reply(404, { error: 'Nie znaleziono postaci.' });
    if (method === 'POST') {
      const saved = db.prepare('SELECT data FROM character_statistics WHERE character_id = ?').get(id);
      if (saved && !inActiveCombat(db, id) && storedKnockout(resourceState(db, id, { persistDefault: false }), JSON.parse(saved.data).values?.hp))
        return reply(409, { error: 'Postać jest nieprzytomna. Ocknie się po krótkim odpoczynku, odzyskaniu PW albo pierwszej pomocy.' });
    }
    if (method === 'POST' && (['ritual', 'contact-patron'].includes(body.kind) || body.kind === 'cast-outside-combat' && spellById.get(body.spellId)?.level !== 0) && isResting(db, id))
      return reply(409, { error: 'Trwa odpoczynek, a rzucenie tego czaru go przerywa. Poproś MG, żeby najpierw oznaczył przerwanie.' });
    // Buttons may be out of date, so the rule is here, before any ability is looked at.
    if (method === 'POST' && !inActiveCombat(db, id)) {
      const form = formOnSheet(db, id);
      if (form && !sheetPossibleInForm(body)) return reply(409, { error: refusedInForm(form.name) });
    }
    if (method === 'POST' && druidConversionKinds.includes(body.kind)) {
      db.exec('SAVEPOINT druid_conversion');
      try {
        const c = casterData(db, id);
        if (body.version !== c.state.version) throw new RuleError('Zasoby zmieniły się. Odśwież kartę postaci.');
        if (inActiveCombat(db, id)) throw new RuleError('W trakcie walki użyj akcji walki.');
        convertDruidResources(db, c, body);
        const spellcasting = sheetView(db, id);
        db.exec('RELEASE druid_conversion');
        return reply(200, { spellcasting });
      } catch (error) {
        db.exec('ROLLBACK TO druid_conversion; RELEASE druid_conversion');
        return reply(409, { error: ruleMessage(error) });
      }
    }
    if (method === 'POST' && body.kind === 'bard-font') {
      db.exec('SAVEPOINT bard_font');
      try {
        const c = casterData(db, id);
        if (body.version !== c.state.version) throw new RuleError('Zasoby zmieniły się. Odśwież kartę.');
        if (inActiveCombat(db, id)) throw new RuleError('W trakcie walki użyj akcji walki.');
        recoverInspiration(c, body.level);
        saveResources(db, id, c.state);
        const spellcasting = sheetView(db, id);
        db.exec('RELEASE bard_font');
        return reply(200, { spellcasting });
      } catch (error) {
        db.exec('ROLLBACK TO bard_font; RELEASE bard_font');
        return reply(409, { error: ruleMessage(error) });
      }
    }
    if (method === 'POST' && body.kind === 'spend-hit-die') {
      const c = casterData(db, id);
      if (body.version !== c.state.version) return reply(409, { error: 'Zasoby zmieniły się. Odśwież kartę.' });
      if (inActiveCombat(db, id)) return reply(409, { error: 'W trakcie walki nie można odpoczywać.' });
      try {
        const healed = spendHitDie(c.character, c.stats, c.state, body.roll);
        saveStatistics(db, id, c.stats);
        saveResources(db, id, c.state);
        return reply(200, { spellcasting: sheetView(db, id), healed });
      } catch (error) { return reply(409, { error: ruleMessage(error) }); }
    }
    if (method === 'POST' && ['encouraging-song', ...inspirationKinds].includes(body.kind)) {
      const c = casterData(db, id);
      if (body.version !== c.state.version) return reply(409, { error: 'Zasoby zmieniły się. Odśwież kartę.' });
      if (inActiveCombat(db, id)) return reply(409, { error: 'W trakcie walki użyj panelu walki.' });
      db.exec('SAVEPOINT song');
      try {
        let message;
        if (body.kind === 'encouraging-song') {
          message = describeGrants(playSong(db, c.character, c.stats, c.state, body));
          saveResources(db, id, c.state);
        } else message = decideInspiration(db, id, body);
        db.exec('RELEASE song');
        return reply(200, { spellcasting: sheetView(db, id), message });
      } catch (error) { db.exec('ROLLBACK TO song; RELEASE song'); return reply(409, { error: ruleMessage(error) }); }
    }
    if (method === 'POST' && [...abilityKinds, ...companionKinds].includes(body.kind)) {
      const { version } = resourceState(db, id, { persistDefault: false });
      if (body.version !== version) return reply(409, { error: 'Zasoby zmieniły się. Odśwież kartę.' });
      if (inActiveCombat(db, id)) return reply(409, { error: 'W trakcie walki użyj panelu walki.' });
      db.exec('SAVEPOINT class_ability');
      try {
        const message = companionKinds.includes(body.kind) ? useCompanion(db, id, body, payWildCompanion) : useAbility(db, id, body, { casterData, saveResources, applyTimedEffect });
        db.exec('RELEASE class_ability');
        return reply(200, { spellcasting: sheetView(db, id), message });
      } catch (error) { db.exec('ROLLBACK TO class_ability; RELEASE class_ability'); return reply(409, { error: ruleMessage(error) }); }
    }
    if (method === 'POST' && body.kind === 'fast-craft') {
      const c = casterData(db, id);
      if (body.version !== c.state.version) return reply(409, { error: 'Zasoby zmieniły się. Odśwież kartę.' });
      if (inActiveCombat(db, id)) return reply(409, { error: 'W trakcie walki nie można wytwarzać przedmiotów.' });
      try {
        const crafted = craftItem(db, c.character, c.stats, c.state, body.option);
        saveResources(db, id, c.state);
        return reply(200, { spellcasting: sheetView(db, id), crafted });
      } catch (error) { return reply(409, { error: ruleMessage(error) }); }
    }
    if (method === 'POST' && outsideBattle.includes(body.kind)) {
      if (body.version !== resourceState(db, id).version) return reply(409, { error: 'Zasoby zmieniły się. Odśwież kartę.' });
      if (inActiveCombat(db, id)) return reply(409, { error: 'W trakcie walki użyj panelu walki.' });
      db.exec('SAVEPOINT outside_ability');
      try {
        const message = outsideBattle.use(db, id, body);
        db.exec('RELEASE outside_ability');
        return reply(200, { spellcasting: sheetView(db, id), message });
      } catch (error) { db.exec('ROLLBACK TO outside_ability; RELEASE outside_ability'); return reply(409, { error: ruleMessage(error) }); }
    }
    if (method === 'POST' && body.kind === 'species-outside') {
      db.exec('SAVEPOINT outside_species');
      try { speciesOutside(db, id, body); db.exec('RELEASE outside_species'); return reply(200, { spellcasting: sheetView(db, id) }); }
      catch (error) { db.exec('ROLLBACK TO outside_species; RELEASE outside_species'); return reply(409, { error: ruleMessage(error) }); }
    }
    if (method === 'POST' && ['end-concentration', 'dismiss-effect'].includes(body.kind)) {
      const state = resourceState(db, id);
      if (body.version !== state.version) return reply(409, { error: 'Zasoby zmieniły się. Odśwież kartę.' });
      if (inActiveCombat(db, id)) return reply(409, { error: 'W trakcie walki użyj jej kontrolek efektów.' });
      const source = { characterId: id };
      if (body.kind === 'end-concentration') { endConcentration(db, source); endOnSheets(db, state.concentrationKey); }
      else {
        if (typeof body.castingId !== 'string') return reply(400, { error: 'Wybierz aktywny czar.' });
        const caster = casterData(db, id), stats = caster.stats;
        if (!(stats.values.hp > 0) || isIncapacitated({ hp: stats.values.hp, manualConditions: caster.state.manualConditions, timedEffects: caster.state.activeEffects })) return reply(409, { error: 'Incapacitated uniemożliwia zakończenie tego czaru.' });
        if (dismissTimedEffect(db, { fighters: [] }, source, body.castingId) === false) return reply(409, { error: 'Tego skutku nie można dobrowolnie odwołać.' });
      }
      return reply(200, { spellcasting: sheetView(db, id) });
    }
    if (method === 'POST' && body.kind === 'cast-outside-combat') {
      const state = resourceState(db, id);
      if (body.version !== state.version) return reply(409, { error: 'Zasoby zmieniły się. Odśwież kartę postaci.' });
      if (body.confirmed !== true) return reply(409, { error: 'Potwierdź z MG czas rzucania, komponenty, cel i wyzwalacz reakcji.' });
      if (inActiveCombat(db, id)) return reply(409, { error: 'W trakcie walki użyj formularza walki.' });
      db.exec('SAVEPOINT outside_spell');
      try {
        const caster = casterData(db, id);
        if (caster.blocked || !(caster.stats.values.hp > 0) || isIncapacitated({ hp: caster.stats.values.hp, manualConditions: caster.state.manualConditions, timedEffects: caster.state.activeEffects })) throw new RuleError('Pancerz lub stan postaci blokuje czarowanie.');
        if (body.targetIds?.some(targetId => targetId !== id)) throw new RuleError('Poza walką automatyczne efekty dotyczą własnej postaci; inne cele rozstrzyga MG.');
        const cast = spendSpell(db, id, body.spellId, body.level, body.source, { outsideCombat: true, ritual: body.source === 'ritual', interventionRolls: body.interventionRolls });
        endProtectiveSpell(db, { characterId: id, timedEffects: cast.state.activeEffects ?? [] }, 'sanctuary');
        const source = { id: `character:${id}`, characterId: id, initiative: 0 };
        if (/Koncentracja|Concentration/i.test(cast.spell.duration)) startConcentration(db, source, { ...cast.spell, castingLevel: cast.castingLevel });
        else if (!cast.spell.action || body.source === 'ritual') endConcentration(db, source);
        // In a scene others may react before the spell works.
        if (casting && !casting(cast, source.concentrationKey ?? null)) {
          const stopped = resourceState(db, id);
          const record = { spellId: cast.spell.id, name: cast.spell.name, level: cast.castingLevel, source: body.source, castAt: Date.now(), ritual: body.source === 'ritual', resolution: 'Czar został przerwany.' };
          stopped.castHistory = [...(stopped.castHistory ?? []), record].slice(-50);
          saveResources(db, id, stopped);
          db.exec('RELEASE outside_spell');
          return reply(200, { spellcasting: sheetView(db, id), cast: record });
        }
        const latest = resourceState(db, id);
        const ward = chargesWard(cast, cast.spell, body.source) ? chargeWard({ ...cast, state: latest }, cast.castingLevel) : null;
        const record = { spellId: cast.spell.id, name: cast.spell.name, level: cast.castingLevel, source: body.source, castAt: Date.now(), ritual: body.source === 'ritual', resolution: `${ward ? `${ward} ` : ''}Efekty poza walką rozstrzyga MG na podstawie opisu czaru.` };
        latest.castHistory = [...(latest.castHistory ?? []), record].slice(-50);
        saveResources(db, id, latest);
        const definition = timedSpellDefinitions[cast.spell.id];
        // On oneself Polymorph needs no saving throw: the caster agrees.
        if (definition?.mayAgree) check(formsUpTo(cast.character.level).includes(body.effectChoice), 'Ta bestia ma wyższą Skalę Wyzwania niż twój poziom.');
        if (definition && (!definition.save || definition.mayAgree) && !definition.hostile) {
          if (definition.ward && cast.dc == null) throw new RuleError('Uzupełnij ST Sanctuary.');
          if (definition.mageArmor && (cast.stats.values.dex == null || cast.equipment.some(item => item.equipped && item.armorCategory && item.armorCategory !== 'shield'))) throw new RuleError('Mage Armor wymaga celu bez pancerza i znanego DEX.');
          applyTimedEffect(db, { round: 0, sessionId: null, startedAt: null }, source, source, cast.spell, cast.castingLevel, randomUUID(), { effectChoice: body.effectChoice, dc: cast.dc, attack: cast.attack, ability: cast.ability, withoutConcentration: cast.withoutConcentration });
          record.resolution = `${ward ? `${ward} ` : ''}Aktywny efekt zastosowany do własnej postaci.`;
        }
        if (companionSources[cast.spell.id]) {
          const { entry } = callCompanion(db, id, { ...body.companion, via: cast.spell.id, level: cast.castingLevel, concentrationKey: companionSources[cast.spell.id].concentration ? source.concentrationKey : null });
          record.resolution = `${ward ? `${ward} ` : ''}Przywołano: ${entry.name}.`;
        }
        db.exec('RELEASE outside_spell');
        return reply(200, { spellcasting: sheetView(db, id), cast: record });
      } catch (error) {
        db.exec('ROLLBACK TO outside_spell; RELEASE outside_spell');
        if (error instanceof Question) throw error;
        return reply(409, { error: ruleMessage(error) });
      }
    }
    if (method === 'POST' && ['dark-ones-own-luck', 'magical-cunning', 'contact-patron', 'fiendish-resilience', 'clairvoyant-recover', 'awakened-mind'].includes(body.kind)) {
      const state = resourceState(db, id);
      if (body.version !== state.version) return reply(409, { error: 'Zasoby zmieniły się. Odśwież kartę postaci.' });
      if (inActiveCombat(db, id)) return reply(409, { error: 'W trakcie walki użyj kontrolek walki; obrzędy wykonuj poza walką.' });
      try { const result = useWarlockFeature(db, id, body); return reply(200, { spellcasting: sheetView(db, id), ...result }); }
      catch (error) { return reply(409, { error: ruleMessage(error) }); }
    }
    if (method === 'POST' && body.kind === 'ritual') {
      const c = casterData(db, id), spell = c.spells.find(s => s.id === body.spellId && s.ritualOnly);
      if (c.error || !spell) return reply(409, { error: c.error || 'Ten rytuał jest niedostępny.' });
      if (inActiveCombat(db, id)) return reply(409, { error: 'Rytuały wykonuj poza walką.' });
      if (c.blocked) return reply(409, { error: 'Pancerz blokuje rzucanie czarów.' });
      if (spell.description?.includes('Concentration') || spell.id === 'beast-sense') {
        c.state.concentration = spell.name; saveResources(db, id, c.state);
      }
      return reply(200, { spellcasting: sheetView(db, id), ritual: { spellId: spell.id, ability: 'wis', additionalMinutes: 10, castingTime: spell.castingTime, resolution: 'MG potwierdza czas rzucania, komponenty, cele i skutki.' } });
    }
    if (method !== 'GET') return reply(405, { error: 'Niedozwolona metoda.' });
    return reply(200, { spellcasting: sheetView(db, id), species: speciesResourceState(db, id) });
  }
  const gameId = Number(rest[1]);
  if (user.role !== 'gm' || !db.prepare('SELECT 1 FROM games WHERE id = ? AND gm_id = ?').get(gameId, user.id)) return reply(404, { error: 'Nie znaleziono gry.' });
  if (method !== 'POST') return reply(405, { error: 'Niedozwolona metoda.' });
  // An open page from before rests had a start sends 'short' or 'long' at once.
  if (['long', 'short'].includes(body.rest)) return reply(409, { error: 'Odpoczynek najpierw się rozpoczyna, a potem kończy. Odśwież stronę.' });
  if (!['start', 'interrupt', 'resume', 'abandon', 'finish', 'time'].includes(body.rest)) return reply(400, { error: 'Wybierz rodzaj odpoczynku.' });
  db.exec('SAVEPOINT party_rest');
  let result;
  try {
    result = partyRest(db, gameId, body);
    db.exec('RELEASE party_rest');
  } catch (error) {
    db.exec('ROLLBACK TO party_rest; RELEASE party_rest');
    return reply(error.status ?? 409, { error: ruleMessage(error) });
  }
  return reply(200, result);
}

const saveStatistics = (db, id, stats) => db.prepare('UPDATE character_statistics SET data = ? WHERE character_id = ?').run(JSON.stringify(stats), id);

// Game time outside combat. It also closes what is possible only right after a rest.
export function passTime(db, characterIds, seconds) {
  advanceEffectTime(db, characterIds, seconds);
  advanceSpeciesTime(db, characterIds, seconds);
  for (const id of characterIds) {
    const state = resourceState(db, id);
    let changed = [advanceWildShape(state, seconds), advanceKnockout(state, seconds), closeOffers(state)].some(Boolean) || state.hitDiceOpen || state.fastCraftOpen;
    delete state.hitDiceOpen; delete state.fastCraftOpen;
    if (state.bardicInspiration) {
      state.bardicInspiration.expiresAt -= seconds * 1000;
      if (!activeInspiration(state)) delete state.bardicInspiration;
      changed = true;
    }
    if (state.hpDebts || state.stolenSpells || state.lostSpells || state.activeRepeatSpell?.remainingSeconds != null) {
      const lost = passAbilityTime(state, seconds);
      if (lost) loseOwed(db, id, state, lost);
      changed = true;
    }
    if (changed) saveResources(db, id, state);
  }
}
// Hit Points lost to Time Dilation outside a battle: it is not damage.
function loseOwed(db, id, state, lost) {
  const row = db.prepare('SELECT data FROM character_statistics WHERE character_id = ?').get(id), stats = row && JSON.parse(row.data);
  if (!(stats?.values.hp > 0)) return;
  stats.values.hp = Math.max(0, stats.values.hp - lost);
  if (!stats.values.hp && takeDeathWard(state.activeEffects ?? [])) stats.values.hp = 1;
  if (!stats.values.hp) { state.concentration = null; state.concentrationKey = null; state.concentrationRemainingSeconds = null; }
  saveStatistics(db, id, stats);
}

// The benefits of a rest of the given kind for one character.
export function finishRest(db, id, kind, recovery) {
  const character = characterById(db, id);
  const row = db.prepare('SELECT data FROM character_statistics WHERE character_id = ?').get(id);
  const stats = row ? JSON.parse(row.data) : null, state = resourceState(db, id);
  delete state.knockedOut; closeOffers(state);
  if (kind === 'long') {
    delete state.hitDiceOpen;
    if (stats) finishLongRest(character, stats, state);
    finishLongRestCrafting(db, character, stats, state);
  } else {
    state.hitDiceOpen = true; delete state.fastCraftOpen;
    if (isTireless(character)) {
      state.exhaustion = Math.max(0, (state.exhaustion ?? 0) - 1);
      if (stats?.values?.exhaustion) stats.values.exhaustion--;
    }
  }
  if (stats) saveStatistics(db, id, stats);
  delete state.bardicInspiration;
  restWarlock(state, kind);
  restCleric(character, state, kind);
  restPools(character, state, kind);
  restPsi(character, state);
  restAbilities(state, kind);
  restCompanions(state, kind);
  restDruid(character, state, kind);
  if (recovery) {
    for (const level of recovery.levels) state.spent[level - 1]--;
    state[recovery.flag] = true;
  }
  if (isWizard(character)) state.signatureSpellUses = {};
  state.relentlessRageDC = 10; state.epicFateUsed = false;
  if (character.species === 'Ork (Orc)') state.adrenalineRushUses = proficiencyBonus(character.level);
  if (kind === 'long') state.persistentRageAvailable = true;
  if (kind === 'long') {
    state.exhaustion = Math.max(0, (state.exhaustion ?? 0) - 1);
    state.spent = Array(9).fill(0); state.arcanum = {}; state.concentration = null;
    const maxAdrenalineRush = character.species === 'Ork (Orc)' ? proficiencyBonus(character.level) : 0;
    const dragonborn = character.species === 'Smokowiec (Dragonborn)' && dragonbornAncestryProfile(stats?.traits?.dragonbornAncestry?.[0]);
    state.adrenalineRushUses = maxAdrenalineRush;
    state.breathWeaponUses = dragonborn ? proficiencyBonus(character.level) : 0;
    const goliath = character.species === 'Goliat (Goliath)' && goliathAncestryProfile(stats?.traits?.giantAncestry?.[0]);
    state.giantAncestryUses = goliath ? proficiencyBonus(character.level) : 0;
    state.largeFormAvailable = true;
    state.tieflingLegacyUses = {};
    state.speciesSpellUses = {};
    state.stonecunningUses = 0; state.healingHandsUsed = false; state.revelationUsed = false;
    state.speciesEffects = {};
    state.originSpellUses = {};
    state.divineFormUsed = false; state.intimidatingUsed = false; state.zealousUsed = false;
    state.draconicFlightAvailable = true;
    state.relentlessEnduranceAvailable = true; state.lastLongRest = Date.now();
  }
  state.pactSpent = 0; state.lastRest = Date.now(); saveResources(db, id, state);
}
