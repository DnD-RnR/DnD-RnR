import { classLevel } from '../../shared/class-levels.mjs';
import { canSeeConditionTarget } from '../../shared/conditions.mjs';
import { martialArtsDie } from '../attack-sequences.mjs';
import { spendPsi } from '../psi-warrior.mjs';
import { averageDice } from './chance.mjs';
import { castable, castSlots, spendSlot } from './casting.mjs';
import { damageMark, describe, helps, lossOf, noGuard, settleProtectors, wardOf } from './damage.mjs';
import { cuttingFacts, higherSlots } from './defense.mjs';
import { onDamageDone } from './events.mjs';
import { ask, causedBy, context } from './flow.mjs';
import { confirmed, sees, within } from './facts.mjs';
import { askSave } from './d20.mjs';
import { dice, rollFor, select, tick } from './questions.mjs';
import { alive, allies, bardicDice, byId, canReact, held, holdsShield, isClass, mod, pool, react, resources, sheet, spellDc, spendBardic, spendPool } from './world.mjs';
import { addDebt, spendSphere, spheresOf } from './effects.mjs';
import { addMark, untilTurnEnds } from './marks.mjs';
import { maneuverDice } from './superiority.mjs';
import { define, giveBackReaction } from './window.mjs';

// Reactions that lower damage. The first group is chosen after a certain hit,
// while the dice are still unknown; the second when the amounts are known.
const say = text => { const { b, log } = context(); log(b, text); };
// What was chosen waits with the hit until its damage is rolled.
export const guardOf = () => { const p = context().b.pending; return p.guard ??= noGuard(); };
const physical = ['obuchowe', 'kłute', 'cięte'];

define({
  id: 'uncanny-dodge', rule: 'R06', name: 'Uncanny Dodge', on: 'attack-struck', order: 40,
  offer(f, event) {
    if (event.target !== f || !canReact(f) || !isClass(f, 'Rogue', 5) || !canSeeConditionTarget(f, event.attacker)) return null;
    return { useful: !guardOf().halve, facts: [sees(f, event.attacker)], text: 'Połowa obrażeń tego ataku.' };
  },
  use(f, event) {
    react(f, 'Uncanny Dodge');
    guardOf().halve = true;
    say(`${f.name}: Uncanny Dodge — połowa obrażeń ataku: ${event.attacker.name}.`);
  },
});

