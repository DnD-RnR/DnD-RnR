import { poolLeft } from '../shared/class-pools.mjs';
import { classLevel, proficiencyBonus } from '../shared/class-levels.mjs';
import { characterById } from './characters.mjs';
import { familiarForms } from '../shared/companions.mjs';
import { callCompanion } from './companions.mjs';
import { joinBattle } from './battle/companions.mjs';
import { gainTempHp } from '../shared/temp-hp.mjs';
import { check } from '../shared/errors.mjs';
import { randomUUID } from 'node:crypto';
import { healingBlocked } from './spell-conditions.mjs';
import { healTarget, validDice } from './cleric.mjs';
import { automaticSaveFailure, cannotHarm, isIncapacitated } from '../shared/conditions.mjs';
import { druidForms, druidProfile, isDruid, isMoonDruid, isLandDruid, landWard, eligibleDruidForms } from '../shared/druid.mjs';
import { spellcastingProfile } from '../shared/spellcasting.mjs';
import { characterTraits } from '../shared/character-traits.mjs';
import definitions from '../shared/statistics.json' with { type: 'json' };
import { resourceState, saveResources, casterData } from './spell-resources.mjs';
import { own, putOn, takeOff } from './shapes.mjs';
import { confirmed, movedAway, other } from './reactions/facts.mjs';
import { agree } from './reactions/flow.mjs';
import { keepPlaces, placeIn } from './standing.mjs';

export function druidChoiceUpdate(character, stats, stored, resources, explicitSpells, explicitTraits) {
  if (!isDruid(character)) return {};
  const old = stored?.druidProgression, level = classLevel(character, 'Druid');
  const history = structuredClone(old ?? { level, rest: resources.lastLongRest ?? 0, cantripSwaps: 0, formSwaps: 0 });
  if (old && level < old.level) return { error: 'Druid: przywróć zapisany poziom przed zmianą wyborów.' };
  if (old && level > old.level) history.cantripSwaps += level - old.level;
  if (history.rest !== (resources.lastLongRest ?? 0)) { history.formSwaps = 1; history.rest = resources.lastLongRest ?? 0; }
  const previousSpells = old?.spells ?? stored?.spells;
  if (explicitSpells) {
    if (!['magic', 'martial'].includes(stats.spells.choices.order)) return { error: 'Druid: wybierz Primal Order.' };
    if (previousSpells?.choices?.order && previousSpells.choices.order !== stats.spells.choices.order) return { error: 'Primal Order jest stałym wyborem.' };
    if (previousSpells?.choices?.elementalFury && previousSpells.choices.elementalFury !== stats.spells.choices.elementalFury)
      return { error: 'Wyboru Elemental Fury nie można zmienić.' };
    if (isLandDruid(character)) {
      const previousLand = previousSpells?.choices?.land;
      const currentLand = stats.spells.choices.land;
      if (previousLand && previousLand !== currentLand && (old?.landRest ?? old?.rest ?? resources.lastLongRest ?? 0) === (resources.lastLongRest ?? 0))
        return { error: 'Teren Circle Spells można zmienić po długim odpoczynku.' };
      if (previousLand !== currentLand) history.landRest = resources.lastLongRest ?? 0;
    }
    const profile = spellcastingProfile(character, stats.spells, stats.traits);
    for (const id of ['cantrips', 'prepared']) {
      const selected = stats.spells.selections[id] ?? [];
      if (selected.length !== profile.groups.find(g => g.id === id).limit) return { error: `Druid: uzupełnij wybór ${id}.` };
      const previous = previousSpells?.selections?.[id] ?? [];
      const removed = previous.filter(s => !selected.includes(s) && !profile.automatic.some(spell => spell.id === s)).length;
      if (id === 'cantrips' && removed > history.cantripSwaps) return { error: 'Druid: możesz wymienić jedną sztuczkę na zdobyty poziom.' };
      if (id === 'prepared' && removed && (old?.preparedRest ?? old?.rest ?? resources.lastLongRest ?? 0) === (resources.lastLongRest ?? 0)) return { error: 'Druid: przygotowane czary zmieniasz po długim odpoczynku.' };
      if (id === 'prepared' && (removed || !previous.length)) history.preparedRest = resources.lastLongRest ?? 0;
      if (id === 'cantrips') history.cantripSwaps -= removed;
    }
    history.spells = structuredClone(stats.spells);
  }
  if (explicitTraits && level >= 2) {
    const forms = stats.traits.druidForms ?? [];
    const limit = druidProfile(character).knownForms;
    if (forms.length !== limit || new Set(forms).size !== limit || forms.some(id => !eligibleDruidForms(character).some(f => f.id === id))) return { error: `Wild Shape: wybierz różne dozwolone formy bestii. Liczba form: ${limit}.` };
    const previous = old?.forms ?? stored?.traits?.druidForms ?? [];
    const removed = previous.filter(id => !forms.includes(id)).length;
    if (removed > history.formSwaps) return { error: 'Wild Shape: wymień najwyżej jedną formę po długim odpoczynku.' };
    history.formSwaps -= removed;
    history.forms = [...forms];
  }
  history.level = level;
  return { history };
}

