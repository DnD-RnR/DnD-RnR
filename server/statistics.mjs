import { sourceAfterEdit } from '../shared/temp-hp.mjs';
import { classLevel, proficiencyBonus } from '../shared/class-levels.mjs';
import { withClasses } from './characters.mjs';
import { inActiveCombat } from './active-battle.mjs';
import { characterZoneConditions } from './spell-zones.mjs';
import { timedSpeedMultiplier } from '../shared/timed-effects.mjs';
import { conditionSpeedZero } from '../shared/conditions.mjs';
import { createHash } from 'node:crypto';
import { paladinChoiceUpdate } from './paladin.mjs';
import { druidChoiceUpdate } from './druid.mjs';
import { resourceState } from './spell-resources.mjs';
import { fighterChoiceUpdate } from './fighter-choices.mjs';
import definitions from '../shared/statistics.json' with { type: 'json' };
import { emptySpellSelection, spellcastingProfile, validateSpellSelection } from '../shared/spellcasting.mjs';
import { characterTraits, emptyTraitSelection, validateTraitSelection } from '../shared/character-traits.mjs';
import { armorClassFromEquipment, armorSpeedPenalty, armorTrainingEffects, defensiveEquipment, equipmentAcBonus, hasArmorTraining, hasStealthDisadvantage, speedFromEquipment } from './armor-class.mjs';
import { weaponMasteryChoicesValid } from '../shared/weapon-mastery.mjs';
import { arcaneWarriorChoicesValid as validArcaneWarrior, fightingStyleChoicesValid } from '../shared/fighting-style.mjs';
import { hasInspiration } from './inspiration.mjs';
import { forgetEditedKnockout } from './knockout.mjs';
import { forgetEditedReductions, reductionsOf } from './gm-vitals.mjs';
import { craftingView } from './crafting.mjs';
import { pactMagicUpdate, invocationUpdate } from './warlock.mjs';
import { characterTimedEffects } from './timed-effects.mjs';
import { storeTempHp } from './temp-hp-sheet.mjs';
import { timedAc, timedHpBonus, timedSpeedBonus } from '../shared/timed-effects.mjs';

function effectiveSnapshot(character, stats, equipment, timedEffects, conditionState, viewer) {
  const traits = characterTraits(character, stats);
  const fast = classLevel(character, 'Barbarian') >= 5 && !equipment.some(i => i.equipped && i.armorCategory === 'heavy') ? 10 : 0;
  const speed = (stats.values.speed ?? traits.baseSpeed) == null ? null : (stats.values.speed ?? traits.baseSpeed) + fast, maxHp = stats.values.maxHp ?? traits.firstLevelMaxHp;
  const ac = timedAc({
    ac: stats.values.ac, timedEffects, equipmentAcBonus: equipmentAcBonus(equipment),
    dexModifier: stats.values.dex == null ? null : Math.floor((stats.values.dex - 10) / 2),
    wearingArmor: equipment.some(i => i.equipped && i.armorCategory && i.armorCategory !== 'shield'),
    equipmentShieldBonus: stats.untrainedShield ? 0 : Number.parseInt(equipment.find(i => i.equipped && i.armorCategory === 'shield')?.armorClass ?? '0', 10) || 0,
  });
  return { reductions: reductionsOf(conditionState), hp: stats.values.hp, maxHp: maxHp == null ? null : maxHp + timedHpBonus(timedEffects), speed: conditionSpeedZero({ hp: stats.values.hp, knockedOut: conditionState.knockedOut, timedEffects, zoneConditions: conditionState.zoneConditions, conditionSources: conditionState.conditionSources, manualConditions: conditionState.manualConditions }) ? 0 : speed == null ? null : Math.floor(Math.max(0, speed + timedSpeedBonus({ timedEffects }) - 5 * (conditionState.exhaustion ?? 0)) * timedSpeedMultiplier({ timedEffects })), ac,
    showPassivePerception: viewer.role === 'gm',
    heroicInspirationAvailable: hasInspiration(conditionState, character),
  };
}

const emptyArcaneWarrior = () => ({ cantrips: [], ability: '' });