const attackTypes = p => p.kind === 'damage' ? [p.attack.type, p.attack.extraDamage?.type] : (p.spec.components ?? [p.spec]).map(part => part.type);
define({
  id: 'deflect-attacks', rule: 'R07', name: 'Deflect Attacks', on: 'attack-struck', order: 40,
  offer(f, event) {
    if (event.target !== f || !canReact(f) || !isClass(f, 'Monk', 3)) return null;
    const energy = isClass(f, 'Monk', 13);
    if (!energy && !damageTypes(attackTypes(context().b.pending)).some(type => physical.includes(type))) return null;
    const bonus = mod(f, 'dex') + classLevel(sheet(f).character, 'Monk');
    return { useful: true, text: `Obrażenia mniejsze o k10 + ${bonus}. Gdy spadną do 0, za punkt Focus możesz przekierować atak.` };
  },
  use(f, event) {
    const rolled = rollFor(f, `${f.name}: Deflect Attacks`, 1, 10), reduction = rolled + mod(f, 'dex') + classLevel(sheet(f).character, 'Monk'), guard = guardOf();
    react(f, 'Deflect Attacks');
    guard.reduction += reduction;
    guard.after.push({ kind: 'deflect', ownerId: f.id, melee: event.melee });
    say(`${f.name}: Deflect Attacks, redukcja ${reduction}.`);
  },
});
const damageTypes = types => types.filter(Boolean).map(damageMark);
// The redirected type is the main one of the attack: the largest amount before
// the reduction, and the type of the weapon when they are equal.
onDamageDone('deflect', (entry, note) => {
  const { b, damage } = context(), f = byId(entry.ownerId);
  if (note.amount > 0 || !alive(f) || !(resources(f).monkFocusSpent < f.monkFocusMax || !resources(f).monkFocusSpent && f.monkFocusMax)) return;
  const feet = entry.melee ? 5 : 60, die = martialArtsDie(classLevel(sheet(f).character, 'Monk')), type = note.mainType;
  const targets = b.fighters.filter(t => t.id !== f.id && alive(t) && canSeeConditionTarget(f, t));
  if (!targets.length) return;
  const { option, values } = ask({ kind: 'choice', to: f.id, about: 'redirect', title: 'Deflect Attacks: obrażenia spadły do 0', pass: true, options: [{ id: 'redirect', name: 'Przekieruj atak', cost: '1 punkt Focus',
    text: `Cel do ${feet} stóp, bez całkowitej osłony: DEX przeciw ST ${8 + f.proficiency + mod(f, 'wis')} albo 2k${die} + ${mod(f, 'dex')} (${type}).`,
    fields: [select('target', 'Cel', targets.map(t => ({ value: t.id, label: t.name })), note.sourceId && targets.some(t => t.id === note.sourceId) ? note.sourceId : undefined)] }] });
  if (!option) return;
  const target = byId(values.target);
  if (!confirmed(f, [within(f, target, feet), sees(f, target), { text: `${target.name} nie ma całkowitej osłony przed: ${f.name}.` }], 'przekierowanie ataku')) return;
  resources(f, state => { state.monkFocusSpent = (state.monkFocusSpent ?? 0) + 1; });
  f.monkFocus = Math.max(0, f.monkFocus - 1);
  if (askSave(target, 'dex', 8 + f.proficiency + mod(f, 'wis'), { title: 'Deflect Attacks', casterId: f.id }).success) return;
  const amount = rollFor(f, 'Deflect Attacks: przekierowane obrażenia', 2, die) + mod(f, 'dex');
  causedBy(f.id, () => damage(target, amount, type));
  say(`${f.name}: przekierowany atak → ${target.name}, ${target.lastDamage.amount} obrażeń (${type}).`);
});

define({
  id: 'interception', rule: 'R11', name: 'Interception', on: 'attack-struck', order: 45,
  offer(f, event) {
    if (event.target === f || event.attacker === f || !canReact(f) || !sheet(f)?.styles.includes('interception') || !(holdsShield(f) || held(f).length) || !canSeeConditionTarget(f, event.attacker)) return null;
    return { useful: allies(f, event.target), facts: [within(f, event.target, 5), sees(f, event.attacker)], text: `Obrażenia (${event.target.name}) mniejsze o k10 + ${f.proficiency}.` };
  },
  // Chosen before the damage is known. The die is rolled when it is, see
  // settleProtectors: whoever proves needless gets the reaction back.
  use(f, event) {
    const guard = guardOf();
    react(f, 'Interception');
    guard.protectors = [...(guard.protectors ?? []), { id: f.id, bonus: f.proficiency }];
    say(`${f.name}: Interception → ${event.target.name}. Kość redukcji po rzucie na obrażenia.`);
  },
});
settleProtectors(({ id, bonus }, victim) => {
  const f = byId(id);
  if (!f) return;
  if (!lossOf(victim)) {
    giveBackReaction(f);
    say(`${f.name}: Interception — ${victim.f.name} i tak nie otrzymuje obrażeń, więc reakcja nie zostaje zużyta.`);
    return;
  }
  const reduction = rollFor(f, `${f.name}: Interception`, 1, 10) + bonus;
  victim.guard.reduction += reduction;
  say(`${f.name}: Interception → ${victim.f.name}, redukcja ${reduction}.`);
});

