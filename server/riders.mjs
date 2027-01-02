import { classLevel, subclassLevel } from '../shared/class-levels.mjs';
import { timedSize } from '../shared/timed-effects.mjs';
import { check } from '../shared/errors.mjs';
import { characterById } from './characters.mjs';
import { persistConditionState } from './conditions.mjs';
import { validDice } from './cleric.mjs';
import { askSave } from './reactions/d20.mjs';
import { noGuard } from './reactions/damage.mjs';
import { onDamageDone } from './reactions/events.mjs';
import { context } from './reactions/flow.mjs';
import { addMark } from './reactions/marks.mjs';
import { alive, byId } from './reactions/world.mjs';
import { casterData, resourceState, saveResources } from './spell-resources.mjs';

// What the attacker may add to a hit: more damage, another type of it, a saving
// throw or a condition. One description serves every class. The offer travels with
// the hit ("riders" of the pending damage), the form shows it next to the dice, and
// rollDamage applies what was chosen.
//
// "offer" returns null or { text, dice: [count, sides], types, uses }; a critical hit
// doubles the dice. "once" is the mark that keeps a limit: one that a new turn of the
// attacker clears, or the turn of anybody when it starts with "turn:".
// "pay" takes the cost, "after" happens once the damage is dealt and needs the
// engine of reactions, because somebody has to roll.
const ownTurn = ({ b, actor }) => b.fighters[b.turn].id === actor.id;
const weapon = ({ p }) => p.attack.id !== 'unarmed' && !p.attack.id?.startsWith('beast:');
const beast = ({ actor, p }) => Boolean(actor.wildShape) && p.attack.id?.startsWith('beast:');
const level = (ctx, name) => classLevel(ctx.character, name);
const types = entries => Object.entries(entries).map(([value, label]) => ({ value, label }));
function sizeOf(b, target) {
  return ((target.characterId || target.form ? timedSize(target) : b.monsterStatBlocks?.[target.monsterStatBlockId]?.size ?? target.size) ?? '').toLowerCase();
}
const resources = ({ db, actor }, change) => { const state = resourceState(db, actor.characterId); change(state); saveResources(db, actor.characterId, state); };

const riders = {
  'divine-strike': { label: 'Divine Strike', once: 'divineStrikeUsed', offer(ctx) {
    if (level(ctx, 'Cleric') < 7 || !ownTurn(ctx) || !weapon(ctx) || ctx.sheet().stats.spells.choices.blessedStrikes !== 'strike') return null;
    return { text: 'Raz w swojej turze, trafienie bronią.', dice: [level(ctx, 'Cleric') >= 14 ? 2 : 1, 8], types: types({ Radiant: 'Promieniste', Necrotic: 'Nekrotyczne' }) };
  } },
  'primal-strike': { label: 'Primal Strike', once: 'primalStrikeUsed', offer(ctx) {
    if (level(ctx, 'Druid') < 7 || !ownTurn(ctx) || !weapon(ctx) && !beast(ctx) || ctx.sheet().stats.spells.choices.elementalFury !== 'strike') return null;
    return { text: 'Raz w swojej turze, trafienie bronią albo atakiem bestii w Wild Shape.', dice: [level(ctx, 'Druid') >= 15 ? 2 : 1, 8], types: types({ Cold: 'Zimno', Fire: 'Ogień', Lightning: 'Błyskawice', Thunder: 'Grom' }) };
  } },
  'lunar-radiance': { label: 'Lunar Radiance', offer: ctx => level(ctx, 'Druid') >= 6 && beast(ctx) && subclassLevel(ctx.sheet().character, 'Circle of the Moon') >= 6
    ? { text: `Cały atak zadaje obrażenia promieniste zamiast: ${ctx.p.attack.type}.`, damageType: 'Radiant' } : null },
  'improved-lunar-radiance': { label: 'Improved Lunar Radiance', once: 'turn:improvedLunarTurn', offer: ctx => level(ctx, 'Druid') >= 14 && beast(ctx) && subclassLevel(ctx.sheet().character, 'Circle of the Moon') >= 14
    ? { text: 'Raz na turę, trafienie atakiem bestii.', dice: [2, 10], type: 'Radiant' } : null },
  'eldritch-smite': { label: 'Eldritch Smite', once: 'turn:eldritchSmiteTurn', offer(ctx) {
    if (level(ctx, 'Warlock') < 5 || !ctx.p.attack.pact || !ctx.sheet().stats.traits?.invocations?.includes('eldritch-smite')) return null;
    const slot = ctx.sheet().slots.find(slot => slot.source === 'pact' && slot.remaining > 0), size = sizeOf(ctx.b, ctx.target);
    return slot ? { text: `Raz na turę, za miejsce Magii Paktu ${slot.level}. kręgu.${size === 'gargantuan' ? '' : ` Cel${size ? '' : ', jeśli ma rozmiar najwyżej Huge,'} upada (Prone).`}`, uses: `Magia Paktu: ${slot.remaining}/${slot.total}`, dice: [1 + slot.level, 8], type: 'Force',
      ...(size !== 'gargantuan' && { option: 'Powal cel (Prone)' }) } : null;
  }, pay: ctx => resources(ctx, state => { state.pactSpent = (state.pactSpent ?? 0) + 1; }),
  apply({ db, target, option }) { if (option && target.hp > 0) { target.prone = true; persistConditionState(db, target); return 'Prone'; } } },
  'stunning-strike': { label: 'Stunning Strike', once: 'turn:stunningStrikeTurn', offer(ctx) {
    if (level(ctx, 'Monk') < 5 || ctx.actor.wildShape || !ctx.actor.monkFocus || ctx.p.attack.id !== 'unarmed' && !ctx.p.attack.monk || !ctx.b.reactionsEnabled) return null;
    return { text: `Raz na turę, za 1 punkt skupienia. Cel wykonuje rzut obronny CON przeciw ST ${focusDc(ctx.actor)}. Porażka: Stunned do początku twojej następnej tury. Sukces: połowa szybkości, a następny atak przeciw celowi ma ułatwienie.`, uses: `Punkty skupienia: ${ctx.actor.monkFocus}/${ctx.actor.monkFocusMax}` };
  }, pay(ctx) { resources(ctx, state => { state.monkFocusSpent = (state.monkFocusSpent ?? 0) + 1; }); ctx.actor.monkFocus--; },
  after({ b, f, target }) {
    const { success } = askSave(target, 'con', focusDc(f), { title: 'Stunning Strike', condition: 'stunned', casterId: f.id }), mark = { ownerId: f.id, sourceId: f.id, name: 'Stunning Strike' };
    if (!success) { addMark(b, target, { ...mark, kind: 'condition', condition: 'stunned' }); return 'Stunned do początku następnej tury atakującego'; }
    addMark(b, target, { ...mark, kind: 'half-speed' });
    addMark(b, target, { ...mark, kind: 'open-to-attack' });
    return 'połowa szybkości i ułatwienie następnego ataku przeciw celowi';
  } },
};
const focusDc = f => 8 + f.proficiency + (f.attackAbilityModifiers?.wis ?? 0);