// Include every source used to derive editable statistics. Compute this inside
// the request transaction, so a Firestore retry checks the latest state again.
function statisticsRevision(db, character) {
  const stored = db.prepare('SELECT data FROM character_statistics WHERE character_id = ?').get(character.id);
  const equipment = defensiveEquipment(db, character.id);
  return createHash('sha256').update(JSON.stringify({ character, stored: stored?.data ?? null, equipment })).digest('hex');
}

export function emptyStatistics() {
  return {
    armorClassBase: 'class',
    traits: emptyTraitSelection(),
    spells: emptySpellSelection(),
    values: Object.fromEntries([...definitions.abilities, ...definitions.numbers].map(field => [field.id, null])),
    savingThrows: [],
    skills: Object.fromEntries(definitions.skills.map(skill => [skill.id, 0])),
    spellAbility: '',
    notes: Object.fromEntries(definitions.notes.map(field => [field.id, ''])),
    choices: { weaponMastery: [], fightingStyle: '', arcaneWarrior: emptyArcaneWarrior(), fastCrafting: '' },
  };
}
function validStatistics(stats) {
  if (!stats || typeof stats !== 'object' || !stats.values || !stats.skills || !stats.notes || !Array.isArray(stats.savingThrows)) return false;
  if (stats.armorClassBase !== undefined && !['standard', 'class'].includes(stats.armorClassBase)) return false;
  const abilities = definitions.abilities.map(ability => ability.id);
  if (stats.spellAbility !== '' && !abilities.includes(stats.spellAbility)) return false;
  if (stats.savingThrows.some(id => !abilities.includes(id)) || new Set(stats.savingThrows).size !== stats.savingThrows.length) return false;
  for (const field of [...definitions.abilities.map(ability => ({ ...ability, min: 1, max: 30 })), ...definitions.numbers]) {
    if (field.id === 'ac') continue;
    const value = stats.values[field.id];
    if (value !== null && (!Number.isInteger(value) || value < field.min || value > field.max)) return false;
  }
  if (definitions.skills.some(skill => ![0, 1, 2].includes(stats.skills[skill.id]))) return false;
  if (definitions.notes.some(field => typeof stats.notes[field.id] !== 'string' || stats.notes[field.id].length > 1500)) return false;
  return true;
}
export function handleStatistics(db, user, path, method, body, send) {
  const match = path.match(/^\/api\/characters\/([1-9]\d*)\/(statistics|choices)$/);
  if (!match) return false;
  const characterId = Number(match[1]);
  const character = Number.isSafeInteger(characterId) && withClasses(db, db.prepare('SELECT id, class, level, subclass, species, background FROM characters WHERE id = ? AND user_id = ?').get(characterId, user.id));
  if (!character) {
    send(404, { error: 'Nie znaleziono postaci.' }); return true;
  }
  const activeEffects = match[2] === 'statistics' ? characterTimedEffects(db, characterId) : [];
  if (match[2] === 'choices') {
    if (method === 'GET') {
      const stored = db.prepare('SELECT data FROM character_statistics WHERE character_id = ?').get(characterId);
      const currentStats = stored ? JSON.parse(stored.data) : emptyStatistics();
      const choices = currentStats.choices ?? {};
      send(200, { choices: {
        weaponMastery: choices.weaponMastery ?? [],
        fightingStyle: choices.fightingStyle ?? '',
        ...(choices.additionalFightingStyle ? { additionalFightingStyle: choices.additionalFightingStyle } : {}),
        arcaneWarrior: choices.arcaneWarrior ?? emptyArcaneWarrior(),
        fastCrafting: choices.fastCrafting ?? '',
      }, abilityScores: Object.fromEntries(['int', 'wis', 'cha'].map(id => [id, currentStats.values?.[id] ?? null])), crafting: craftingView(db, character, currentStats, resourceState(db, characterId, { persistDefault: false })) });
    } else if (method === 'POST') {
      const arcaneWarrior = body?.arcaneWarrior;
      const stored = db.prepare('SELECT data FROM character_statistics WHERE character_id = ?').get(characterId);
      const currentStats = stored ? JSON.parse(stored.data) : emptyStatistics();
      // Kept as saved by earlier versions; crafting itself now follows a Long Rest.
      const fastCrafting = currentStats.choices?.fastCrafting ?? '';
      if (body?.fastCrafting && body.fastCrafting !== fastCrafting) { send(409, { error: 'Przedmiot wytworzysz teraz po długim odpoczynku. Odśwież stronę.' }); return true; }
      if (!body || !weaponMasteryChoicesValid(character, body.weaponMastery) || !fightingStyleChoicesValid(character, body.fightingStyle ?? '')
        || ([body.fightingStyle, body.additionalFightingStyle ?? currentStats.choices?.additionalFightingStyle].includes('arcane-warrior') && !validArcaneWarrior(arcaneWarrior ?? currentStats.choices?.arcaneWarrior))) {
        send(400, { error: 'Wybierz poprawne, niepowtarzające się bronie do Weapon Mastery.' }); return true;
      }
      const additionalFightingStyle = body.additionalFightingStyle ?? currentStats.choices?.additionalFightingStyle ?? '';
      const fighterUpdate = fighterChoiceUpdate(db, character, currentStats, { ...body, additionalFightingStyle });
      if (fighterUpdate.error) { send(400, { error: fighterUpdate.error }); return true; }
      const stats = currentStats;
      if (fighterUpdate.history) stats.fighterChoices = fighterUpdate.history;
      stats.choices = {
        weaponMastery: body.weaponMastery,
        fightingStyle: body.fightingStyle ?? '',
        ...(additionalFightingStyle ? { additionalFightingStyle } : {}),
        arcaneWarrior: [body.fightingStyle, additionalFightingStyle].includes('arcane-warrior') ? arcaneWarrior ?? currentStats.choices?.arcaneWarrior : emptyArcaneWarrior(),
        fastCrafting,
      };
      db.prepare('INSERT INTO character_statistics (character_id, data) VALUES (?, ?) ON CONFLICT(character_id) DO UPDATE SET data = excluded.data').run(characterId, JSON.stringify(stats));
      send(200, { choices: stats.choices });
    } else send(405, { error: 'Niedozwolona metoda.' });
  } else if (method === 'GET') {
    const stored = db.prepare('SELECT data FROM character_statistics WHERE character_id = ?').get(characterId);
    const statistics = stored ? JSON.parse(stored.data) : emptyStatistics();
    delete statistics.values.spellBonus;
    delete statistics.values.spellDcBonus;
    statistics.spells ??= emptySpellSelection();
    statistics.traits ??= emptyTraitSelection();
    statistics.choices ??= { weaponMastery: [], fightingStyle: '', arcaneWarrior: emptyArcaneWarrior() };
    statistics.choices.fightingStyle ??= '';
    statistics.choices.arcaneWarrior ??= emptyArcaneWarrior();
    statistics.choices.fastCrafting ??= '';
    statistics.spellAbility = spellcastingProfile(character, statistics.spells, statistics.traits).ability || statistics.spellAbility;
    statistics.proficiency = proficiencyBonus(character.level);
    const equipment = defensiveEquipment(db, characterId);
    const trainingEffects = armorTrainingEffects(characterTraits(character, statistics), equipment);
    statistics.values.ac = armorClassFromEquipment(statistics, equipment.map(item => ({ ...item, trained: hasArmorTraining(characterTraits(character, statistics), item.armorCategory) })), character);
    statistics.values.speed = speedFromEquipment(statistics, equipment, statistics.values.speed);
    if (hasStealthDisadvantage(equipment)) statistics.stealthDisadvantage = true;
    Object.entries(trainingEffects).forEach(([key, value]) => { if (value) statistics[key] = true; });
    send(200, { statistics, effective: effectiveSnapshot(character, statistics, equipment, activeEffects, { ...resourceState(db, characterId, { persistDefault: false }), zoneConditions: characterZoneConditions(db, characterId) }, user), revision: statisticsRevision(db, character) });
  } else if (method === 'POST') {
    if (!validStatistics(body)) { send(400, { error: 'Sprawdź statystyki: cechy 1–30, zakresy liczb i długość notatek (do 1500 znaków).' }); return true; }
    if (typeof body.expectedRevision !== 'string' || !/^[a-f0-9]{64}$/.test(body.expectedRevision)) {
      send(428, { error: 'Ten formularz nie ma aktualnej wersji danych. Odśwież stronę i ponownie rozpocznij edycję.' }); return true;
    }
    if (body.expectedRevision !== statisticsRevision(db, character)) {
      send(409, { error: 'Karta zmieniła się od rozpoczęcia edycji. Nie zapisano Twoich zmian, aby nie nadpisać nowszych danych.' }); return true;
    }
    const stored = db.prepare('SELECT data FROM character_statistics WHERE character_id = ?').get(characterId);
    if (stored && inActiveCombat(db, characterId)) {
      const current = JSON.parse(stored.data).values;
      if (['hp', 'tempHp', 'deathSuccesses', 'deathFailures'].some(key => body.values[key] !== current[key])) {
        send(409, { error: 'PW i rzuty przeciw śmierci zmieniły się w trwającej walce. Odśwież kartę; te wartości zmieniaj na ekranie walki.' }); return true;
      }
    }
    const spells = Object.hasOwn(body, 'spells') ? body.spells : (stored ? JSON.parse(stored.data).spells : null) ?? emptySpellSelection();
    const spellError = validateSpellSelection(character, spells);
    if (spellError) { send(400, { error: spellError }); return true; }
    const levelFeats = stored ? JSON.parse(stored.data).levelFeats ?? [] : [];
    body.levelFeats = levelFeats;
    const submittedTraits = Object.hasOwn(body, 'traits') ? body.traits : (stored ? JSON.parse(stored.data).traits : null) ?? emptyTraitSelection();
    const submittedTraitEntries = submittedTraits && typeof submittedTraits === 'object' && !Array.isArray(submittedTraits) ? Object.entries(submittedTraits) : [];
    if (submittedTraitEntries.some(([, ids]) => !Array.isArray(ids) || ids.some(id => typeof id !== 'string'))) { send(400, { error: 'Niepoprawny wybór cech postaci.' }); return true; }
    const supportedTraitGroups = new Set(characterTraits(character, { ...body, spells, traits: submittedTraits }).groups.map(group => group.id));
    if (submittedTraitEntries.some(([id]) => !supportedTraitGroups.has(id))) { send(400, { error: 'Wybór biegłości nie pasuje do obecnej klasy, gatunku lub pochodzenia.' }); return true; }
    const traits = Object.fromEntries(submittedTraitEntries.filter(([id]) => supportedTraitGroups.has(id)));
    const traitError = validateTraitSelection(character, { ...body, spells, traits, requireCompleteTraits: true });
    if (traitError) { send(400, { error: traitError }); return true; }
    const knownManeuvers = stored ? JSON.parse(stored.data).traits?.maneuvers ?? [] : [];
    if (knownManeuvers.some(id => !(traits.maneuvers ?? []).includes(id)) && inActiveCombat(db, characterId)) { send(409, { error: 'W trakcie walki nie można wymienić znanych manewrów.' }); return true; }
    const druid = druidChoiceUpdate(character, { spells, traits }, stored ? JSON.parse(stored.data) : null, classLevel(character, 'Druid') ? resourceState(db, characterId) : {}, Object.hasOwn(body, 'spells'), Object.hasOwn(body, 'traits'));
    if (druid.error) { send(400, { error: druid.error }); return true; }
    const paladin = paladinChoiceUpdate(character, spells, stored ? JSON.parse(stored.data) : null, classLevel(character, 'Paladin') ? resourceState(db, characterId) : {});
    if (paladin.error) { send(400, { error: paladin.error }); return true; }
    const pactMagic = pactMagicUpdate(character, spells, stored ? JSON.parse(stored.data) : null, traits, Object.hasOwn(body, 'spells'));
    if (pactMagic.error) { send(400, { error: pactMagic.error }); return true; }
    const invocation = invocationUpdate(character, { spells, traits }, stored ? JSON.parse(stored.data) : null, Object.hasOwn(body, 'traits'));
    if (invocation.error) { send(400, { error: invocation.error }); return true; }
    const previousChoices = stored ? JSON.parse(stored.data).choices : null;
    const choices = Object.hasOwn(body, 'choices') ? body.choices && {
      ...body.choices, additionalFightingStyle: body.choices.additionalFightingStyle ?? previousChoices?.additionalFightingStyle,
    } : previousChoices ?? { weaponMastery: [], fightingStyle: '', arcaneWarrior: emptyArcaneWarrior() };
    if (!choices || !weaponMasteryChoicesValid(character, choices.weaponMastery ?? []) || !fightingStyleChoicesValid(character, choices.fightingStyle ?? '')
      || ([choices.fightingStyle, choices.additionalFightingStyle].includes('arcane-warrior') && !validArcaneWarrior(choices.arcaneWarrior))) { send(400, { error: 'Wybierz poprawne wybory Weapon Mastery i Fighting Style.' }); return true; }
    if (classLevel(character, 'Paladin') && spells.choices.style === 'magic' && choices.fightingStyle) { send(400, { error: 'Blessed Warrior zastępuje Fighting Style.' }); return true; }
    const fighterUpdate = fighterChoiceUpdate(db, character, stored ? JSON.parse(stored.data) : null, choices);
    if (fighterUpdate.error) { send(400, { error: fighterUpdate.error }); return true; }
    // Store only supported fields, never arbitrary properties from the request.
    const stats = emptyStatistics();
    if (levelFeats.length) stats.levelFeats = levelFeats;
    if (fighterUpdate.history) stats.fighterChoices = fighterUpdate.history;
    stats.armorClassBase = body.armorClassBase ?? 'class';
    for (const key of Object.keys(stats.values)) stats.values[key] = key === 'ac' ? null : body.values[key];
    const before = stored && JSON.parse(stored.data), source = sourceAfterEdit(before, stats.values.tempHp);
    if (source) storeTempHp(db, characterId, stats, { tempHp: stats.values.tempHp, tempHpSource: source });
    for (const key of Object.keys(stats.skills)) stats.skills[key] = body.skills[key];
    for (const key of Object.keys(stats.notes)) stats.notes[key] = body.notes[key];
    stats.savingThrows = body.savingThrows;
    stats.spells = spells;
    if (druid.history) stats.druidProgression = druid.history;
    if (paladin.history) stats.paladinProgression = paladin.history;
    if (pactMagic.history) stats.pactMagicProgression = pactMagic.history;
    if (invocation.history) stats.invocationProgression = invocation.history;
    stats.traits = traits;
    stats.choices = {
      weaponMastery: choices.weaponMastery,
      fightingStyle: choices.fightingStyle ?? '',
      ...(choices.additionalFightingStyle ? { additionalFightingStyle: choices.additionalFightingStyle } : {}),
      arcaneWarrior: [choices.fightingStyle, choices.additionalFightingStyle].includes('arcane-warrior') ? choices.arcaneWarrior : emptyArcaneWarrior(),
      fastCrafting: choices.fastCrafting ?? '',
    };
    stats.spellAbility = spellcastingProfile(character, spells, traits).ability || body.spellAbility;
    stats.proficiency = proficiencyBonus(character.level);
    const equipment = defensiveEquipment(db, characterId);
    if (stats.values.speed !== null) stats.values.speed += armorSpeedPenalty(stats, equipment);
    db.prepare('INSERT INTO character_statistics (character_id, data) VALUES (?, ?) ON CONFLICT(character_id) DO UPDATE SET data = excluded.data').run(characterId, JSON.stringify(stats));
    if (stored) {
      const before = JSON.parse(stored.data).values;
      forgetEditedReductions(db, characterId, before, stats.values);
      forgetEditedKnockout(db, characterId, before, stats.values);
    }
    const outputTraits = characterTraits(character, stats);
    const outputEffects = armorTrainingEffects(outputTraits, equipment);
    stats.values.ac = armorClassFromEquipment(stats, equipment.map(item => ({ ...item, trained: hasArmorTraining(outputTraits, item.armorCategory) })), character);
    stats.values.speed = speedFromEquipment(stats, equipment, stats.values.speed);
    if (hasStealthDisadvantage(equipment)) stats.stealthDisadvantage = true;
    Object.entries(outputEffects).forEach(([key, value]) => { if (value) stats[key] = true; });
    send(200, { statistics: stats, effective: effectiveSnapshot(character, stats, equipment, activeEffects, { ...resourceState(db, characterId, { persistDefault: false }), zoneConditions: characterZoneConditions(db, characterId) }, user), revision: statisticsRevision(db, character) });
  } else send(405, { error: 'Niedozwolona metoda.' });
  return true;
}