define({
  id: 'beguiling-defenses', rule: 'R40', name: 'Beguiling Defenses', on: 'attack-struck', order: 40,
  offer(f, event) {
    const uses = event.target === f && canReact(f) && pool(f, 'beguiling-defenses');
    if (!uses || !canSeeConditionTarget(f, event.attacker)) return null;
    const pact = uses.remaining ? [] : higherSlots(f, 1).filter(slot => slot.value.startsWith('pact:'));
    if (!uses.remaining && !pact.length) return null;
    return { useful: true, price: uses.remaining ? 1.6 : 1 + pact[0].level, cost: uses.remaining ? 'reakcja, jedyne użycie do długiego odpoczynku' : 'reakcja i miejsce Pact Magic odnawiające zdolność',
      facts: [sees(f, event.attacker)], fields: [tick('reflect', 'Odbij obrażenia psychiczne do atakującego', true)], text: `Połowa obrażeń. Atakujący rzuca na WIS przeciw ST ${spellDc(f, 'cha')}; przy porażce otrzymuje tyle obrażeń psychicznych, ile ty.` };
  },
  use(f, event, values) {
    if (!pool(f, 'beguiling-defenses').remaining) {
      spendSlot(f, castSlots(f).filter(slot => slot.source === 'pact').map(slot => `pact:${slot.level}`)[0]);
      spendPool(f, 'beguiling-defenses', -1);
    }
    spendPool(f, 'beguiling-defenses');
    react(f, 'Beguiling Defenses');
    const guard = guardOf();
    guard.halve = true;
    if (values.reflect) guard.after.push({ kind: 'beguiling', ownerId: f.id });
    say(`${f.name}: Beguiling Defenses — połowa obrażeń${values.reflect ? ' i odbicie' : ''}.`);
  },
});
onDamageDone('beguiling', (entry, note) => {
  const { damage } = context(), f = byId(entry.ownerId), attacker = byId(note.sourceId);
  if (!f || !alive(attacker) || note.amount <= 0) return;
  if (askSave(attacker, 'wis', spellDc(f, 'cha'), { title: 'Beguiling Defenses', casterId: f.id }).success) return;
  causedBy(f.id, () => damage(attacker, note.amount, 'psychiczne'));
  say(`${f.name}: Beguiling Defenses → ${attacker.name}, ${attacker.lastDamage.amount} obrażeń psychicznych.`);
});

// From here on the amounts are known. One option covers everybody hurt at once.
const half = guard => ({ resist: [...guard.resist, 'all'] });
const less = n => guard => ({ reduction: guard.reduction + n });
const victimField = victims => victims.length > 1 ? [select('target', 'Kogo chronisz', victims.map(victim => ({ value: victim.f.id, label: `${victim.f.name}: ${describe(victim)}` })))] : [];
const chosen = (event, values, victims) => event.victims.find(victim => victim.f.id === (values.target ?? victims[0].f.id));
const own = (f, event) => event.hurt.find(victim => victim.f === f);
const remains = victim => `zostaje ${lossOf(victim)}`;
const amountText = (count, sides, bonus = 0) => `${count}k${sides}${bonus ? ` ${bonus < 0 ? '−' : '+'} ${Math.abs(bonus)}` : ''}, średnio ${Math.max(0, averageDice(count, sides) + bonus)}`;

define({
  id: 'parry', rule: 'R18', name: 'Parry', on: 'damage', order: 40,
  offer(f, event) {
    const victim = own(f, event), dice = victim && event.attack && event.melee && canReact(f) && maneuverDice(f, 'parry');
    if (!dice) return null;
    const bonus = Math.max(mod(f, 'str'), mod(f, 'dex'));
    return { useful: helps(victim, less(1)), price: 1 + dice.price, cost: `reakcja, ${dice.cost}`, fields: dice.fields, text: `Obrażenia mniejsze o ${amountText(1, dice.sides, bonus)}.` };
  },
  use(f, event, values) {
    const victim = own(f, event), rolled = rollFor(f, `${f.name}: Parry`, 1, maneuverDice(f, 'parry').spend(values));
    react(f, 'Parry');
    victim.guard.reduction += Math.max(0, rolled + Math.max(mod(f, 'str'), mod(f, 'dex')));
    say(`${f.name}: Parry — ${remains(victim)}.`);
  },
});

