import { fighterClassLevel } from '../../shared/class-levels.mjs';
import { characterById } from '../characters.mjs';
import { dodgeAttackDisadvantage } from '../dodge.mjs';
import { canKnockOut } from '../../shared/knockout.mjs';
import { check as requireValue } from '../../shared/errors.mjs';
import { clericResources, validDice } from '../cleric.mjs';
import { barbarianDamageParts, barbarianHit } from '../barbarian-features.mjs';
import { lionDisadvantage, barbarianAttackAdvantage, wolfAttackAdvantage, frenzyDice } from '../../shared/barbarian.mjs';
import { speciesHit, endSpeciesHide } from '../species.mjs';
import { speciesD20 } from '../../shared/species.mjs';
import { endProtectiveSpell, queueRetaliations } from '../protective-spells.mjs';
import { weaponSizeModifier, hasTimedModifier, timedRollModifier } from '../../shared/timed-effects.mjs';
import { monsterAttacks, monsterMultiattack } from '../monsters.mjs';
import { exhaustionPenalty, conditionAttackModifiers, isIncapacitated } from '../../shared/conditions.mjs';
import { enfeeblementReduction, consumeSpellAttack, hasSpellCondition, spellDisadvantage } from '../spell-conditions.mjs';
import { reflectThoughtShield } from '../warlock-features.mjs';
import { bondAdvantage, hexActive } from '../../shared/warlock.mjs';
import { psionicStrike } from '../psi-warrior.mjs';
import { activateVow, vowAttackAdvantage } from '../paladin.mjs';
import { isDruid, isMoonDruid } from '../../shared/druid.mjs';
import { fighterShift, studiedAdvantage, studiedResult, selectMastery, grazeOffer, openGraze, masteryAttackFlags, consumeMasteryAttack, applyWeaponMastery } from '../fighter.mjs';
import { rageAttackDamage, recordAttackRoll } from '../barbarian.mjs';
import { canMakeLightAttack } from '../../shared/light-attack.mjs';
import { planEquipmentChange } from '../inventory-equipment.mjs';
import { casterData } from '../spell-resources.mjs';
import { log } from '../battle-log.mjs';
import { weaponDamageContext } from '../damage-defenses.mjs';
import { afterDice, beforeD20, throwDice } from '../reactions/d20.mjs';
import { armorAgainst } from '../reactions/attacks.mjs';
import { context, emit } from '../reactions/flow.mjs';
import { int, changeCombatGear } from './fighters.mjs';
import { damage, spare } from './damage.mjs';
import { companionAttack } from './companions.mjs';
import { isParty } from '../../shared/sides.mjs';

