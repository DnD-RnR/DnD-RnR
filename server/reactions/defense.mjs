import { canSeeConditionTarget } from '../../shared/conditions.mjs';
import { activeInspiration } from '../bard.mjs';
import { changeRoll, changeNatural, forceResult, raiseArmor, reactionAttack } from './attacks.mjs';
import { castable, castSlots, spendSlot } from './casting.mjs';
import { ask, context } from './flow.mjs';
import { sees, within } from './facts.mjs';
import { addMark } from './marks.mjs';
import { rollFor, select } from './questions.mjs';
import { isParty } from '../../shared/sides.mjs';
import { allies, bardicDice, canReact, hasFeat, holdsFinesse, mod, pool, react, resources, spendBardic, spendPool } from './world.mjs';
import { define } from './window.mjs';

// Reactions to an attack that hits, before anybody rolls damage. Everything that
// can turn the hit into a miss is shown in one window.
const say = text => { const { b, log } = context(); log(b, text); };
const outcome = event => event.r.hit ? 'atak nadal trafia' : 'atak chybia';

define({
  id: 'shield', rule: 'R02', name: 'Shield', on: 'attack-hit', order: 20,
  offer(f, event) {
    const spell = event.target === f && !f.shieldAC && castable(f, 'shield');
    return spell ? { ...spell, gain: { flat: 5 }, text: '+5 KP do początku twojej następnej tury, także przeciw temu atakowi.' } : null;
  },
  use(f, event, values) {
    if (!shielded(f, values)) return;
    raiseArmor(event.r, 5);
    say(`${f.name}: Shield${isParty(f) ? `, KP ${event.r.dc}` : ''} — ${outcome(event)}.`);
  },
});
export function shielded(f, values) {
  const cast = castable(f, 'shield').cast(values);
  if (cast) Object.assign(f, { shieldAC: 5, shieldLevel: cast.level, ac: f.ac + 5 });
  return cast;
}

define({
  id: 'defensive-duelist', rule: 'R26', name: 'Defensive Duelist', on: 'attack-hit', order: 20,
  offer(f, event) {
    if (event.target !== f || !event.melee || !canReact(f) || !hasFeat(f, 'Defensive Duelist') || !holdsFinesse(f)) return null;
    return { gain: { flat: f.proficiency }, text: `+${f.proficiency} KP przeciw atakom wręcz do początku twojej następnej tury.` };
  },
  use(f, event) {
    react(f, 'Defensive Duelist');
    addMark(context().b, f, { kind: 'armor', ownerId: f.id, ac: f.proficiency, meleeOnly: true, name: 'Defensive Duelist' });
    raiseArmor(event.r, f.proficiency);
    say(`${f.name}: Defensive Duelist +${f.proficiency} KP — ${outcome(event)}.`);
  },
});

// The die belongs to the one who was inspired, and so does the decision.
const valorDie = f => {
  const inspiration = f.characterId && activeInspiration(resources(f));
  return inspiration?.combat ? inspiration.die : null;
};
define({
  id: 'combat-inspiration-defense', rule: 'R70', name: 'Combat Inspiration: obrona', on: 'attack-hit', order: 20,
  offer(f, event) {
    const die = event.target === f && canReact(f) && valorDie(f);
    return die ? { gain: { count: 1, sides: die }, cost: `reakcja, kość inspiracji k${die}`, price: 1.5, text: `+k${die} KP przeciw temu atakowi. Kość przepada także wtedy, gdy atak nadal trafia.` } : null;
  },
  use(f, event) {
    const rolled = rollFor(f, `${f.name}: Combat Inspiration`, 1, valorDie(f));
    react(f, 'Combat Inspiration');
    resources(f, state => { delete state.bardicInspiration; });
    raiseArmor(event.r, rolled);
    say(`${f.name}: Combat Inspiration +${rolled} KP — ${outcome(event)}.`);
  },
}, {
  id: 'combat-inspiration-offense', rule: 'R70', name: 'Combat Inspiration: atak', on: 'attack-struck', order: 10,
  offer(f, event) {
    const die = event.attacker === f && valorDie(f);
    return die ? { useful: true, cost: `kość inspiracji k${die}, bez reakcji`, price: 1, text: `+k${die} do obrażeń tego trafienia.` } : null;
  },
  use(f) {
    const p = context().b.pending, die = valorDie(f);
    resources(f, state => { delete state.bardicInspiration; });
    addDamageDie(p, { id: 'combat-inspiration', label: 'Combat Inspiration', count: 1, sides: die });
    say(`${f.name}: Combat Inspiration, +k${die} do obrażeń.`);
  },
});
// A die added to the damage of the hit: weapons ask for it with the other dice,
// a spell gets one more component of its own type.
export function addDamageDie(p, extra) {
  if (p.kind === 'damage') { p.bonusDice = [...(p.bonusDice ?? []), extra]; return; }
  const { spec } = p, main = { dice: spec.dice, sides: spec.sides, type: spec.type };
  spec.components = [...(spec.components ?? [main]), { dice: extra.count, sides: extra.sides, type: extra.type ?? (spec.components?.[0] ?? main).type }];
}

