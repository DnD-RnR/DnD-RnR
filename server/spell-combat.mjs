import { classLevel, subclassLevel, fighterClassLevel } from '../shared/class-levels.mjs';
import { dodgeAttackDisadvantage, dodgeSaveAdvantage } from './dodge.mjs';
import { gainTempHp } from '../shared/temp-hp.mjs';
import { check } from '../shared/errors.mjs';
import { consumeMasteryAttack, fighterIndomitable, masteryAttackFlags, studiedAdvantage, studiedResult } from './fighter.mjs';
import { persistConditionState } from './conditions.mjs';
import { applyTurnUndead, clericResources, healTarget } from './cleric.mjs';
import { isBard } from './bard.mjs';
import { applyBarbarianSaveEffect, barbarianSaveTotal } from './barbarian-features.mjs';
import { brutalSaveDisadvantage, consumeBrutalSave, indomitableTotal, lionDisadvantage, conditionImmune } from '../shared/barbarian.mjs';
import { speciesD20, speciesSaveAdvantage } from '../shared/species.mjs';
import { speciesHit, endSpeciesHide, applySpeciesFear } from './species.mjs';
import { agree, aside, context as flowContext, emit } from './reactions/flow.mjs';
import { spellReaches } from './reactions/reach.mjs';
import { handleMonsterCasting } from './reactions/monster-casting.mjs';
import { castingGoesOn, refundCasting, spellWasCast, visibleComponents } from './reactions/casting.mjs';
import { afterDice, beforeD20, finishSpellSaves, throwDice, reviewSaves } from './reactions/d20.mjs';
import { armorAgainst } from './reactions/attacks.mjs';
import { confirmed, other, pushed } from './reactions/facts.mjs';
import { courierFor, deliver } from './reactions/companions.mjs';
import { callCompanion } from './companions.mjs';
import { joinBattle } from './battle/companions.mjs';
import { isParty } from '../shared/sides.mjs';
import { lossOf, noGuard, prepareDamage } from './reactions/damage.mjs';
import { endProtectiveSpell, queueRetaliations } from './protective-spells.mjs';
import { instantDeath } from './death-ward.mjs';
import { beginDispel, resolveDispel } from './dispel-magic.mjs';
import { hasTimedModifier, timedSaveModifier, timedSize } from '../shared/timed-effects.mjs';
import { exhaustionPenalty, cannotHarm, canSeeConditionTarget } from '../shared/conditions.mjs';
import { luckBonus, reflectThoughtShield } from './warlock-features.mjs';
import { warlockProfile, bondAdvantage, hexDisadvantage, hexActive } from '../shared/warlock.mjs';
import { spendSpell, resourceState, saveResources } from './spell-resources.mjs';
import { barbarianSaveAdvantage, barbarianAttackAdvantage, wolfAttackAdvantage } from '../shared/barbarian.mjs';
import { recordAttackRoll } from './barbarian.mjs';
import { vowAttackAdvantage } from './paladin.mjs';
import { consumeSavePenalty, enfeeblementReduction, addSpellCondition, consumeSpellAttack, hasSpellCondition, healingBlocked, spellDisadvantage } from './spell-conditions.mjs';
import { timedRollModifier, timedSpellDefinitions } from '../shared/timed-effects.mjs';
import { applyTimedEffect, dismissTimedEffect } from './timed-effects.mjs';
import { endConcentration, startConcentration } from './concentration.mjs';
import { randomUUID } from 'node:crypto';
import { strongestEffects } from '../shared/timed-effects.mjs';
import { automaticSaveFailure, conditionAttackModifiers, conditionSaveDisadvantage, conditionSaveAdvantage, hasCondition, isIncapacitated } from '../shared/conditions.mjs';
import { endCondition, endTimedCondition } from './conditions.mjs';
import { spellDamageDice, spellDamageParts } from '../shared/spell-damage.mjs';
import { defenseFromMultiplier } from './damage-defenses.mjs';
import { beginDelayedSpellDamage, scheduleSpellDamage } from './delayed-spells.mjs';
import { beginZoneDamage, createSpellZone, syncSpellZones } from './spell-zones.mjs';
import { endWildShape } from './druid.mjs';
import { checkForm, endForm } from './transformations.mjs';
import { companionSources } from '../shared/companions.mjs';
import { canKnockOut, meleeAttackSpells } from '../shared/knockout.mjs';
import { createRepeatSpell } from './repeat-spells.mjs';