const used = (b, actor, once) => once?.startsWith('turn:') ? actor[once.slice(5)] === `${b.round}:${b.fighters[b.turn].id}` : Boolean(once && actor[once]);
function contextOf(db, b, p) {
  const actor = b.fighters.find(f => f.id === p.actorId), target = b.fighters.find(f => f.id === p.targetId);
  let data;
  return { db, b, p, actor, target, character: actor?.characterId ? characterById(db, actor.characterId) : null, sheet: () => data ??= casterData(db, actor.characterId) };
}
export function offerRiders(db, b, p) {
  const ctx = contextOf(db, b, p);
  if (!ctx.actor?.characterId || ctx.actor.form) return [];
  return Object.entries(riders).flatMap(([id, rider]) => {
    const offer = !used(b, ctx.actor, rider.once) && rider.offer(ctx);
    return offer ? [{ id, label: rider.label, ...offer }] : [];
  });
}
// Dice that every hit of the character has, without asking.
export function passiveDice(actor, p) {
  const list = [];
  if (actor.radiantStrikes && p.attack.melee && !actor.wildShape && !p.attack.id?.startsWith('beast:')) list.push({ id: 'radiant-strikes', label: 'Radiant Strikes', count: 1, sides: 8, type: 'promieniste' });
  return list;
}

// Applies the chosen ones. Returns the additional damage and the type of the attack.
export function applyRiders(db, b, p, chosen) {
  const ids = Object.keys(chosen ?? {}).filter(id => chosen[id]), ctx = contextOf(db, b, p), parts = [], later = [];
  let attackType = p.attack.type;
  for (const id of ids) {
    const rider = Object.hasOwn(riders, id) && riders[id], answer = chosen[id], offer = rider && ctx.actor?.characterId && !ctx.actor.form && !used(b, ctx.actor, rider.once) ? rider.offer(ctx) : null;
    check(offer, `${rider?.label ?? 'Dodatek do trafienia'}: to trafienie nie spełnia warunków albo zdolność wykorzystano już w tej turze.`);
    if (offer.dice) {
      const count = offer.dice[0] * (p.critical ? 2 : 1), type = offer.types ? answer.type : offer.type;
      check(validDice(answer.rolls, count, offer.dice[1]), `${rider.label}: podaj ${count}k${offer.dice[1]}.`);
      check(!offer.types || offer.types.some(entry => entry.value === type), `${rider.label}: wybierz typ obrażeń.`);
      parts.push({ amount: answer.rolls.reduce((sum, roll) => sum + roll, 0), type });
    }
    if (offer.damageType) attackType = offer.damageType;
    rider.pay?.(ctx);
    if (rider.once?.startsWith('turn:')) ctx.actor[rider.once.slice(5)] = `${b.round}:${b.fighters[b.turn].id}`;
    else if (rider.once) ctx.actor[rider.once] = true;
    if (rider.apply) later.push({ rider, answer });
    if (rider.after) { p.guard ??= noGuard(); p.guard.after.push({ kind: 'rider', id, ownerId: ctx.actor.id }); }
  }
  return { parts, attackType, labels: ids.map(id => riders[id].label),
    finish: log => { for (const { rider, answer } of later) { const note = rider.apply({ ...ctx, option: answer.option === true }); if (note) log(b, `${ctx.target.name}: ${rider.label} — ${note}.`); } } };
}
onDamageDone('rider', ({ id, ownerId }, note) => {
  const { b, log } = context(), f = byId(ownerId), target = byId(note.targetId);
  if (!f || !alive(target)) return;
  log(b, `${target.name}: ${riders[id].label} — ${riders[id].after({ b, f, target })}.`);
});

// Requests of pages opened before the offers existed.
export function ridersFrom(body) {
  const chosen = { ...body.riders };
  if (body.divineStrikeRolls != null) chosen['divine-strike'] = { rolls: body.divineStrikeRolls, type: body.divineStrikeType };
  if (body.primalStrikeRolls != null) chosen['primal-strike'] = { rolls: body.primalStrikeRolls, type: body.primalStrikeType };
  if (body.lunarRadiance === true) chosen['lunar-radiance'] = {};
  if (body.improvedLunarRolls != null) chosen['improved-lunar-radiance'] = { rolls: body.improvedLunarRolls };
  return chosen;
}