define({
  id: 'glorious-defense', rule: 'R41', name: 'Glorious Defense', on: 'attack-hit', order: 20,
  offer(f, event) {
    const uses = canReact(f) && pool(f, 'glorious-defense'), bonus = Math.max(1, mod(f, 'cha'));
    if (!uses?.remaining || event.attacker === f || !canSeeConditionTarget(f, event.target)) return null;
    return { gain: { flat: bonus }, useful: allies(f, event.target), cost: `reakcja, 1 z ${uses.remaining} użyć`, price: 1.4, facts: [within(f, event.target, 10), sees(f, event.target)],
      text: `+${bonus} KP ${event.target === f ? '' : `(${event.target.name}) `}przeciw temu atakowi. Po pudle możesz zaatakować napastnika bronią.` };
  },
  use(f, event) {
    const bonus = Math.max(1, mod(f, 'cha')), { attacker } = event;
    spendPool(f, 'glorious-defense');
    react(f, 'Glorious Defense');
    raiseArmor(event.r, bonus);
    say(`${f.name}: Glorious Defense +${bonus} KP — ${outcome(event)}.`);
    if (event.r.hit) return;
    const armed = context().engine.attacksOf(f).filter(isWeapon);
    if (!armed.length) return;
    const { option } = ask({ kind: 'choice', to: f.id, about: 'counter', title: `Glorious Defense: atak przeciw ${attacker.name}`, pass: true,
      options: [{ id: 'counter', name: 'Atak bronią', cost: 'w ramach tej samej reakcji', text: `${attacker.name} musi być w zasięgu wybranej broni.` }] });
    if (option) reactionAttack(f, attacker, { title: 'Glorious Defense', reason: 'Glorious Defense', only: isWeapon, slot: false });
  },
});
export const isWeapon = attack => attack.id !== 'unarmed' && !attack.id?.startsWith('beast:');

// Without a use left, a slot of level 2 or higher brings it back at once.
define({
  id: 'illusory-self', rule: 'R36', name: 'Illusory Self', on: 'attack-hit', order: 20,
  offer(f, event) {
    const uses = event.target === f && canReact(f) && pool(f, 'illusory-self');
    if (!uses) return null;
    const slots = uses.remaining ? [] : higherSlots(f, 2);
    if (!uses.remaining && !slots.length) return null;
    return { useful: true, chance: 1, cost: uses.remaining ? 'reakcja, jedyne użycie do odpoczynku' : 'reakcja i miejsce na czar odnawiające zdolność', price: uses.remaining ? 1.6 : 1 + slots[0].level,
      fields: slots.length ? [select('payment', 'Odnów zdolność', slots)] : [], text: 'Atak automatycznie chybia, także przy trafieniu krytycznym.' };
  },
  use(f, event, values) {
    if (!pool(f, 'illusory-self').remaining) { spendSlot(f, values.payment); spendPool(f, 'illusory-self', -1); }
    spendPool(f, 'illusory-self');
    react(f, 'Illusory Self');
    forceResult(event.r, false);
    say(`${f.name}: Illusory Self — atak chybia.`);
  },
});
// Slots spent without casting: they do not count as the one slot of a turn.
export function higherSlots(f, least) {
  return castSlots(f).filter(slot => slot.level >= least && slot.remaining > 0).map(slot => ({ value: `${slot.source}:${slot.level}`, level: slot.level, label: `miejsce ${slot.level}. kręgu (zostało ${slot.remaining})` }));
}

define({
  id: 'cutting-words', rule: 'R15', name: 'Cutting Words', on: 'attack-hit', order: 20,
  offer(f, event) {
    const { attacker, r } = event, { die, remaining } = bardicDice(f);
    if (attacker === f || !f.bard?.cuttingWords || !remaining || !canReact(f) || !canSeeConditionTarget(f, attacker)) return null;
    return { gain: { count: 1, sides: die }, useful: !allies(f, attacker), cost: `reakcja, 1 z ${remaining} Bardic Inspiration`, price: 1.5, facts: cuttingFacts(f, attacker),
      text: `−k${die} od wyniku ataku (${r.total}).` };
  },
  use(f, event) {
    const rolled = rollFor(f, `${f.name}: Cutting Words`, 1, bardicDice(f).die);
    spendBardic(f);
    react(f, 'Cutting Words');
    changeRoll(event.r, event.r.total - rolled);
    say(`${f.name}: Cutting Words −${rolled} — ${outcome(event)}.`);
  },
});
export const cuttingFacts = (f, source) => [within(f, source, 60), sees(f, source)];

define({
  id: 'moment-of-prescience-hit', rule: 'R51', name: 'Moment of Prescience', on: 'attack-hit', order: 20,
  offer(f, event) {
    const spell = event.target === f && event.r.forced !== true && castable(f, 'moment-of-prescience');
    return spell ? { ...spell, useful: true, chance: 1, text: 'Kość ataku pokazuje 1, więc atak chybia.' } : null;
  },
  use(f, event, values) {
    if (!castable(f, 'moment-of-prescience').cast(values)) return;
    changeNatural(event.r, 1);
    say(`${f.name}: Moment of Prescience — kość ataku zmieniona na 1.`);
  },
});