// Also one that waits under Polymorph: once ended, it does not come back after the spell.
export const endWildShape = f => takeOff(own(f), 'wildShape');
export function applyWildShape(f, form, character, stats, shape) {
  endWildShape(f);
  const traits = characterTraits(character, stats), pb = proficiencyBonus(character.level);
  const mod = ability => Math.floor(((form[ability] ?? stats.values[ability]) - 10) / 2);
  const formAbilities = Object.fromEntries(definitions.abilities.map(a => [a.id, mod(a.id)]));
  const saves = Object.fromEntries(definitions.abilities.map(a => [a.id, Math.max(mod(a.id) + (traits.effectiveSavingThrows.includes(a.id) || form.saves?.includes(a.id) ? pb : 0), mod(a.id) + (form.saves?.includes(a.id) ? 2 : 0))]));
  if (isMoonDruid(character) && classLevel(character, 'Druid') >= 6) saves.con += mod('wis');
  const formSkills = Object.fromEntries(definitions.skills.map(s => [s.id, mod(s.ability) + Math.max(pb * Math.max(traits.effectiveSkills[s.id], form.skills?.[s.id] ? 1 : 0), 2 * (form.skills?.[s.id] ?? 0)) + (traits.skillBonuses[s.id] ?? 0)]));
  putOn(f, 'wildShape', { saves, formSkills, ac: isMoonDruid(character) ? Math.max(form.ac, 13 + mod('wis')) : form.ac, speed: form.speed, maxAttacks: 1, size: form.size, climbSpeed: form.climb ?? 0, flySpeed: form.fly ?? 0, swimSpeed: form.swim ?? 0,
    wearingArmor: false, wearingAnyArmor: false, equipmentShieldBonus: 0, equipmentAcBonus: 0, stealthDisadvantage: false, untrainedArmor: false, dexModifier: formAbilities.dex, darkvision: form.darkvision ?? 0, formAbilities,
    attacks: [{ ...form.attack, id: `beast:${form.id}`, ability: form.attack.ability ?? (['riding-horse', 'wolf', 'dire-wolf'].includes(form.id) ? 'str' : 'dex'), light: false, melee: true }], notes: form.notes ?? '' }, shape);
}
export function syncWildShapes(db, b) {
  for (const f of b.fighters) if (own(f).wildShape && (Date.now() >= own(f).wildShape.expiresAt || isIncapacitated(f) || f.deathFailures >= 3)) {
    endWildShape(f);
    const state = resourceState(db, f.characterId); state.wildShape = null; saveResources(db, f.characterId, state);
  }
}
export function handleDruid({ db, b, body, canControl, activeMember, persistVitals, gm, log }) {
  if (body.kind === 'nature-sanctuary-members') {
    const zone = b.natureSanctuaries?.find(zone => zone.sourceId === body.actorId);
    check(gm && !b.pending && zone, 'MG potwierdza, którzy sojusznicy są w Nature’s Sanctuary.');
    placeIn(b, zone, 'members', zone.place ?? 0, b.fighters, sanctuaryMembers(b, body.targetIds));
    syncNatureSanctuary(b);
    return true;
  }
  if (!['wild-shape', 'wild-shape-end', 'wild-companion', 'lands-aid', 'moonlight-step', 'moonlight-step-recover', 'nature-sanctuary', 'nature-sanctuary-move', ...druidConversionKinds].includes(body.kind)) return false;
  const f = b.fighters.find(f => f.id === (body.actorId ?? b.fighters[b.turn].id));
  check(f?.characterId && activeMember(db, b.sessionId, f) && canControl(f), 'Nie możesz sterować tą postacią.');
  check(f.id === b.fighters[b.turn].id && !b.pending && !b.fighters.some(a => a.concentrationDC || a.relentlessRagePending), 'Wymagana własna tura bez oczekujących działań.');
  check(f.hp > 0 && !f.incapacitated && !f.unconscious, 'Postać nie może teraz działać.');
  const character = characterById(db, f.characterId);
  const profile = druidProfile(character);
  check(profile.max, 'Ta zdolność wymaga 2. poziomu druida.');
  const state = resourceState(db, f.characterId);
  const uses = wildShapeUses(character, state);
  if (druidConversionKinds.includes(body.kind)) {
    check(body.kind !== 'wild-resurgence-shape' || !f.wildResurgenceUsed, 'Wild Resurgence: odzyskano już przemianę w tej turze.');
    convertDruidResources(db, casterData(db, f.characterId), body);
    const updated = resourceState(db, f.characterId);
    f.wildShapeUses = wildShapeUses(character, updated);
    if (body.kind === 'wild-resurgence-shape') f.wildResurgenceUsed = true;
    log(b, `${f.name}: ${body.kind}.`);
    return true;
  }
  state.wildShapeUses = uses;
  if (body.kind === 'moonlight-step' || body.kind === 'moonlight-step-recover') {
    const caster = casterData(db, f.characterId);
    check(isMoonDruid(character) && classLevel(character, 'Druid') >= 10 && caster.ability != null, 'Moonlight Step wymaga 10. poziomu druida Circle of the Moon.');
    const max = Math.max(1, caster.ability);
    const spent = Math.min(max, state.moonlightStepSpent ?? 0);
    if (body.kind === 'moonlight-step-recover') {
      check(spent > 0 && caster.slots.some(slot => slot.source === 'slot' && slot.level === body.level && slot.level >= 2 && slot.remaining > 0),
        'Moonlight Step: odnowienie wymaga zużytej zdolności i miejsca na czar co najmniej 2. kręgu.');
      state.spent[body.level - 1] = (state.spent[body.level - 1] ?? 0) + 1;
      state.moonlightStepSpent = spent - 1;
    } else {
      check(spent < max && !f.bonus && body.confirmed === true, 'Moonlight Step wymaga wolnej akcji dodatkowej i potwierdzonego miejsca w 30 stopach.');
      // The panel sends an empty choice when nobody else goes.
      if (body.targetId === '') body = { ...body, targetId: null };
      const companion = body.targetId == null ? null : b.fighters.find(target => target.id === body.targetId);
      check(body.targetId == null || classLevel(character, 'Druid') >= 14 && companion && companion.id !== f.id && companion.deathFailures < 3 && body.confirmedCompanion === true,
        'Shared Moonlight wymaga chętnego towarzysza i potwierdzonego miejsca.');
      state.moonlightStepSpent = spent + 1;
      f.moonlightStepAdvantage = true;
      f.bonus = 'Moonlight Step';
      movedAway(b, f);
      if (companion) movedAway(b, companion);
      log(b, `${f.name}: Moonlight Step${companion ? ` + ${companion.name}` : ''}.`);
    }
    saveResources(db, f.characterId, state);
    return true;
  }
  if (['nature-sanctuary', 'nature-sanctuary-move'].includes(body.kind)) {
    const ward = landWard(character, casterData(db, f.characterId).stats.spells.choices);
    const move = body.kind === 'nature-sanctuary-move';
    const previous = b.natureSanctuaries?.find(zone => zone.sourceId === f.id);
    check(ward && classLevel(character, 'Druid') >= 14 && body.confirmed === true && (move ? previous && !f.bonus : uses > 0 && !f.action),
      'Nature’s Sanctuary wymaga wolnej akcji i potwierdzonego miejsca w zasięgu.');
    const members = sanctuaryMembers(b, body.targetIds);
    if (move) {
      // Nobody has stood in the new place yet, so the GM says who stands there now.
      agree(confirmed(f, [other(`W przesuniętym sanktuarium stoją: ${members.map(id => b.fighters.find(target => target.id === id).name).join(', ') || 'nikt'}.`)], 'Nature’s Sanctuary', { byGm: gm }), 'MG: w nowym miejscu sanktuarium stoi ktoś inny. Popraw wybór.');
      previous.place = (previous.place ?? 0) + 1;
      placeIn(b, previous, 'members', previous.place, b.fighters, members);
      f.bonus = 'Move Nature’s Sanctuary';
    } else {
      const zone = { sourceId: f.id, resistance: ward.resistance, expiresRound: b.round + 10 };
      placeIn(b, zone, 'members', 0, b.fighters, members);
      b.natureSanctuaries = [...(b.natureSanctuaries ?? []).filter(zone => zone.sourceId !== f.id), zone];
      f.wildShapeUses = state.wildShapeUses = uses - 1;
      state.wildShapeMax = profile.max;
      saveResources(db, f.characterId, state);
      f.action = 'Nature’s Sanctuary';
    }
    syncNatureSanctuary(b);
    log(b, `${f.name}: ${f[move ? 'bonus' : 'action']}.`);
    return true;
  }
  if (body.kind === 'lands-aid') {
    const caster = casterData(db, f.characterId);
    check(isLandDruid(character) && classLevel(character, 'Druid') >= 3 && uses > 0 && !f.action && body.confirmed === true,
      'Land’s Aid wymaga wolnej akcji Magic, użycia Wild Shape i potwierdzonego obszaru.');
    const targets = Array.isArray(body.targetIds) ? body.targetIds.map(id => b.fighters.find(target => target.id === id)) : null;
    const heal = body.healTargetId == null ? null : b.fighters.find(target => target.id === body.healTargetId);
    const dice = classLevel(character, 'Druid') >= 14 ? 4 : classLevel(character, 'Druid') >= 10 ? 3 : 2;
    check(targets && (targets.length || heal) && new Set(body.targetIds).size === targets.length &&
      targets.every(target => target && target.deathFailures < 3 && !cannotHarm(f, target) &&
        (automaticSaveFailure(target, 'con') || target.saves?.con != null)) && (!targets.length || caster.dc != null) &&
      (body.healTargetId == null || heal && heal.deathFailures < 3 && !healingBlocked(heal) && validDice(body.healRolls, dice, 6)),
      'Land’s Aid wymaga poprawnych celów obrażeń, a przy leczeniu jednego celu i wyników kości.');
    const healAmount = heal ? body.healRolls.reduce((total, roll) => total + roll, 0) : 0;
    if (targets.length) {
      b.pending = { kind: 'spell', actorId: f.id, castingId: randomUUID(), spellName: "Land's Aid", dc: caster.dc, stage: 'save',
        spec: { mode: 'save', save: 'con', half: true, dice, sides: 6, bonus: 0, type: 'Necrotic', landAidHealing: heal && { targetId: heal.id, amount: healAmount } },
        targets: targets.map(target => ({ id: target.id })) };
    } else healTarget(db, heal, healAmount, persistVitals);
    f.wildShapeUses = state.wildShapeUses = uses - 1;
    state.wildShapeMax = profile.max;
    saveResources(db, f.characterId, state);
    f.action = "Land's Aid";
    log(b, `${f.name}: Land's Aid.`);
    return true;
  }
  if (body.kind === 'wild-shape') check(!(b.spellZones ?? []).some(z => z.shapeLockedIds?.includes(f.id)), 'Moonbeam blokuje przemianę do opuszczenia cylindra.');
  if (body.kind === 'wild-companion') {
    check(!f.action && !f.wildShape && !f.rage, 'Wild Companion wymaga akcji Magic i możliwości rzucania czarów.');
    check(!casterData(db, f.characterId).blocked, 'Brak wyszkolenia w pancerzu blokuje rzucanie czarów.');
    check(typeof body.form === 'string' && (body.form === 'sea-horse' || familiarForms.some(form => form.id === body.form)), 'Wybierz formę Find Familiar.');
    if (body.source === 'slot') { check(!(b.slotCasters ?? []).includes(f.id), 'W tej turze wykorzystano już miejsce na czar.'); b.slotCasters = [...(b.slotCasters ?? []), f.id]; }
    payWildCompanion(character, state, body);
    f.wildCompanion = state.wildCompanion; f.action = 'Wild Companion';
  } else {
    check(!f.bonus, 'Akcja dodatkowa została wykorzystana.');
    if (body.kind === 'wild-shape-end') { check(f.wildShape, 'Wild Shape nie jest aktywne.'); endWildShape(f); state.wildShape = null; }
    else {
      check(uses > 0, 'Brak użyć Wild Shape.');
      const stats = JSON.parse(db.prepare('SELECT data FROM character_statistics WHERE character_id = ?').get(f.characterId).data);
      const form = druidForms.find(form => form.id === body.formId);
      check(form && eligibleDruidForms(character).some(f => f.id === form.id) && stats.traits?.druidForms?.includes(form.id), 'Nie znasz tej formy.');
      check(['merge', 'drop'].includes(body.equipment), 'Wybierz merge albo drop dla wyposażenia.');
      state.wildShape = { formId: form.id, equipment: body.equipment, expiresAt: Date.now() + profile.durationHours * 3600000 };
      applyWildShape(f, form, character, stats, state.wildShape);
      gainTempHp(f, profile.temporaryHitPoints, null, { name: 'Wild Shape' }); state.wildShapeUses = uses - 1;
    }
    f.bonus = body.kind === 'wild-shape' ? 'Wild Shape' : 'Koniec Wild Shape';
    persistVitals(db, f);
  }
  state.wildShapeMax = profile.max;
  f.wildShapeUses = state.wildShapeUses ?? uses;
  saveResources(db, f.characterId, state);
  if (body.kind === 'wild-companion') joinBattle(db, b, f, callCompanion(db, f.characterId, { via: 'wild-companion', form: body.form === 'sea-horse' ? 'seahorse' : body.form, name: body.name }).entry, body.initiativeRoll ?? null);
  log(b, `${f.name}: ${body.kind}; Wild Shape ${f.wildShapeUses}/${profile.max}. ${f.notes ?? ''}`);
  return true;
}