define({
  id: 'stones-endurance', rule: 'R28', name: 'Stone’s Endurance', on: 'damage', order: 40,
  offer(f, event) {
    const victim = own(f, event);
    if (!victim || !canReact(f) || f.goliathAncestry?.id !== 'stone' || !(f.giantAncestryUses > 0) || f.speciesCon == null) return null;
    return { useful: helps(victim, less(1)), price: 1.2, cost: `reakcja, 1 z ${f.giantAncestryUses} użyć`, text: `Obrażenia mniejsze o ${amountText(1, 12, f.speciesCon)}.` };
  },
  use(f, event) {
    const victim = own(f, event), rolled = rollFor(f, `${f.name}: Stone’s Endurance`, 1, 12);
    react(f, 'Stone’s Endurance');
    spendAncestry(f);
    victim.guard.reduction += Math.max(0, rolled + f.speciesCon);
    say(`${f.name}: Stone’s Endurance — ${remains(victim)}.`);
  },
});
export function spendAncestry(f) {
  f.giantAncestryUses--;
  resources(f, state => { state.giantAncestryUses = f.giantAncestryUses; });
}

define({
  id: 'protective-field', rule: 'R30', name: 'Protective Field', on: 'damage', order: 45,
  offer(f, event) {
    if (!(f.psiUses > 0) || f.psiInt == null || !canReact(f)) return null;
    const victims = event.hurt.filter(victim => victim.f === f || allies(f, victim.f) && canSeeConditionTarget(f, victim.f));
    if (!victims.length) return null;
    return { useful: victims.some(victim => helps(victim, less(1))), suits: values => helps(chosen(event, values, victims), less(1)), price: 1.3, cost: `reakcja, 1 z ${f.psiUses} kości Psionic Energy`, fields: victimField(victims),
      facts: values => { const target = chosen(event, values, victims).f; return [within(f, target, 30), sees(f, target)]; },
      text: `Obrażenia jednej istoty mniejsze o ${amountText(1, f.psiSides, f.psiInt)} (co najmniej 1).`, victims };
  },
  use(f, event, values) {
    const victim = chosen(event, values, this.offer(f, event).victims), rolled = rollFor(f, `${f.name}: Protective Field`, 1, f.psiSides);
    react(f, 'Protective Field');
    spendPsi(context().db, f, rolled);
    victim.guard.reduction += Math.max(1, rolled + f.psiInt);
    say(`${f.name}: Protective Field → ${victim.f.name}, ${remains(victim)}.`);
  },
});

define({
  id: 'superior-hunters-defense', rule: 'R32', name: 'Superior Hunter’s Defense', on: 'damage', order: 50,
  offer(f, event) {
    const victim = own(f, event);
    if (!victim || !canReact(f) || !isClass(f, 'Ranger', 15, 'Hunter')) return null;
    return { useful: helps(victim, half), text: 'Odporność na wszystkie typy tych obrażeń do końca bieżącej tury.' };
  },
  use(f, event) {
    const victim = own(f, event), types = victim.parts.filter(part => part.amount > 0).map(part => damageMark(part.type));
    react(f, 'Superior Hunter’s Defense');
    resist(f, victim, types, currentTurnEnd(), 'Superior Hunter’s Defense');
  },
});
// A resistance gained now, which also lasts for some time.
export function resist(f, victim, types, until, name) {
  addMark(context().b, victim.f, { kind: 'resist', types, name, ...until });
  say(`${f.name}: ${name}${victim.f === f ? '' : ` → ${victim.f.name}`} — ${remains(victim)}.`);
}
const currentTurnEnd = () => untilTurnEnds(context().b);

define({
  id: 'projected-ward', rule: 'R35', name: 'Projected Ward', on: 'damage', order: 60,
  offer(f, event) {
    if (!(wardOf(f) > 0) || !canReact(f) || !isClass(f, 'Wizard', 6, 'Abjurer')) return null;
    const victims = event.hurt.filter(victim => victim.f !== f && allies(f, victim.f) && canSeeConditionTarget(f, victim.f) && !victim.guard.wards.includes(f));
    if (!victims.length) return null;
    return { useful: true, suits: values => lossOf(chosen(event, values, victims)) > 0, fields: victimField(victims), victims, facts: values => { const target = chosen(event, values, victims).f; return [within(f, target, 30), sees(f, target)]; },
      text: `Twój Arcane Ward (${wardOf(f)}) przyjmuje obrażenia jednej istoty, po jej odpornościach.` };
  },
  use(f, event, values) {
    const victim = chosen(event, values, this.offer(f, event).victims);
    react(f, 'Projected Ward');
    victim.guard.wards.push(f);
    say(`${f.name}: Projected Ward → ${victim.f.name}.`);
  },
});