// Attacks with weapons and the damage rolled after a hit.
export const attacksOf = (battle, fighter) => fighter.characterId || fighter.ownAttacks ? fighter.attacks : catalogAttacks(battle, fighter);
export function catalogAttacks(battle, fighter) {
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

export function monsterMultiattackAction({ b, body, gm, actor }) {
  const profile = !actor.characterId && monsterMultiattack(b.monsterStatBlocks?.[actor.monsterStatBlockId]);
  requireValue(gm && profile && !actor.action, 'Potwór potrzebuje Multiattack z karty i wolnej akcji.');
  const count = profile.groups ? profile.groups.reduce((total, group) => total + group.count, 0) : body.count;
  requireValue(Number.isSafeInteger(count) && count > 0, 'Podaj liczbę ataków i użyć zdolności według karty.');
  actor.multiattack = { groups: profile.groups, manual: profile.groups ? profile.manual : count };
  actor.action = 'Atak';
  actor.attacksLeft = hasTimedModifier(actor, 'slow') ? 1 : count;
  log(b, `${actor.name}: Multiattack (${actor.attacksLeft}).`);
}
export function monsterMultiattackStep({ b, body, gm, actor }) {
  requireValue(gm && actor.multiattack?.manual > 0 && actor.attacksLeft > 0, 'Brak wolnego miejsca na ręczne rozliczenie Multiattack.');
  requireValue(typeof body.description === 'string' && body.description.trim() && body.description.length <= 1000
    && (body.roll == null || int(body.roll, 1, 20)), 'Opisz atak lub zdolność z karty i podaj ewentualny wynik k20.');
  spendMonsterAttack(actor);
  actor.multiattack.manual--;
  actor.attacksLeft--;
  b.pending = { kind: 'request', actorId: actor.id, description: body.description, monsterFeature: 'Multiattack', ...(body.roll != null && { roll: body.roll }) };
}

export function attack({ db, b, body, gm, current, actor, activeMember }) {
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
    requireValue((gm || actor.summon && !catalogAttacks(b, actor).length) && body.attack && typeof body.attack.name === 'string' && body.attack.name.trim() && body.attack.name.length <= 80 && int(body.attack.bonus, -30, 40)
      && int(body.attack.dice, 0, 20) && int(body.attack.sides, 0, 100) && (body.attack.dice === 0 || body.attack.sides >= 2) && int(body.attack.damageBonus, -30, 100), 'Podaj parametry ataku potwora.');
    requireValue(body.attack.type == null || typeof body.attack.type === 'string' && body.attack.type.length <= 40, 'Podaj typ obrażeń.');
    attack = { ...body.attack, type: body.attack.type || 'wg opisu potwora', ability: null, light: false };
  }
  requireValue(attack, 'Wybierz dostępną broń.');
  requireValue(actor.summon?.kind !== 'familiar' || body.reactionAttack, 'Chowaniec nie atakuje sam. Pozwala na to rozkaz właściciela z odpowiednią inwokacją.');
  attack = companionAttack(actor, attack);
  const reaction = body.reactionAttack;
  let attackRange = body.attackRange;
  if (catalogAttack) {
    requireValue(slot === 'action' || reaction, 'Atak z karty potwora wymaga akcji.');
    if (attack.chooseRange) requireValue(['melee', 'ranged'].includes(attackRange), 'Wybierz atak wręcz lub dystansowy.');
    else attackRange = attack.melee ? 'melee' : 'ranged';
  }
  attack = selectMastery(actor, attack, body.mastery);
  if (body.ability === 'str') {
    requireValue(attack.finesse && attack.strengthBonus != null, 'Ta broń nie pozwala wybrać Siły.');
    attack = { ...attack, ability: 'str', bonus: attack.strengthBonus, damageBonus: attack.strengthDamageBonus, lightDamageBonus: attack.strengthLightDamageBonus };
  }
  const poleStrike = body.poleStrike === true;
  if (poleStrike) {
    requireValue(slot === 'bonus' && !actor.bonus && attack.poleStrike && attackRange !== 'ranged' && !hasTimedModifier(actor, 'slow'), 'Pole Strike wymaga akcji dodatkowej i kostura, włóczni albo ciężkiej broni o zwiększonym zasięgu.');
    requireValue(actor.action === 'Atak' && actor.usedWeapons.some(id => actor.attacks.some(a => a.id === id && a.poleStrike)), 'Pole Strike wykonujesz po ataku taką bronią w akcji Atak.');
    attack = { ...attack, name: `${attack.name} (Pole Strike)`, dice: 1, sides: 4, type: 'obuchowe' };
  }
  const nickExtra = slot === 'action' && actor.action === 'Atak' && !body.useHaste && body.useNick !== false && attack.nick && canMakeLightAttack(actor, attack);
  const monkBonus = slot === 'bonus' && actor.monkBonusAttacksLeft > 0;
  if (slot === 'bonus' && !monkBonus && !poleStrike || nickExtra) attack = { ...attack, damageBonus: attack.lightDamageBonus ??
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
    // The reaction that allows this attack has checked its trigger and conditions.
    requireValue(reaction, 'Atak reakcyjny wymaga wyzwalacza rozpoznanego przez aplikację.');
    if (reaction.slot) actor.reaction = reaction.reason;
  } else if (poleStrike) {
    actor.bonus = 'Pole Strike';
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
  let disadvantage = Boolean(master.disadvantage || conditionModifiers.disadvantage || spellDisadvantage(actor, attack.ability) || attack.disadvantage || bondAdvantage(target, actor) || dodgeAttackDisadvantage(target, actor) || target.attackDisadvantage || body.disadvantage || lionDisadvantage(b, actor, target) || actor.mockery);
  endProtectiveSpell(db, actor, 'sanctuary');
  recordAttackRoll(b, actor, target, body, log); endSpeciesHide(db, actor);
  let advantage = Boolean(master.advantage || studiedAdvantage(actor, target) || actor.id === current.id && actor.moonlightStepAdvantage || conditionModifiers.advantage || body.advantage || hasSpellCondition(target, 'guiding-bolt') || hasSpellCondition(target, 'paralyzed') || bondAdvantage(actor, target) || vowAttackAdvantage(actor, target) || barbarianAttackAdvantage(actor, target, attack.ability) || wolfAttackAdvantage(b, actor, target));
  if (body.brutal) { requireValue(actor.rageProfile?.brutalDice && actor.recklessActive && attack.ability === 'str' && actor.id === current.id && !actor.brutalStrikeUsed && advantage && !disadvantage, 'Brutal Strike wymaga Reckless Attack, ataku STR z ułatwieniem, bez utrudnienia; raz na turę.'); advantage = false; actor.brutalStrikeUsed = true; }
  const melee = attackRange === 'melee' || attackRange !== 'ranged' && attack.melee === true;
  const prepared = beforeD20({ kind: 'attack', f: actor, target, melee, title: `${actor.name} atakuje: ${target.name} (${attack.name}) — przed rzutem` }, advantage, disadvantage);
  ({ advantage, disadvantage } = prepared);
  body = throwDice(actor, body, prepared);
  requireValue(int(body.roll, 1, 20) && (disadvantage === advantage || int(body.roll2, 1, 20)), 'Podaj wynik k20; przy ułatwieniu lub utrudnieniu podaj dwie kości.');
  const first = speciesD20(actor, body.roll, body.halflingRoll), second = speciesD20(actor, body.roll2, body.halflingRoll2);
  const roll = disadvantage === advantage ? first : disadvantage ? Math.min(first, second) : Math.max(first, second);
  actor.mockery = null;
  if (actor.id === current.id) actor.moonlightStepAdvantage = false;
  consumeSpellAttack(actor);
  consumeMasteryAttack(actor, target);
  target.spellConditions = (target.spellConditions ?? []).filter(e => e.kind !== 'guiding-bolt');
  const sundering = target.brutalEffects?.find(e => e.kind === 'sundering' && e.sourceId !== actor.id);
  afterDice(actor, body, prepared);
  const attackModifier = timedRollModifier(actor, body) + (sundering ? 5 : 0) + prepared.bonus;
  if (sundering) target.brutalEffects = target.brutalEffects.filter(e => e !== sundering);
  const critThreshold = attack.id === 'unarmed' || !attack.id?.startsWith('beast:') ? actor.fighter?.criticalThreshold ?? 20 : 20;
  const naturalCritical = roll >= critThreshold;
  const hit = roll !== 1 && (naturalCritical || roll + attack.bonus + attackModifier - exhaustionPenalty(actor) >= armorAgainst(target, { melee }));
  const missMessage = `${actor.name} → ${target.name}: ${roll} + ${attack.bonus}: pudło.`;
  const frenzy = hit ? frenzyDice(b, actor, attack.ability) : 0;
  if (frenzy) actor.frenzyUsed = true;
  const divineFury = hit && actor.rageProfile?.zealot && actor.rage && !actor.divineFuryUsed && actor.id === current.id;
  if (divineFury) actor.divineFuryUsed = true;
  const attackPending = { epicOverwhelming: actor.epicOffense && roll === 20, brutal: body.brutal === true, divineFury: Boolean(divineFury), hit: { melee, within5Feet: body.within5Feet === true }, sizeModifier: weaponSizeModifier(actor) && (attack.id === 'unarmed' || actor.characterId && !attack.id.startsWith('beast:') || body.sizeWeaponConfirmed === true) ? weaponSizeModifier(actor) : 0, kind: 'damage', actorId: actor.id, targetId: target.id, attack, frenzyDice: frenzy, critical: naturalCritical || conditionModifiers.criticalOnHit, attackTotal: roll + attack.bonus + attackModifier - exhaustionPenalty(actor) };
  const sneakTurn = `${b.round}:${current.id}`;
  if (actor.sneakAttackDice && actor.sneakAttackTurn !== sneakTurn && (attack.finesse || attack.melee === false)) {
    const withAdvantage = advantage && !disadvantage;
    const allyIds = advantage === disadvantage ? b.fighters.filter(ally => ally.id !== actor.id && ally.id !== target.id &&
      isParty(ally) && activeMember(db, b.sessionId, ally) && ally.hp > 0 && !isIncapacitated(ally)).map(ally => ally.id) : [];
    if (withAdvantage || allyIds.length) attackPending.sneakAttack = { dice: actor.sneakAttackDice, withAdvantage, allyIds };
  }
  b.lastRoll = { kind: 'attack', actorId: actor.id, targetId: target.id, natural: roll, total: attackPending.attackTotal, dc: armorAgainst(target, { melee }), hit, critThreshold, melee, ...(context() && conditionModifiers.criticalOnHit && { criticalOnHit: true }), ...(reaction?.opportunity && { opportunity: true }), pending: attackPending, missMessage, ...(!hit && { graze: grazeOffer(actor, attack, attackPending.hit.melee) }) };
  studiedResult(b, actor, target, hit);
  if (hit) b.pending = attackPending;
  emit(b, { type: 'attack' });
  }
}