export const druidConversionKinds = ['wild-resurgence-shape', 'wild-resurgence-slot', 'nature-magician'];

export function wildShapeUses(character, state) {
  return poolLeft('wild-shape', character, state);
}

export function restoreEvergreen(character, state) {
  if (druidProfile(character).archdruid && wildShapeUses(character, state) === 0) {
    state.wildShapeUses = 1;
    state.wildShapeMax = druidProfile(character).max;
  }
}

export function advanceWildShape(state, seconds) {
  if (!state.wildShape) return false;
  state.wildShape.expiresAt -= seconds * 1000;
  if (state.wildShape.expiresAt <= Date.now()) state.wildShape = null;
  return true;
}

export function restDruid(character, state, rest) {
  const profile = druidProfile(character);
  if (!profile.max) return;
  advanceWildShape(state, rest === 'long' ? 28800 : 3600);
  if (rest === 'long') {
    state.wildCompanion = null;
    state.druidCreatedSlots = {};
    state.wildResurgenceSlotUsed = false;
    state.natureMagicianUsed = false;
    state.naturalRecoveryCastUsed = false;
    state.naturalRecoverySlotsUsed = false;
  }
}

// Wild Companion costs a use of Wild Shape or a spell slot, in a battle or outside it.
export function payWildCompanion(character, state, body) {
  const uses = wildShapeUses(character, state);
  check(isDruid(character) && classLevel(character, 'Druid') >= 2, 'Wild Companion wymaga 2. poziomu druida.');
  if (body.source === 'wild-shape') { check(uses > 0, 'Brak użyć Wild Shape.'); state.wildShapeUses = uses - 1; state.wildShapeMax = druidProfile(character).max; }
  else {
    check(body.source === 'slot' && Number.isInteger(body.level) && body.level >= 1 && body.level <= 9, 'Wybierz dostępne miejsce na czar.');
    const total = (spellcastingProfile(character).slots[body.level - 1] ?? 0) + (state.druidCreatedSlots?.[body.level] ?? 0);
    check(total > (state.spent[body.level - 1] ?? 0), 'Brak miejsca na czar.');
    state.spent[body.level - 1] = (state.spent[body.level - 1] ?? 0) + 1;
  }
  state.wildCompanion = { form: body.form, creatureType: 'fey', materialComponents: false, summonedAt: Date.now() };
}