// What the caster may do with the place of a creature it has hit.
const shifts = p => Boolean(p.spec.repelling || p.spec.rider === 'pull') && !p.missed && !p.targets[0].saved;
const die = (n, sides = 20) => Number.isInteger(n) && n >= 1 && n <= sides;
const d20 = (body, forcedDisadvantage = false) => {
  body = { ...body, roll: speciesD20(body.speciesSubject ?? {}, body.roll, body.halflingRoll), roll2: speciesD20(body.speciesSubject ?? {}, body.roll2, body.halflingRoll2) };
  const advantage = Boolean(body.advantage), disadvantage = Boolean(body.disadvantage || forcedDisadvantage);
  check(die(body.roll) && (advantage === disadvantage || die(body.roll2)), 'Podaj wynik k20 i drugą kość przy ułatwieniu/utrudnieniu.');
  return advantage === disadvantage ? body.roll : advantage ? Math.max(body.roll, body.roll2) : Math.min(body.roll, body.roll2);
};
function advanceProjectile(b, p) {
  let next;
  while ((next = p.remainingTargets?.shift())) {
    if (!b.fighters.some(f => f.id === next && f.deathFailures < 3 && (f.characterId || f.hp > 0))) continue;
    p.targets = [{ id: next }]; p.stage = 'attack'; p.critical = false; p.hexDice = 0; p.attackTotal = null;
    return;
  }
  b.pending = null;
}
// A spell cast through War God's Blessing ends when it is cast again.
function endUntied(db, b, caster, spellId) {
  const old = b.fighters.flatMap(f => f.timedEffects ?? []).find(e => e.spellId === spellId && e.modifiers.tied && e.sourceCharacterId === caster.characterId);
  if (old) dismissTimedEffect(db, b, caster, old.castingId);
}
export function handleCombatSpell({ db, user, gm, b, body, canControl, activeMember, damage, persistVitals, log, spare, resumingCast = null }) {
  const context = { db, user, gm, b, body, canControl, activeMember, damage, persistVitals, log };
  if (handleMonsterCasting(context)) return true;
  if (resolveDispel({ db, b, body, canControl, activeMember, log })) return true;
  if (!['cast', 'spell-attack', 'spell-save', 'spell-effect', 'spell-defense', 'heat-save', 'concentration', 'condition-save', 'end-concentration', 'dismiss-effect', 'delayed-spell'].includes(body.kind)) return false;
  const controlled = f => f && activeMember(db, b.sessionId, f) && canControl(f);
  const saveNow = (f, ability, roll, dc, info) => {
    const capture = {}, total = barbarianSaveTotal(db, b, f, ability, roll, 0, null, capture, { dc, log });
    return reviewSaves([{ f, ability, dc, conditions: [], total, success: total >= dc, natural: capture.roll, modifier: capture.modifier }], info)[0];
  };
  const caster = b.fighters.find(f => f.id === (body.actorId ?? b.fighters[b.turn]?.id));
  if (body.kind === 'delayed-spell') {
    check(caster?.id === b.fighters[b.turn].id && (gm || controlled(caster)), 'To nie jest twoja tura.');
    check(!b.fighters.some(f => f.concentrationDC), 'Najpierw rozstrzygnij rzuty koncentracji.');
    check(typeof body.effectId === 'string' && beginDelayedSpellDamage(b, caster, body.effectId), 'Brak obrażeń do rozliczenia na koniec tej tury.');
    return true;
  }
  if (body.kind === 'end-concentration') {
    check(controlled(caster) && caster.concentration, 'Nie możesz zakończyć tej koncentracji.');
    endConcentration(db, caster); log(b, `${caster.name}: koniec koncentracji (bez akcji).`); return true;
  }
  if (body.kind === 'dismiss-effect') {
    check(controlled(caster) && !isIncapacitated(caster) && typeof body.castingId === 'string', 'Nie możesz zakończyć tego czaru.');
    check(dismissTimedEffect(db, b, caster, body.castingId) !== false, 'Skutek czaru natychmiastowego kończy się zgodnie z jego opisem; nie można go odwołać.'); log(b, `${caster.name}: zakończenie czaru (bez akcji).`); return true;
  }
  if (body.kind === 'condition-save') {
    check(!b.pending && controlled(caster) && caster.id === b.fighters[b.turn].id, 'Powtórz rzut na koniec własnej tury, po rozstrzygnięciu działań.');
    const timed = strongestEffects(caster.timedEffects).find(e => e.modifiers.repeatSave && e.lastSaveRound !== b.round && (body.effectId ? e.id === body.effectId : e.sourceFighterId === body.sourceId && e.modifiers.condition === body.condition));
    const effect = timed ?? caster.spellConditions?.find(e => e.sourceId === body.sourceId && e.kind === body.condition && e.concentrationKey && e.lastSaveRound !== b.round);
    const save = timed ? timed.modifiers.repeatSave : effect?.save;
    check(effect && caster.saves[save] != null, 'Brak powtórnego rzutu obronnego.');
    let advantage = Boolean(body.advantage || speciesSaveAdvantage(caster, save, timed?.modifiers.condition ?? effect.kind) ||
      barbarianSaveAdvantage(caster, save) || conditionSaveAdvantage(caster, save) || dodgeSaveAdvantage(caster, save));
    let disadvantage = Boolean(body.disadvantage || brutalSaveDisadvantage(caster) || conditionSaveDisadvantage(caster, save) || hexDisadvantage(b, caster, save));
    const result = { f: caster, ability: save, dc: effect.dc, conditions: [timed?.modifiers.condition ?? effect.kind].filter(Boolean), total: -Infinity, success: false };
    if (!automaticSaveFailure(caster, save)) {
      const prepared = beforeD20({ kind: 'save', f: caster, ability: save, title: `${caster.name}: powtórny rzut ${save.toUpperCase()} — przed rzutem` }, advantage, disadvantage);
      ({ advantage, disadvantage } = prepared);
      body = throwDice(caster, body, prepared);
      afterDice(caster, body, prepared);
      const roll = d20({ ...body, speciesSubject: caster, disadvantage, advantage });
      const modifier = prepared.bonus - exhaustionPenalty(caster) + caster.saves[save] + timedSaveModifier(caster, save) +
        timedRollModifier(caster, body) - consumeSavePenalty(caster, body.mindSliverRoll);
      result.total = fighterIndomitable(db, caster, body, indomitableTotal(caster, save, roll + modifier), effect.dc,
        modifier, advantage, disadvantage, message => log(b, message));
      Object.assign(result, { natural: roll, modifier, success: result.total >= effect.dc });
    }
    const { success } = reviewSaves([result], { title: `${caster.name}: powtórny rzut przeciw ${timed?.name ?? effect.kind}`, ending: true, casterId: timed?.sourceFighterId ?? effect.sourceId, openDc: Boolean(effect.sourceCharacterId) })[0];
    consumeBrutalSave(caster);
    caster.spellTurnEnded = b.round;
    effect.lastSaveRound = b.round;
    if (timed) {
      if (success) endTimedCondition(db, caster, timed.id);
      else if (caster.characterId) { const state = resourceState(db, caster.characterId); const persisted = state.activeEffects?.find(e => e.id === timed.id); if (persisted) persisted.lastSaveRound = b.round; saveResources(db, caster.characterId, state); }
    } else if (success) caster.spellConditions = caster.spellConditions.filter(e => e !== effect);
    log(b, `${caster.name}: powtórny rzut przeciw ${timed?.name ?? effect.kind} — ${success ? 'koniec efektu' : 'efekt trwa'}.`);
    return true;
  }
  if (body.kind === 'cast') {
    let c;
    if (!resumingCast) {
    check(body.spellId !== 'counterspell', 'Counterspell jest proponowany, gdy ktoś w pobliżu rzuca czar.');
    check(caster && !caster.rage && !isIncapacitated(caster), 'Wild Shape, Szał lub stan postaci uniemożliwia rzucanie czarów.');
    check(controlled(caster) && caster.characterId && caster.hp > 0 && caster.deathFailures < 3, 'Nie możesz rzucić czaru tą postacią.');
    check(!b.pending, 'Najpierw rozstrzygnij rozpoczęte działanie.');
    // The application offers a reaction at its own moment, see server/reactions.
    check(body.slot !== 'reaction' || body.byReaction === true, 'Aplikacja proponuje reakcję wtedy, gdy zajdzie jej wyzwalacz. Zdarzenie, którego nie zna, zgłasza MG.');
    check(caster.id === b.fighters[b.turn].id || body.byReaction === true, 'Poza własną turą dostępne są tylko reakcje.');
    const replaceAttack = body.replaceAttack === true;
    check(replaceAttack ? body.slot === 'action' && caster.attackSpellLevel != null && !caster.wildShape && !caster.pactAttackOnly
      && (!caster.action || caster.action === 'Atak') : !caster[body.slot] && ['action', 'bonus', 'reaction'].includes(body.slot),
    'Działanie zostało już wykorzystane lub nie pozwala zastąpić ataku czarem.');
    check(!b.fighters.some(f => f.concentrationDC), 'Najpierw rozstrzygnij rzuty koncentracji.');
    c = spendSpell(db, caster.characterId, body.spellId, body.level, body.source, { interventionRolls: body.interventionRolls });
    body = { ...body, level: c.castingLevel };
    if (/\bV\b/.test(c.spell.components ?? '')) endSpeciesHide(db, caster);
    check(c.spell.action === body.slot || body.byReaction === true && c.spell.action === 'action', 'Czas rzucania czaru nie pasuje do tego kroku tury.');
    caster.epicBlinkReady = body.slot === 'action';
    check(!c.blocked, 'Brak wyszkolenia w założonym pancerzu blokuje rzucanie czarów.');
    const spentSlot = c.spell.level > 0 && ['slot', 'pact'].includes(body.source);
    check(!spentSlot || !(b.slotCasters ?? []).includes(caster.id), 'W tej turze wykorzystano już miejsce na czar.');
    if (spentSlot) b.slotCasters = [...(b.slotCasters ?? []), caster.id];
    if (replaceAttack) {
      const cost = c.spell.level === 0 ? 1 : 2;
      const remaining = caster.action === 'Atak' ? caster.attacksLeft : hasTimedModifier(caster, 'slow') ? 1 : caster.maxAttacks;
      const used = caster.attackSpellsUsed ?? [];
      check(c.spell.level <= caster.attackSpellLevel && body.level <= caster.attackSpellLevel && !used.includes(cost) && remaining >= cost
        && (!caster.attackSpellWizard || c.spell.classes.includes('wizard')), 'Ten czar nie może zastąpić pozostałych ataków.');
      caster.attackSpellsUsed = [...used, cost];
      caster.attacksLeft = remaining - cost;
      caster.action = 'Atak';
    } else caster[body.slot] = `Czar: ${c.spell.name}`;
    endProtectiveSpell(db, caster, 'sanctuary');
    if (c.spell.duration?.includes('Koncentracja')) {
      startConcentration(db, caster, { ...c.spell, castingLevel: body.level }, b);
    }
    const spellSource = { pact: 'Magia Paktu', signature: 'Signature Spells', 'natural-recovery': 'Natural Recovery', 'divine-intervention': 'Divine Intervention', 'paladin-smite': 'Paladin Smite', arcanum: 'Mystic Arcanum', legacy: c.species.tieflingLegacy ? 'Fiendish Legacy — bez miejsca' : 'Czary gatunku — bez miejsca', origin: 'atut Origin', 'steps-of-the-fey': 'Steps of the Fey', 'war-god': 'War God’s Blessing, Channel Divinity' };
    log(b, `${caster.name}: ${c.spell.name}${c.spell.level ? ` (${body.level}. krąg, ${spellSource[body.source] ?? 'zużyto miejsce'})` : ' (sztuczka)'}.`);
    if (hasTimedModifier(caster, 'slow') && !(warlockProfile(c.character, c.stats.values.cha, c.state).greatOldOne && ['Enchantment', 'Illusion'].includes(c.spell.school)) && /(^|,|\s)S(,|\s|$)/.test(c.spell.components)) {
      check(die(body.slowRoll, 4), 'Slow: podaj k4 sprawdzające 25% szansy niepowodzenia komponentu S.');
      if (body.slowRoll === 1) { if (c.spell.duration?.includes('Koncentracja')) endConcentration(db, caster); if (!replaceAttack) caster[body.slot] = `Slow: ${c.spell.name} nie powiódł się`; log(b, `${caster.name}: Slow — czar nie powiódł się, miejsce i działanie zużyte.`); return true; }
    }
    if (body.sanctuaryLost) { if (c.spell.duration?.includes('Koncentracja')) endConcentration(db, caster); log(b, `${caster.name}: Sanctuary — traci czar; slot i działanie zużyte.`); return true; }
    const courier = courierFor(b, caster, c.spell, body);
    if (flowContext()) {
      // Nobody is asked about a spell that would be refused, so the whole effect
      // is tried first and then undone.
      db.exec('SAVEPOINT casting_validation');
      try { aside(() => handleCombatSpell({ ...context, b: structuredClone(b), body, resumingCast: { cast: c } })); }
      finally { db.exec('ROLLBACK TO casting_validation; RELEASE casting_validation'); }
      const key = c.spell.duration?.includes('Koncentracja') ? caster.concentrationKey : null;
      if (!castingGoesOn(caster, c.spell, body.level, visibleComponents(c))) { refundCasting(caster, body.source, body.level, key); return true; }
      if (courier) deliver(courier, c.spell);
      spellWasCast(caster, c.spell, body.level, body.source);
      emit(b, { type: 'spell-done', spellId: c.spell.id, casterId: caster.id, dc: c.dc });
    }
    } else c = resumingCast.cast;
    const wp = warlockProfile(c.character, c.stats.values.cha, c.state);
    check(!body.psychic || wp.greatOldOne && (c.spell.classes.includes('warlock') || c.profile.automatic.some(s => s.id === c.spell.id && ['Great Old One Patron', 'Eldritch Hex', 'Contact Patron'].includes(s.reason))), 'Psychic Spells wymaga czaru Warlocka i Great Old One.');
    if (c.spell.id === 'hex') {
      const target = b.fighters.find(f => f.id === body.targetIds?.[0]);
      check(!cannotHarm(caster, target), 'Charmed: nie możesz kierować Hex na sprawcę.');
      check(target && body.targetIds.length === 1 && ['str', 'dex', 'con', 'int', 'wis', 'cha'].includes(body.hexAbility), 'Hex: wybierz jeden cel i cechę.');
      if (spellReaches(caster, c.spell, body.level, [target]).size) { endConcentration(db, caster); return true; }
      caster.hex = { damageType: body.psychic ? 'psychiczne' : 'nekrotyczne', targetId: target.id, targetDefeated: target.hp === 0, defeatedRound: target.hp === 0 ? b.round : null, ability: body.hexAbility, eldritch: wp.eldritchHex, name: c.spell.name, expiresAt: Date.now() + (body.level >= 5 ? 24 : body.level >= 3 ? 8 : 1) * 3600000 };
      caster.hex.level = body.level;
      const state = resourceState(db, caster.characterId);
      state.hex = caster.hex; saveResources(db, caster.characterId, state);
      log(b, `${caster.name}: Hex → ${target.name}, ${body.hexAbility.toUpperCase()}${wp.eldritchHex ? ' — również rzuty obronne' : ''}.`);
      return true;
    }
    if (c.spell.id === 'misty-step' && flowContext()) { emit(b, { type: 'misty-step', actorId: caster.id }); return true; }
    if (companionSources[c.spell.id]?.concentration) {
      const { entry } = callCompanion(db, caster.characterId, { via: c.spell.id, form: body.form, name: body.name, level: body.level, concentrationKey: caster.concentrationKey });
      joinBattle(db, b, caster, entry);
      return true;
    }
    if (!c.spell.effect) {
      const pactLevel = body.source === 'pact' ? ` (${body.level}. krąg, Magia Paktu)` : '';
      b.pending = { kind: 'request', actorId: caster.id, slot: body.slot, description: `${c.spell.name}${pactLevel}${body.psychic ? ' (Psychic Spells: obrażenia psychiczne)' : ''} — ${c.spell.description ?? ''}\n${c.spell.upgrade ?? ''}\nZasięg i komponenty oraz efekty specjalne rozstrzyga GM. Zasób został już zużyty.` };
      return true;
    }
    const spec = { ...c.spell.effect };
    endUntied(db, b, caster, c.spell.id);
    if (spec.mode === 'dispel') { beginDispel(db, b, caster, c, body, log); return true; }
    if (spec.aura) {
      check(['Radiant', 'Necrotic'].includes(body.damageTypeChoice), 'Spirit Guardians: wybierz typ obrażeń zgodny z charakterem, po potwierdzeniu przez MG.');
      spec.type = body.damageTypeChoice;
    }
    if (spec.components) spec.components = spec.components.map(part => ({ ...part, dice: part.dice + (body.level - c.spell.level) * (part.perLevel ?? 0), type: body.psychic ? 'Psychic' : part.type }));
    const agreed = Boolean((spec.optionalSave || spec.mayAgree) && body.willing);
    if (spec.effectOptions) check([...(spec.choicePerTarget ? Object.values(body.effectChoices ?? {}) : []), body.effectChoice].every(choice => spec.effectOptions.includes(choice)), 'Wybierz efekt tego czaru.');
    if (spec.optionalSave) check(typeof body.willing === 'boolean' || body.objectTarget === true, 'Potwierdź dobrowolność celu albo wybierz przedmiot.');
    if (spec.optionalSave && body.objectTarget === true) {
      check(body.confirmedUnwornUncarried === true && typeof body.objectName === 'string' && body.objectName.trim() && body.objectName.length <= 120, 'MG musi potwierdzić widoczny, nienoszony i nieprzenoszony przedmiot.');
      b.pending = { kind: 'request', actorId: caster.id, slot: body.slot, description: `${c.spell.name}: ${body.effectChoice} — ${body.objectName}. MG zmienia rozmiar przedmiotu; koncentracja i czas są śledzone.` }; return true;
    }
    if (spec.conditionOptions) check(spec.conditionOptions.includes(body.conditionChoice), 'Wybierz stan obsługiwany przez ten czar.');
    if (body.psychic && spec.type) spec.type = 'Psychic';
    if (spec.mode === 'shield') {
      caster.shieldLevel = body.level;
      if (!caster.shieldAC) { caster.ac += 5; caster.shieldAC = 5; }
      log(b, `${caster.name}: Shield — osłona do początku następnej własnej tury.`);
      return true;
    }
    let targets = spec.self ? [caster] : Array.isArray(body.targetIds) ? body.targetIds.map(id => b.fighters.find(f => f.id === id)) : [];
    // The aura of the caster always covers the caster.
    if (spec.withCaster && !targets.includes(caster)) targets = [caster, ...targets];
    const projectiles = spec.cantripBeams ? c.character.level >= 17 ? 4 : c.character.level >= 11 ? 3 : c.character.level >= 5 ? 2 : 1 : spec.projectiles ? spec.projectiles + (body.level - c.spell.level) * (spec.projectilesPerLevel ?? 0) : 0;
    const words = classLevel(c.character, 'Bard') >= 20 && ['power-word-heal', 'power-word-kill'].includes(c.spell.id);
    if (words && targets.length === 2) check(body.confirmedSecondTarget === true, 'Words of Creation: potwierdź, że cele są w odległości do 10 stóp od siebie.');
    const maxTargets = words ? 2 : spec.maxTargets ? spec.maxTargets + (body.level - c.spell.level) * (spec.targetsPerLevel ?? 0) : spec.extraTargets ? body.level - 1 : spec.area ? 50 : 1;
    check(projectiles ? targets.length === projectiles && targets.every(Boolean) : (targets.length > 0 || spec.zone || spec.optionalTarget) && targets.length <= maxTargets && targets.every(Boolean) && new Set(targets.map(t => t.id)).size === targets.length, 'Wybierz właściwe cele czaru i cel dla każdego promienia.');
    if (spec.willingOnly) check(body.willing === true, 'Ten czar wymaga dobrowolnego celu, co potwierdza MG.');
    if (c.spell.id === 'feather-fall') {
      check(body.confirmedFalling === true && targets.every(t => t.falling), 'Feather Fall: MG potwierdza do pięciu spadających stworzeń w 60 stopach.');
      check(caster.falling || b.fighters.some(t => t.falling && canSeeConditionTarget(caster, t)), 'Feather Fall wymaga własnego spadania albo widocznego spadającego stworzenia jako wyzwalacza.');
    }
    if (spec.choice === 'form') for (const t of targets) checkForm(b, caster, t, body.effectChoice);
    if (spec.mayAgree && agreed) for (const t of targets) if (isParty(t) !== isParty(caster)) agree(confirmed(caster, [other(`${t.name} zgadza się na ten czar i nie wykonuje rzutu obronnego.`)], c.spell.name), 'MG: cel nie zgadza się na czar.');
    if (!agreed && !['heal', 'temp-hp', 'timed', 'restore-condition'].includes(spec.mode)) check(targets.every(t => spec.aura && (t.id === caster.id || body.excludedIds?.includes(t.id)) || !cannotHarm(caster, t)), 'Charmed: nie możesz obejmować sprawcy szkodliwym czarem.');
    if (body.requiresSight === true || spec.requiresSight) check(targets.every(t => canSeeConditionTarget(caster, t)), 'Invisible / Blinded: ten efekt wymaga widzianego celu; MG musi potwierdzić wyjątek widoczności.');
    if (spec.creature) for (const t of targets) agree(t.creatureType ? t.creatureType === spec.creature : confirmed(caster, [other(`${t.name} to ${spec.creature}.`)], c.spell.name), `${c.spell.name}: cel musi być typu ${spec.creature}.`);
    if (spec.humanoid) check(targets.every(t => t.creatureType === 'Humanoid' || !t.creatureType && body.confirmedHumanoid === true), 'Hold Person: cel musi być Humanoidem; nieznany typ potwierdza GM.');
    check(targets.every(t => t.deathFailures < 3), 'Zwykły czar nie przywraca życia martwemu celowi.');
    const kept = spec.self ? new Set() : spellReaches(caster, c.spell, body.level, [...new Set(targets)]);
    if (kept.size) {
      targets = targets.filter(t => !kept.has(t.id));
      if (!targets.length && !spec.zone) { if (c.spell.duration?.includes('Koncentracja')) endConcentration(db, caster); return true; }
    }
    if (c.spell.id === 'power-word-kill') {
      for (let index = targets.length - 1; index >= 0; index--) {
        const target = targets[index];
        if (target.hp > 100) continue;
        const hpBefore = target.hp, killed = instantDeath(db, target, persistVitals);
        if (killed && hpBefore > 0) target.fiendDefeatPending = { sourceId: caster.id };
        log(b, `${c.spell.name} — ${target.name}: ${killed ? 'natychmiastowa śmierć bez obrażeń' : 'Death Ward neguje efekt i kończy się'}.`);
        targets.splice(index, 1);
      }
      if (!targets.length) return true;
    }
    if (spec.mode === 'restore-condition') {
      for (const target of targets) endCondition(db, target, body.conditionChoice);
      log(b, `${c.spell.name}: zakończono ${body.conditionChoice} na ${targets.map(t => t.name).join(', ')}.`); return true;
    }
    if (spec.repeatSave) check(c.dc != null && targets.every(t => t.saves[spec.repeatSave] != null), 'Uzupełnij ST czaru i powtórny rzut obronny celu.');
    if (timedSpellDefinitions[c.spell.id]?.mageArmor) check(targets.every(t => !t.wearingArmor && t.dexModifier != null), 'Mage Armor wymaga celu bez pancerza i znanego modyfikatora DEX.');
    if (spec.ward) check(c.dc != null, 'Uzupełnij ST Sanctuary.');
    if (spec.mode === 'timed' || agreed) {
      const castingId = randomUUID();
      for (const target of targets) applyTimedEffect(db, b, caster, target, c.spell, body.level, castingId, { effectChoice: body.effectChoice, effectChoices: body.effectChoices, dc: c.dc, attack: c.attack, ability: c.ability, castTurn: `${b.round}:${b.fighters[b.turn].id}`, withoutConcentration: c.withoutConcentration, damageType: body.psychic ? 'Psychic' : undefined });
      log(b, `${c.spell.name}: aktywny efekt na ${targets.map(t => t.name).join(', ')}.`); return true;
    }
    spec.dice += spec.cantrip ? (c.character.level >= 17 ? 3 : c.character.level >= 11 ? 2 : c.character.level >= 5 ? 1 : 0) : (body.level - c.spell.level) * (spec.perLevel ?? 0);
    if (spec.woundedSides && targets[0].hp < targets[0].maxHp) spec.sides = spec.woundedSides;
    spec.bonus = spec.ability ? c.ability : (spec.flatBonus ?? 0) + (body.level - c.spell.level) * (spec.bonusPerLevel ?? 0);
    if (c.spell.level === 0 && c.stats.traits?.invocations?.includes(`agonizing-blast:${c.spell.id}`)) {
      const cha = c.stats.values.cha;
      check(cha != null, 'Agonizing Blast: uzupełnij Charyzmę.');
      spec.bonus += Math.floor((cha - 10) / 2);
    }
    if (c.spell.druidCantrip && c.stats.spells?.choices?.elementalFury === 'potent' && classLevel(c.character, 'Druid') >= 7 && ['attack', 'save'].includes(spec.mode)) {
      check(c.ability != null, 'Potent Spellcasting: uzupełnij Mądrość.');
      spec.bonus += c.ability;
    }
    const cleric = clericResources(c.character, {}, c.stats.spells?.choices);
    const damageCantrip = c.spell.level === 0 && c.spell.classes.includes('cleric') &&
      c.stats.spells?.selections?.cantrips?.includes(c.spell.id) && ['attack', 'save'].includes(spec.mode);
    if (cleric?.strikes === 'potent' && damageCantrip) {
      check(c.ability != null, 'Potent Spellcasting wymaga Mądrości.');
      spec.bonus += c.ability;
      if (classLevel(c.character, 'Cleric') >= 14) spec.clericVitality = Math.max(0, 2 * c.ability);
    }
    if (cleric && spec.mode === 'heal') {
      spec.supremeHealing = cleric.supremeHealing;
      if (subclassLevel(c.character, 'Life Domain') && body.source === 'slot') {
        spec.bonus += 2 + body.level;
        if (subclassLevel(c.character, 'Life Domain') >= 6) spec.blessedHealer = 2 + body.level;
      }
    }
    if (spec.darts) { spec.dice = targets.length; spec.bonus = targets.length; }
    spec.repelling = c.stats.traits?.invocations?.includes(`repelling-blast:${c.spell.id}`) === true;
    check(spec.bonus !== null && (spec.mode !== 'attack' || c.attack !== null) && (spec.mode !== 'save' || !spec.save || c.dc !== null), 'Uzupełnij cechę czarowania postaci.');
    if (spec.save && ['save', 'condition', 'timed-save'].includes(spec.mode)) check(c.dc !== null && targets.filter(t => spec.binding !== 'entangle' || t.id !== caster.id).every(t => automaticSaveFailure(t, spec.save) || t.saves?.[spec.save] != null), 'Uzupełnij ST czaru i modyfikator rzutu obronnego celów.');
    if (spec.zone) {
      syncSpellZones(db, b);
      const options = kept.size ? { excludedIds: [...kept], excludedCharacterIds: b.fighters.filter(f => kept.has(f.id) && f.characterId).map(f => f.characterId) } : {};
      let members = [...targets.map(t => t.id), ...kept];
      if (spec.binding === 'entangle') { options.excludedIds = [caster.id]; options.excludedCharacterIds = [caster.characterId]; }
      if (spec.binding === 'web') { check(typeof body.webAnchored === 'boolean', 'MG musi potwierdzić zakotwiczenie Web albo jego brak.'); options.webAnchored = body.webAnchored; }
      if (spec.aura || spec.exclusions) {
        const excluded = body.excludedIds ?? (spec.exclusions ? [] : null);
        check(Array.isArray(excluded) && new Set(excluded).size === excluded.length && excluded.every(id => b.fighters.some(f => f.id === id)), `Wybierz stworzenia wyłączone z działania ${c.spell.name} przy rzucaniu.`);
        options.excludedIds = [...new Set([...(spec.aura ? [caster.id] : []), ...kept, ...excluded])];
        options.excludedCharacterIds = b.fighters.filter(f => options.excludedIds.includes(f.id) && f.characterId).map(f => f.characterId);
      }
      if (spec.wall) {
        check(body.wallShape === 'line' ? ['front', 'back'].includes(body.wallSide) : body.wallShape === 'ring' && ['inside', 'outside'].includes(body.wallSide), 'Wybierz kształt ściany i jej gorącą stronę.');
        check(Array.isArray(body.zoneMemberIds) && new Set(body.zoneMemberIds).size === body.zoneMemberIds.length && body.zoneMemberIds.every(id => b.fighters.some(f => f.id === id && f.deathFailures < 3)), 'Wybierz cele w ścianie lub do 10 stóp od gorącej strony.');
        members = [...new Set([...members, ...body.zoneMemberIds])];
        Object.assign(options, { wallShape: body.wallShape, wallSide: body.wallSide, wallIds: targets.map(t => t.id) });
      }
      const zone = createSpellZone(db, b, caster, c.spell, body.level, spec, c.dc, members, options);
      if (!spec.noInitialDamage) beginZoneDamage(b, zone, targets.map(t => t.id), false, 'initial');
      log(b, `${c.spell.name}: aktywna strefa. ${spec.gmNote}`);
      return true;
    }
    b.pending = { kind: 'spell', actorId: caster.id, effectChoice: body.effectChoice, conditionChoice: body.conditionChoice, spellName: c.spell.name, spellId: c.spell.id, spellLevel: c.spell.level, castingLevel: body.level, castingId: randomUUID(), stage: spec.mode === 'attack' ? 'attack' : spec.save && ['save', 'condition', 'timed-save'].includes(spec.mode) ? 'save' : 'effect', spec,
      concentrationKey: caster.concentrationKey, attackBonus: c.attack, dc: c.dc, targets: (spec.darts ? [...new Set(targets)] : projectiles ? targets.slice(0, 1) : targets).map(t => ({ id: t.id })), remainingTargets: projectiles && !spec.darts ? targets.slice(1).map(t => t.id) : [],
      ...(spec.darts && { darts: targets.map(t => t.id) }) };
    if (spec.repeatable) {
      if (spec.heatMetal) check(body.confirmedMetal === true && typeof body.objectName === 'string' && body.objectName.trim() && body.objectName.length <= 120, 'Heat Metal: wskaż wytworzony metalowy przedmiot i potwierdź z MG jego widoczność oraz zasięg.');
      createRepeatSpell(db, b, caster, b.pending, { ...(spec.heatMetal && { objectName: body.objectName.trim() }), ...(c.withoutConcentration && { endsRound: b.round + 10 }) });
      if (!targets.length) b.pending = null;
    }
    return true;
  }
  if (body.kind === 'concentration') {
    check(controlled(caster) && caster.hp > 0 && caster.concentrationDC, 'Brak testu koncentracji do wykonania.');
    const { success } = saveNow(caster, 'con', { ...body, advantage: Boolean(body.advantage || caster.concentrationAdvantage) }, caster.concentrationDC, { title: `${caster.name}: koncentracja`, concentration: true, openDc: true });
    log(b, `${caster.name}: koncentracja — ${success ? 'utrzymana' : 'przerwana'}.`);
    if (!success) endConcentration(db, caster);
    else caster.concentrationChecks = (caster.concentrationChecks ?? [caster.concentrationDC]).slice(1);
    caster.concentrationDC = caster.concentrationChecks[0] ?? null;
    const state = resourceState(db, caster.characterId); state.concentration = caster.concentration; saveResources(db, caster.characterId, state);
    return true;
  }
  const p = b.pending;
  check(p?.kind === 'spell', 'Brak czaru do rozstrzygnięcia.');
  const resolver = b.fighters.find(f => f.id === p.actorId);
  const actor = p.delayedDamageId || p.zoneEvent || p.reactive ? b.fighters.find(f => f.id === p.sourceId) ?? p.reactiveSource ?? { id: p.sourceId, spellConditions: [] } : resolver;
  if (body.kind === 'heat-save') {
    check(p.stage === 'heat-save', 'Brak rzutu po obrażeniach Heat Metal.');
    const t = p.heatSaves.find(t => t.id === body.targetId && !t.resolved), target = b.fighters.find(f => f.id === t?.id);
    check(t && controlled(target), 'CON wykonuje właściciel celu lub MG dla potwora.');
    const { success } = saveNow(target, 'con', body, p.dc, { title: `${target.name}: rzut po obrażeniach Heat Metal`, casterId: actor.id, spell: p.spellId });
    const dropped = t.canDrop && (!success || body.dropObject === true);
    if (dropped) {
      const effect = b.repeatSpells?.find(e => e.id === p.repeatSpellId);
      if (effect) effect.contactIds = effect.contactIds.filter(id => id !== target.id);
    } else addSpellCondition(b, target, actor, 'heated-metal', { expiresOnSourceStart: true });
    t.resolved = true;
    log(b, `${target.name}: Heat Metal CON — ${success ? 'sukces' : 'porażka'}; ${dropped ? 'upuszcza przedmiot (ekwipunek aktualizuje MG)' : 'nie upuszcza: utrudnienie ataków i testów do początku następnej tury rzucającego'}.`);
    if (p.heatSaves.every(t => t.resolved)) b.pending = null;
    return true;
  }
  if (body.kind === 'spell-defense') {
    check(gm && !['heal', 'temp-hp'].includes(p.spec.mode), 'Odporności i podatności zatwierdza GM.');
    const target = p.targets.find(t => t.id === body.targetId);
    check(target && [0, 0.5, 1, 2].includes(body.multiplier), 'Wybierz cel i modyfikator obrażeń.');
    const fighter = b.fighters.find(f => f.id === target.id);
    const types = [...new Set((p.spec.components ?? [p.spec]).map(c => c.type))];
    const type = p.spec.components ? body.damageType : p.spec.type;
    check(types.includes(type), 'Wybierz typ obrażeń tego czaru.');
    target.defenses ??= {};
    target.defenses[type] = defenseFromMultiplier(body.multiplier);
    target.multiplier = body.multiplier;
    target.defenseReady = types.every(type => Object.hasOwn(target.defenses, type));
    target.conditionImmune = body.conditionImmune === true || conditionImmune(fighter, p.conditionChoice ?? p.spec.condition ?? timedSpellDefinitions[p.spellId]?.condition ?? p.spec.rider);
    target.shapeShifted = p.spec.rider === 'moonbeam' && body.shapeShifted === true;
    if (p.spec.heatMetal) {
      target.heatHolder = body.heatHolder === true;
      target.canDrop = body.canDrop === true;
      check(!target.heatHolder || fighter.saves.con != null, 'Uzupełnij CON celu trzymającego lub noszącego przedmiot.');
    }
    return true;
  }
  if (body.kind === 'spell-save') {
    check(!p.fanaticalTargetId, 'Najpierw zdecyduj o Fanatical Focus.');
    check(p.stage === 'save', 'Czar nie oczekuje teraz na rzut obronny.');
    const t = p.targets.find(t => t.id === body.targetId), target = b.fighters.find(f => f.id === t?.id);
    check(t && t.saved === undefined && controlled(target), 'Rzut obronny wykonuje właściciel celu lub GM dla potwora.');
    const autoFail = automaticSaveFailure(target, p.spec.save) || p.spec.autoFailCreatureType && target.creatureType === p.spec.autoFailCreatureType;
    if (autoFail) {
      t.saved = false;
      target.spellConditions = (target.spellConditions ?? []).filter(e => e.kind !== 'mind-sliver');
    } else {
      t.rerollAdvantage = Boolean(body.advantage || p.spec.dominate && isParty(actor) !== isParty(target) || speciesSaveAdvantage(target, p.spec.save, p.conditionChoice ?? p.spec.condition ?? p.spec.rider) || barbarianSaveAdvantage(target, p.spec.save) || conditionSaveAdvantage(target, p.spec.save) || dodgeSaveAdvantage(target, p.spec.save));
      t.rerollDisadvantage = Boolean(body.disadvantage || brutalSaveDisadvantage(target) || conditionSaveDisadvantage(target, p.spec.save) || hexDisadvantage(b, target, p.spec.save) || hasSpellCondition(target, 'enfeebled') && p.spec.save === 'str');
      const prepared = beforeD20({ kind: 'save', f: target, ability: p.spec.save, title: `${target.name}: rzut obronny ${p.spec.save.toUpperCase()} (${p.spellName}) — przed rzutem` }, t.rerollAdvantage, t.rerollDisadvantage);
      Object.assign(t, { rerollAdvantage: prepared.advantage, rerollDisadvantage: prepared.disadvantage });
      body = throwDice(target, body, prepared);
      afterDice(target, body, prepared);
      const roll = d20({ ...body, speciesSubject: target, advantage: t.rerollAdvantage, disadvantage: t.rerollDisadvantage });
      t.rerollModifier = prepared.bonus - exhaustionPenalty(target) + target.saves[p.spec.save] + timedSaveModifier(target, p.spec.save) + timedRollModifier(target, body) + (target.characterId ? luckBonus(db, target, body.luckRoll) : 0) - consumeSavePenalty(target, body.mindSliverRoll);
      t.total = fighterIndomitable(db, target, body, indomitableTotal(target, p.spec.save, roll + t.rerollModifier),
        p.dc, t.rerollModifier, t.rerollAdvantage, t.rerollDisadvantage, message => log(b, message));
      t.saved = t.total >= p.dc;
      t.natural = roll;
      consumeBrutalSave(target);
    }
    b.lastRoll = { kind: 'spell-save', actorId: target.id, targetId: target.id, total: t.total ?? -Infinity, dc: p.dc, pending: structuredClone(p) };
    if (!t.saved && target.rageProfile?.zealot && fighterClassLevel(target, 'Barbarian') >= 6 && target.rage && !target.rage.fanaticalUsed) { p.fanaticalTargetId = target.id; return true; }
    log(b, `${target.name}: rzut obronny przeciw ${p.spellName} — ${t.saved ? 'sukces' : 'porażka'}.`);
    finishSpellSaves(b, p);
    return true;
  }
  check(p.delayedDamageId || p.zoneEvent || p.reactive ? gm || controlled(resolver) || p.reactive && controlled(actor) : controlled(actor), 'Tę część czaru rozstrzyga właściciel efektu, celu obrażeń automatycznych lub MG.');
  if (body.kind === 'spell-attack') {
    if (body.sanctuaryLost) { log(b, `${p.spellName}: Sanctuary — ten atak stracony.`); advanceProjectile(b, p); return true; }
    check(p.stage === 'attack', 'Czar nie oczekuje teraz na atak.');
    const target = b.fighters.find(f => f.id === p.targets[0].id);
    check(!cannotHarm(actor, target), 'Charmed: nie możesz atakować sprawcy.');
    const conditions = conditionAttackModifiers(actor, target, body);
    const master = masteryAttackFlags(actor, target);
    endProtectiveSpell(db, actor, 'sanctuary');
    recordAttackRoll(b, actor, target, body, log);
    const advantage = Boolean(body.advantage || master.advantage || studiedAdvantage(actor, target) || actor.id === b.fighters[b.turn].id && actor.moonlightStepAdvantage || conditions.advantage || hasSpellCondition(target, 'guiding-bolt') || bondAdvantage(actor, target) || vowAttackAdvantage(actor, target) || barbarianAttackAdvantage(actor, target) || wolfAttackAdvantage(b, actor, target));
    const disadvantage = Boolean(body.disadvantage || master.disadvantage || conditions.disadvantage || spellDisadvantage(actor) || bondAdvantage(target, actor) || dodgeAttackDisadvantage(target, actor) || target.attackDisadvantage || lionDisadvantage(b, actor, target) || Boolean(actor.mockery));
    const melee = body.attackRange === 'melee' || body.attackRange !== 'ranged' && meleeAttackSpells.includes(p.spellId);
    const prepared = beforeD20({ kind: 'attack', f: actor, target, melee, spell: true, title: `${actor.name} atakuje: ${target.name} (${p.spellName}) — przed rzutem` }, advantage, disadvantage);
    body = throwDice(actor, body, prepared);
    const roll = d20({ ...body, speciesSubject: actor, advantage: prepared.advantage, disadvantage: prepared.disadvantage });
    afterDice(actor, body, prepared);
    endSpeciesHide(db, actor);
    if (actor.id === b.fighters[b.turn].id) actor.moonlightStepAdvantage = false;
    target.spellConditions = (target.spellConditions ?? []).filter(e => e.kind !== 'guiding-bolt');
    consumeSpellAttack(actor);
    consumeMasteryAttack(actor, target);
    actor.mockery = null;
    const sundering = target.brutalEffects?.find(e => e.kind === 'sundering' && e.sourceId !== actor.id);
    const attackModifier = timedRollModifier(actor, body) + (sundering ? 5 : 0) + prepared.bonus, armor = armorAgainst(target, { melee });
    if (sundering) target.brutalEffects = target.brutalEffects.filter(e => e !== sundering);
    const hit = roll !== 1 && (roll === 20 || roll - exhaustionPenalty(actor) + p.attackBonus + attackModifier >= armor);
    studiedResult(b, actor, target, hit);
    const missMessage = p.spec.missHalf ? undefined : `${actor.name} → ${target.name}: ${p.spellName} — pudło.`;
    const hitSnapshot = structuredClone(p);
    Object.assign(hitSnapshot, { stage: 'effect', attackTotal: roll - exhaustionPenalty(actor) + p.attackBonus + attackModifier, missed: false, critical: roll === 20 || conditions.criticalOnHit, hexDice: hexActive(actor, target) ? (roll === 20 || conditions.criticalOnHit ? 2 : 1) : 0 });
    hitSnapshot.targets[0].saved = undefined;
    b.lastRoll = { kind: 'spell-attack', actorId: actor.id, targetId: target.id, natural: roll, total: hitSnapshot.attackTotal, dc: armor, hit, melee, ...(flowContext() && conditions.criticalOnHit && { criticalOnHit: true }), pending: hitSnapshot, missMessage };
    emit(b, { type: 'attack' });
    if (!hit && p.spec.missHalf) { p.missed = true; p.targets[0].saved = true; p.stage = 'effect'; p.critical = false; p.hexDice = 0; }
    else if (!hit) advanceProjectile(b, p);
    else { p.stage = 'effect'; p.critical = roll === 20 || conditions.criticalOnHit; p.hit = { melee, within5Feet: body.within5Feet === true }; p.attackTotal = roll - exhaustionPenalty(actor) + p.attackBonus + attackModifier; p.hexDice = hexActive(actor, target) ? (p.critical ? 2 : 1) : 0; }
    return true;
  }
  check(p.stage === 'effect', 'Najpierw wykonaj atak lub rzuty obronne.');
  check(['heal', 'temp-hp'].includes(p.spec.mode) || p.targets.every(t => t.saved && !p.spec.half && !p.spec.successRider || p.spec.turnUndead && !p.spec.searDamage || p.spec.weaponTopple || t.defenseReady), 'GM musi zatwierdzić odporności, niewrażliwości i podatności celów.');
  const dice = spellDamageDice(p.spec, p.critical);
  if (p.spec.supremeHealing) body = { ...body, rolls: dice.map(d => d.sides) };
  check(Array.isArray(body.rolls) && body.rolls.length === dice.length && body.rolls.every((n, i) => die(n, dice[i].sides)), 'Podaj wynik każdej kości czaru.');
  check(!p.hexDice || Array.isArray(body.hexRolls) && body.hexRolls.length === p.hexDice && body.hexRolls.every(n => die(n, 6)), 'Hex: podaj dodatkowe k6 (dwie przy trafieniu krytycznym).');
  if (shifts(p) && body.shiftTarget === true) {
    const size = timedSize(b.fighters.find(f => f.id === p.targets[0].id))?.toLowerCase();
    check(!['huge', 'gargantuan'].includes(size) && (size || body.confirmedSize === true), 'Przemieszczenie działa na cel rozmiaru najwyżej Large.');
  }
  const damageMode = ['attack', 'save'].includes(p.spec.mode);
  check(!damageMode || !hasSpellCondition(actor, 'enfeebled') || die(body.enfeeblementRoll, 8), 'Ray of Enfeeblement: podaj k8 odejmowane od obrażeń.');
  const total = Math.max(0, body.rolls.reduce((a, n) => a + n, 0) + p.spec.bonus - (damageMode && hasSpellCondition(actor, 'enfeebled') ? body.enfeeblementRoll : 0));
  const vitality = body.clericVitalityTargetId == null ? null : b.fighters.find(f => f.id === body.clericVitalityTargetId);
  if (body.clericVitalityTargetId != null) check(p.spec.clericVitality > 0 && vitality && vitality.deathFailures < 3 &&
    (vitality.id === actor.id || body.confirmedClericVitality === true), 'Improved Potent Spellcasting: wybierz cel w 60 stopach.');
  let healedOther = false, dealtDamage = false;
  const healed = [];
  // Everybody hurt by this spell is asked about reactions at once.
  const harms = !['condition', 'timed-save', 'timed-condition', 'temp-hp', 'heal'].includes(p.spec.mode) && !p.spec.binding;
  const victims = new Map(!harms ? [] : prepareDamage(p.targets.map(t => {
    const reduction = hasSpellCondition(actor, 'enfeebled') ? body.enfeeblementRoll : 0;
    // Legacy pending actions can predate typed defenses.
    const manual = t.defenses ?? { [p.spec.type]: defenseFromMultiplier(t.multiplier) };
    // Darts that strike one creature together hurt it once.
    const amount = p.darts ? Math.max(0, p.darts.reduce((sum, id, i) => id === t.id ? sum + body.rolls[i] + 1 : sum, 0) - reduction) : total;
    return { f: b.fighters.find(f => f.id === t.id), guard: p.guard ?? noGuard(), parts: p.spec.components ? spellDamageParts(p.spec, body.rolls, reduction, p.critical) : [{ type: p.spec.type, amount }],
      rules: { saved: t.saved, half: p.spec.half, evasion: p.spec.save === 'dex', manual, ignorePhysicalResistance: actor.epicOffense } };
  }), { title: `${p.spellName}: obrażenia przed utratą PW`, sourceId: p.delayedDamageId || p.zoneEvent || p.reactive ? p.sourceId : actor.id, spell: p.spellId, attack: p.spec.mode === 'attack', melee: p.hit?.melee === true }).map(victim => [victim.f.id, victim]));
  for (const t of p.targets) {
    const target = b.fighters.find(f => f.id === t.id);
    if ((p.spec.concentrationRounds || timedSpellDefinitions[p.spellId]?.concentration) && (!actor.concentration || actor.concentrationKey !== p.concentrationKey)) continue;
    if (p.spec.binding) {
      const zone = b.spellZones?.find(z => z.id === p.zoneId);
      if (zone && !t.saved && !t.conditionImmune && !zone.restrainedIds.includes(target.id)) zone.restrainedIds.push(target.id);
    } else if (['timed-save', 'timed-condition'].includes(p.spec.mode)) {
      if (!t.saved && !t.conditionImmune) applyTimedEffect(db, b, actor, target, { id: p.spellId, level: p.spellLevel, name: p.spellName }, p.castingLevel, p.castingId, { condition: p.conditionChoice, effectChoice: p.effectChoice, dc: p.dc });
    } else if (p.spec.mode === 'condition') {
      if (p.spec.weaponTopple) {
        if (!t.saved && !t.conditionImmune) {
          target.prone = true;
          persistConditionState(db, target);
        }
        log(b, `${target.name}: Topple — ${t.conditionImmune ? 'odporność na Prone' : t.saved ? 'udany rzut obronny' : 'Prone'}.`);
        continue;
      }
      if (p.spec.turnUndead) {
        if (!t.saved) {
          if (p.spec.searDamage > 0) damage(db, target, p.spec.searDamage, false, 'Radiant', false, null, { manual: { promieniste: t.defenses?.Radiant } });
          const amount = p.spec.searDamage > 0 ? target.lastDamage.amount : 0;
          if (target.deathFailures < 3) applyTurnUndead(b, actor, target, t.conditionImmune);
          log(b, `${target.name}: Turn Undead — porażka, cel ma oddalać się od kleryka${amount ? `, Sear Undead ${amount} obrażeń` : ''}.`);
        }
        continue;
      }
      if (p.spec.barbarianFeature && !t.conditionImmune && !t.saved) applyBarbarianSaveEffect(db, b, actor, target, p);
      if (p.spec.speciesShroud && !t.conditionImmune && !t.saved) applySpeciesFear(db, b, actor, target);
      if (!p.spec.barbarianFeature && !p.spec.speciesShroud && !t.conditionImmune && (!t.saved || p.spec.successRider)) addSpellCondition(b, target, actor, t.saved ? 'enfeebled-miss' : p.spec.rider, { spellId: p.spellId, level: p.castingLevel, castingId: p.castingId, ...(t.saved ? {} : { concentrationKey: actor.concentrationKey, expiresRound: b.round + 10, dc: p.dc, save: p.spec.save }) });
      log(b, `${target.name}: ${p.spellName} — ${t.conditionImmune ? 'odporność na stan' : t.saved ? 'udany rzut obronny' : p.spec.rider}.`);
    } else if (p.spec.mode === 'temp-hp') {
      gainTempHp(target, total, null, { name: p.spellName });
      persistVitals(db, target); log(b, `${target.name}: ${target.tempHp} tymczasowych PW (nie sumują się).`);
    } else if (p.spec.mode === 'heal') {
      check(!healingBlocked(target), 'Cel nie może teraz odzyskiwać PW.');
      const restored = Math.min(p.spec.fullHeal ? target.maxHp : total, Math.max(0, target.maxHp - target.hp));
      target.hp += restored;
      if (restored > 0) healed.push(target.id);
      healedOther ||= restored > 0 && target.id !== actor.id;
      for (const kind of p.spec.endsConditions ?? []) endCondition(db, target, kind);
      if (target.hp > 0) { target.deathFailures = 0; target.deathSuccesses = 0; }
      persistVitals(db, target); log(b, `${p.spellName} → ${target.name}: odzyskano ${restored} PW.`);
      if (p.spellId === 'power-word-heal') emit(b, { type: 'stand-up', targetId: target.id, name: p.spellName });
    } else {
      const victim = victims.get(target.id), lost = lossOf(victim);
      spare(b, target, body, canKnockOut(p));
      queueRetaliations(b, target, actor, p.hit);
      if (lost > 0) endProtectiveSpell(db, actor, 'sanctuary');
      const parts = damage(db, target, 0, p.critical, null, false, null, { victim, cause: { attack: p.spec.mode === 'attack', melee: p.hit?.melee === true } });
      const amount = target.lastDamage.amount;
      dealtDamage ||= target.lastDamage.amount > 0;
      if (body.speciesTargetId === target.id) speciesHit({ db, b, actor, target, body, damage, log, attackRoll: p.spec.mode === 'attack', critical: p.critical, dealt: amount });
      if (p.spec.heatMetal) t.heatDamaged = amount > 0 && t.heatHolder && target.deathFailures < 3 && (target.characterId || target.hp > 0);
      if (p.spec.rider === 'moonbeam' && !t.saved && (target.wildShape || target.form || t.shapeShifted)) {
        endForm(db, b, target);
        endWildShape(target);
        if (target.characterId) { const state = resourceState(db, target.characterId); state.wildShape = null; saveResources(db, target.characterId, state); }
        const zone = b.spellZones?.find(z => z.id === p.zoneId);
        if (zone && !zone.shapeLockedIds.includes(target.id)) zone.shapeLockedIds.push(target.id);
        log(b, `${target.name}: Moonbeam cofa przemianę; ponowna przemiana zablokowana do opuszczenia cylindra. Inne formy niż Wild Shape i Polymorph aktualizuje MG.`);
      }
      scheduleSpellDamage(b, actor, target, p);
      if (p.spec.rider === 'power-word-pain' && target.lastDamage.hpBefore <= 100 && target.hp > 0 && !t.conditionImmune) applyTimedEffect(db, b, actor, target, { id: p.spellId, level: p.spellLevel, name: p.spellName }, p.castingLevel, p.castingId, { dc: p.dc });
      if (!t.saved && ['guiding-bolt', 'ray-of-frost', 'wrath', 'shocking-grasp', 'starry-wisp', 'mind-sliver', 'no-reactions'].includes(p.spec.rider)) addSpellCondition(b, target, actor, p.spec.rider, ['shocking-grasp', 'no-reactions'].includes(p.spec.rider) ? { expiresOnTargetStart: true } : {});
      if (p.spec.rider === 'disintegrated' && !t.saved && amount > 0 && target.lastDamage?.hpBefore > 0 && target.hp === 0) {
        target.disintegrated = true; target.deathFailures = 3; target.deathSuccesses = 0; persistVitals(db, target);
        log(b, `${target.name}: Disintegrate — dezintegracja; powrót wymaga True Resurrection lub Wish.`);
      }
      if (['chill-touch', 'poisoned'].includes(p.spec.rider) && !t.conditionImmune && !(p.spec.rider === 'poisoned' && hasCondition(target, 'petrified'))) addSpellCondition(b, target, actor, p.spec.rider);
      for (const part of parts) reflectThoughtShield(db, b, target, p.delayedDamageId || p.reactive ? b.fighters.find(f => f.id === p.sourceId) : actor, part.type, part.amount, damage, log);
      if (p.hexDice) {
        const hexType = actor.hex?.damageType ?? 'nekrotyczne';
        damage(db, target, Math.max(0, body.hexRolls.reduce((sum, n) => sum + n, 0) - enfeeblementReduction(actor, body.hexEnfeeblementRoll)), false, hexType);
        reflectThoughtShield(db, b, target, actor, hexType, target.lastDamage.amount, damage, log);
      }
      if (!t.saved && p.spec.rider === 'mockery') target.mockery = { expiresRound: b.round + (b.fighters.indexOf(target) < b.turn ? 1 : 0) };
      if (!t.saved && p.spec.rider === 'push') pushed(b, target, `${target.name}: odepchnięcie 10 stóp — położenie ustala GM.`, log);
      if (shifts(p) && body.shiftTarget === true) pushed(b, target, `${target.name}: ${p.spec.repelling ? 'Repelling Blast — odepchnięcie' : 'Thorn Whip — przyciągnięcie'} do 10 stóp.`, log);
      if (!t.saved && p.spec.rider === 'flee') emit(b, { type: 'flee', targetId: target.id, sourceId: actor.id, name: p.spellName });
      if (!t.saved && p.spec.rider === 'flee' && !flowContext() && b.reactionsEnabled !== false && !hasTimedModifier(target, 'slow') && !target.reaction && target.hp > 0) {
        target.reaction = 'Dissonant Whispers — ruch';
        log(b, `${target.name}: zużywa reakcję na oddalenie się najbezpieczniejszą trasą — trasę ustala GM.`);
      }
      const attack = p.spec.mode === 'attack' && (p.missed || p.attackTotal != null);
      const result = p.missed ? 'pudło' : p.critical ? 'trafienie krytyczne' : 'trafienie';
      const heading = attack ? `${actor.name} → ${target.name}: ${p.spellName} — ${result},` : `${p.spellName} → ${target.name}:`;
      const types = parts.length === 1 ? parts[0].type : parts.map(part => `${part.amount} ${part.type}`).join(' + ');
      log(b, `${heading} ${amount} obrażeń${types ? ` (${types})` : ''}.`);
    }
  }
  if (p.spec.landAidHealing) {
    const target = b.fighters.find(f => f.id === p.spec.landAidHealing.targetId);
    if (target) healTarget(db, target, p.spec.landAidHealing.amount, persistVitals);
  }
  if (healed.length && hasTimedModifier(actor, 'voidTouch')) emit(b, { type: 'healed', healerId: actor.id, targetIds: healed });
  if (healedOther && p.spec.blessedHealer) healTarget(db, actor, p.spec.blessedHealer, persistVitals);
  if (vitality && dealtDamage) {
    gainTempHp(vitality, p.spec.clericVitality, null, { name: 'Improved Potent Spellcasting' });
    persistVitals(db, vitality);
    log(b, `${vitality.name}: Improved Potent Spellcasting — ${vitality.tempHp} tymczasowych PW.`);
  }
  if (p.spec.gmNote) log(b, `${p.spellName}: ${p.spec.gmNote}`);
  if (p.spec.heatMetal && p.targets.some(t => t.heatDamaged)) { p.heatSaves = p.targets.filter(t => t.heatDamaged).map(t => ({ id: t.id, canDrop: t.canDrop })); p.stage = 'heat-save'; return true; }
  if (p.delayedDamageId) b.delayedSpellDamage = (b.delayedSpellDamage ?? []).filter(e => e.id !== p.delayedDamageId);
  advanceProjectile(b, p);
  return true;
}