define({
  id: 'cutting-words-damage', rule: 'R15', name: 'Cutting Words: obrażenia', on: 'damage', order: 40,
  offer(f, event) {
    const source = byId(event.sourceId), { die, remaining } = bardicDice(f);
    if (!source || source === f || event.graze || event.flat || !f.bard?.cuttingWords || !remaining || !canReact(f) || !canSeeConditionTarget(f, source)) return null;
    return { useful: event.hurt.some(victim => allies(f, victim.f) && helps(victim, less(1))) && !allies(f, source), price: 1.5, cost: `reakcja, 1 z ${remaining} Bardic Inspiration`, facts: cuttingFacts(f, source), text: `Rzut na obrażenia mniejszy o k${die}.` };
  },
  use(f, event) {
    const rolled = rollFor(f, `${f.name}: Cutting Words`, 1, bardicDice(f).die);
    spendBardic(f);
    react(f, 'Cutting Words');
    // One roll of damage for everybody, so the reduction concerns everybody.
    let left = rolled;
    const cut = new Map();
    for (const victim of event.victims) victim.parts = victim.parts.map(part => {
      const taken = cut.get(part.type) ?? Math.min(left, part.amount);
      if (!cut.has(part.type)) { cut.set(part.type, taken); left -= taken; }
      return { ...part, amount: Math.max(0, part.amount - taken) };
    });
    say(`${f.name}: Cutting Words, obrażenia mniejsze o ${rolled}.`);
  },
});

define({
  id: 'backlash', rule: 'R14', name: 'Backlash', on: 'damage', order: 40,
  offer(f, event) {
    const victim = own(f, event), spell = victim && castable(f, 'backlash');
    if (!spell) return null;
    const source = byId(event.sourceId), strikes = source && source !== f && alive(source);
    return { ...spell, useful: helps(victim, less(1)), fields: [...spell.fields, ...(strikes ? [tick('strike', `Kontratak: ${source.name}, CON przeciw ST ${spell.dc}`, true)] : [])],
      text: `Obrażenia mniejsze o ${amountText(4, 6, spell.ability ?? 0)} (+k6 za wyższy krąg)${strikes ? '; możesz zadać sprawcy do 60 stóp tyle samo kości Force, połowę po udanym rzucie' : ''}.` };
  },
  use(f, event, values) {
    const { damage } = context(), victim = own(f, event), cast = castable(f, 'backlash').cast(values);
    if (!cast) return;
    const count = cast.level, source = byId(event.sourceId);
    victim.guard.reduction += rollFor(f, 'Backlash: redukcja', count, 6) + (cast.ability ?? 0);
    say(`${f.name}: Backlash — ${remains(victim)}.`);
    if (!values.strike || !alive(source) || !confirmed(f, [within(f, source, 60)], 'Backlash, kontratak')) return;
    const { success } = askSave(source, 'con', cast.dc, { title: 'Backlash', spell: 'backlash', casterId: f.id });
    const amount = rollFor(f, 'Backlash: obrażenia Force', count, 6);
    causedBy(f.id, () => damage(source, success ? Math.floor(amount / 2) : amount, 'moc'));
    say(`${f.name}: Backlash → ${source.name}, ${source.lastDamage.amount} obrażeń.`);
  },
});

define({
  id: 'divine-shield', rule: 'R48', name: 'Divine Shield', on: 'damage', order: 30,
  offer(f, event) {
    const victim = own(f, event), spell = victim && castable(f, 'divine-shield');
    return spell ? { ...spell, useful: true, text: `Niewrażliwość na te (${lossOf(victim)}) i wszystkie dalsze obrażenia do początku twojej następnej tury; nic nie zmniejsza twojej szybkości ani nie przemieszcza cię wbrew woli.` } : null;
  },
  use(f, event, values) {
    if (!castable(f, 'divine-shield').cast(values)) return;
    addMark(context().b, f, { kind: 'immune', ownerId: f.id, types: ['all'], name: 'Divine Shield' });
    addMark(context().b, f, { kind: 'unhindered', ownerId: f.id, name: 'Divine Shield' });
    say(`${f.name}: Divine Shield — bez obrażeń.`);
  },
});