export function convertDruidResources(db, caster, body) {
  const { character, state } = caster;
  check(isDruid(character) && classLevel(character, 'Druid') >= 5, 'Wild Resurgence wymaga 5. poziomu druida.');
  const uses = wildShapeUses(character, state);
  let remaining;
  if (body.kind === 'wild-resurgence-shape') {
    check(uses === 0 && caster.slots.some(slot => slot.level === body.level && slot.source === 'slot' && slot.remaining > 0),
      'Wild Resurgence wymaga zużycia wszystkich użyć Wild Shape i wolnego miejsca na czar.');
    state.spent[body.level - 1] = (state.spent[body.level - 1] ?? 0) + 1;
    remaining = 1;
  } else {
    const nature = body.kind === 'nature-magician';
    const count = nature ? body.uses : 1;
    const level = nature ? 2 * count : 1;
    const flag = nature ? 'natureMagicianUsed' : 'wildResurgenceSlotUsed';
    check((!nature || classLevel(character, 'Druid') >= 20) && !state[flag] && Number.isInteger(count) && count >= 1 && count <= uses && level <= 9,
      'Zamiana Wild Shape wymaga wystarczającej liczby użyć i dostępnej zdolności.');
    state.druidCreatedSlots ??= {};
    state.druidCreatedSlots[level] = (state.druidCreatedSlots[level] ?? 0) + 1;
    state[flag] = true;
    remaining = uses - count;
  }
  state.wildShapeUses = remaining;
  state.wildShapeMax = druidProfile(character).max;
  saveResources(db, character.id, state);
}

function sanctuaryMembers(b, ids) {
  check(Array.isArray(ids) && new Set(ids).size === ids.length && ids.every(id => b.fighters.some(f => f.id === id)),
    'Wybierz sojuszników wewnątrz sanktuarium.');
  return ids;
}

export function syncNatureSanctuary(b) {
  if (!b.natureSanctuaries?.length && !b.fighters.some(f => f.natureSanctuaryCover)) return;
  b.natureSanctuaries = (b.natureSanctuaries ?? []).filter(zone => {
    const source = b.fighters.find(f => f.id === zone.sourceId);
    return b.active && source && !isIncapacitated(source) && (b.round < zone.expiresRound ||
      b.round === zone.expiresRound && b.turn < b.fighters.indexOf(source));
  });
  // It stays where it was made: only who walks in or out of it changes anything.
  for (const zone of b.natureSanctuaries) keepPlaces(b, zone, 'members', zone.place ?? 0);
  for (const fighter of b.fighters) {
    const areas = b.natureSanctuaries.filter(zone => zone.members.includes(fighter.id));
    fighter.natureSanctuaryCover = areas.length > 0;
    fighter.natureSanctuaryResistances = areas.map(zone => zone.resistance).filter(Boolean);
  }
}