// The dice rolled after a hit, with everything that adds to them.
export function rollDamage({ db, b, body, current, actor }) {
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
    const dice = (fighterClassLevel(actor, 'Cleric') >= 14 ? 2 : 1) * (p.critical ? 2 : 1);
    requireValue(profile?.strikes === 'strike' && actor.id === current.id && !actor.divineStrikeUsed &&
      p.attack.id !== 'unarmed' && !p.attack.id.startsWith('beast:') && ['Necrotic', 'Radiant'].includes(body.divineStrikeType) &&
      validDice(body.divineStrikeRolls, dice, 8), 'Divine Strike wymaga trafienia bronią we własnej turze, właściwych kości i typu obrażeń.');
    actor.divineStrikeUsed = true;
    extraDamage.push({ amount: body.divineStrikeRolls.reduce((sum, roll) => sum + roll, 0), type: body.divineStrikeType });
  }
  const druidLevel = fighterClassLevel(actor, 'Druid');
  if (body.primalStrikeRolls != null) {
    const caster = actor.characterId && casterData(db, actor.characterId);
    const dice = (druidLevel >= 15 ? 2 : 1) * (p.critical ? 2 : 1);
    requireValue(isDruid(caster?.character) && druidLevel >= 7 && caster.stats.spells.choices.elementalFury === 'strike' &&
      actor.id === current.id && !actor.primalStrikeUsed && p.attack.id !== 'unarmed' &&
      (!p.attack.id.startsWith('beast:') || actor.wildShape) && ['Cold', 'Fire', 'Lightning', 'Thunder'].includes(body.primalStrikeType) &&
      validDice(body.primalStrikeRolls, dice, 8), 'Primal Strike wymaga trafienia bronią lub w Wild Shape w swojej turze oraz poprawnych kości.');
    actor.primalStrikeUsed = true;
    extraDamage.push({ amount: body.primalStrikeRolls.reduce((sum, roll) => sum + roll, 0), type: body.primalStrikeType });
  }
  let attackType = p.attack.type;
  if (body.lunarRadiance === true || body.improvedLunarRolls != null) {
    const character = actor.characterId && characterById(db, actor.characterId);
    requireValue(isMoonDruid(character) && druidLevel >= 6 && actor.wildShape && p.attack.id.startsWith('beast:'),
      'Lunar Radiance wymaga druida Circle of the Moon w Wild Shape.');
    if (body.lunarRadiance === true) attackType = 'Radiant';
    if (body.improvedLunarRolls != null) {
      const turn = `${b.round}:${current.id}`;
      requireValue(druidLevel >= 14 && actor.improvedLunarTurn !== turn && validDice(body.improvedLunarRolls, p.critical ? 4 : 2, 10),
        'Improved Lunar Radiance wymaga 14. poziomu i działa raz na turę.');
      actor.improvedLunarTurn = turn;
      extraDamage.push({ amount: body.improvedLunarRolls.reduce((sum, roll) => sum + roll, 0), type: 'Radiant' });
    }
  }
  // Dice added by reactions and maneuvers; a critical hit doubles them.
  for (const bonus of p.bonusDice ?? []) {
    const values = body.bonusDice?.[bonus.id], number = bonus.count * (p.critical ? 2 : 1);
    requireValue(validDice(values, number, bonus.sides), `${bonus.label}: podaj ${number}k${bonus.sides}.`);
    extraDamage.push({ amount: values.reduce((sum, roll) => sum + roll, 0), type: bonus.type ?? attackType });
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
  const damageParts = damage(db, target, Math.max(0, amount + (p.epicOverwhelming ? actor.epicOffenseScore ?? 0 : 0)), p.critical, attackType, false, extraDamage, { ...weaponDamageContext(actor, p.attack), guard: p.guard, cause: { attack: true, melee: p.hit?.melee === true, sourceId: actor.id } });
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
}

export function graze({ db, b, body, canControl, activeMember }) {
  const offer = openGraze(b), source = b.fighters.find(f => f.id === b.lastRoll?.actorId);
  requireValue(offer && canControl(source) && activeMember(db, b.sessionId, source), 'Graze można zastosować tylko zaraz po własnym nietrafionym ataku opanowaną bronią.');
  const target = b.fighters.find(f => f.id === b.lastRoll.targetId);
  spare(b, target, body, offer.melee);
  damage(db, target, offer.amount, false, offer.attack.type, false, null, { ...weaponDamageContext(source, offer.attack), cause: { attack: true, melee: offer.melee === true, graze: true, sourceId: source.id } });
  b.lastRoll = null;
  log(b, `${source.name} → ${target.name}: Graze zadaje ${target.lastDamage.amount} obrażeń mimo pudła.`);
}