define({
  id: 'time-dilation', rule: 'R49', name: 'Time Dilation', on: 'damage', order: 45,
  offer(f, event) {
    const spell = castable(f, 'time-dilation');
    if (!spell) return null;
    const victims = event.hurt.filter(victim => victim.f === f || allies(f, victim.f) && canSeeConditionTarget(f, victim.f));
    if (!victims.length) return null;
    return { ...spell, useful: victims.some(victim => helps(victim, less(4))), suits: values => helps(chosen(event, values, victims), less(1)), victims, fields: [...spell.fields, ...victimField(victims)],
      facts: values => { const target = chosen(event, values, victims).f; return [within(f, target, 60), sees(f, target)]; },
      text: `Obrażenia jednej istoty mniejsze o ${amountText(4, 8)}. Potem na końcu czterech jej tur traci po k8 PW; nie są to obrażenia.` };
  },
  use(f, event, values) {
    const victim = chosen(event, values, this.offer(f, event).victims);
    if (!castable(f, 'time-dilation').cast(values)) return;
    victim.guard.reduction += rollFor(f, 'Time Dilation: redukcja', 4, 8);
    const { values: { later } } = ask({ kind: 'form', to: f.id, about: 'later', title: 'Time Dilation: utrata PW w kolejnych turach', fields: [dice('later', 'Kolejne cztery tury', 4, 8)] });
    addDebt(victim.f, later);
    say(`${f.name}: Time Dilation → ${victim.f.name}, ${remains(victim)}. Utrata PW na końcu kolejnych tur: ${later.join(', ')}.`);
  },
});

const absorbed = ['kwas', 'zimno', 'ogień', 'błyskawice', 'grom'];
define({
  id: 'absorb-energy', rule: 'R59', name: 'Absorb Energy (Effulgent Spheres)', on: 'damage', order: 50,
  offer(f, event) {
    const victim = own(f, event), spheres = spheresOf(f);
    if (!victim || !spheres || !canReact(f)) return null;
    const types = [...new Set(victim.parts.filter(part => part.amount > 0).map(part => damageMark(part.type)))].filter(type => absorbed.includes(type) && !f.marks?.some(mark => mark.kind === 'resist' && mark.types.includes(type)))
      .map(type => ({ type, loss: lossOf(victim, guard => ({ resist: [...guard.resist, type] })) })).sort((a, c) => a.loss - c.loss);
    if (!types.length) return null;
    return { useful: types.some(entry => entry.loss < lossOf(victim)), price: 1.2, cost: `reakcja, 1 z ${spheres} kul`, fields: types.length > 1 ? [select('type', 'Rodzaj energii', types.map(entry => ({ value: entry.type, label: `${entry.type} (zostanie ${entry.loss})` })))] : [], types,
      text: 'Odporność na wybrany rodzaj do początku twojej następnej tury, także na te obrażenia.' };
  },
  use(f, event, values) {
    const type = values.type ?? this.offer(f, event).types[0].type;
    react(f, 'Absorb Energy');
    spendSphere(f);
    resist(f, own(f, event), [type], { ownerId: f.id }, `Absorb Energy (${type})`);
  },
});

// Investment of the Chain Master and Shadow Shield differ only in the creature.
define({
  id: 'familiar-shield', rule: 'R54', name: 'Odporność chowańca', on: 'damage', order: 50,
  offer(f, event) {
    if (!canReact(f)) return null;
    const victim = event.hurt.find(({ f: t }) => t.summon?.ownerId === f.id && t.summon.shield);
    return victim ? { useful: helps(victim, half), text: `${victim.f.name}: odporność na te obrażenia (${victim.f.summon.shield}).`, victim } : null;
  },
  use(f, event) {
    const { victim } = this.offer(f, event);
    react(f, victim.f.summon.shield);
    victim.guard.resist.push('all');
    say(`${f.name}: ${victim.f.summon.shield} → ${victim.f.name}, ${remains(victim)}.`);
  },
});
