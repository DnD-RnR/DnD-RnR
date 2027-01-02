import { canSeeConditionTarget, hasCondition } from '../../shared/conditions.mjs';
import { healingBlocked } from '../spell-conditions.mjs';
import { endConcentration } from '../concentration.mjs';
import { reactionAttack } from './attacks.mjs';
import { grantTempHp } from './before-roll.mjs';
import { averageDice } from './chance.mjs';
import { castable } from './casting.mjs';
import { timed } from './effects.mjs';
import { onEvent, finishDamage } from './events.mjs';
import { ask, causedBy, context } from './flow.mjs';
import { confirmed, sees, within } from './facts.mjs';
import { askSave } from './d20.mjs';
import { addMark } from './marks.mjs';
import { teleport } from './place.mjs';
import { rollFor, select, several } from './questions.mjs';
import { spendAncestry } from './reduce.mjs';
import { maneuverDice } from './superiority.mjs';
import { alive, allies, byId, canReact, isClass, react } from './world.mjs';
import { define, openWindow } from './window.mjs';

// Answers to an attack that is over and to damage that has been dealt.
const say = text => { const { b, log } = context(); log(b, text); };
const seesNow = canSeeConditionTarget;

onEvent('damaged', event => {
  const source = byId(event.sourceId) ?? null;
  for (const note of event.victims) for (const entry of note.after ?? []) finishDamage(entry, note);
  const victims = new Map();
  for (const note of event.victims.filter(note => note.amount > 0 && byId(note.targetId))) {
    const known = victims.get(note.targetId);
    victims.set(note.targetId, known ? { ...known, amount: known.amount + note.amount } : { ...note, f: byId(note.targetId) });
  }
  if (!victims.size) return;
  const list = [...victims.values()];
  openWindow('damaged', { ...event, source, victims: list, title: source ? `${source.name} zadaje obrażenia` : 'Otrzymane obrażenia', detail: () => list.map(note => `${note.f.name}: ${note.amount}`).join(' · '),
    // A concentration save called by the same damage happens at the same time.
    alongside: chosen => chosen.filter(({ f }) => f.concentrationDC && victims.has(f.id)).map(({ f }) => ({ f, key: `concentration:${f.id}`, definition: { name: 'rzut na koncentrację', offer: () => ({}), use: concentrate } })) });
});
export function concentrate(f) {
  if (!f.concentrationDC) return;
  const { success } = askSave(f, 'con', f.concentrationDC, { title: `koncentracja: ${f.concentration}`, advantage: f.concentrationAdvantage === true, openDc: true });
  if (!success) { endConcentration(context().db, f); return; }
  f.concentrationChecks = (f.concentrationChecks ?? [f.concentrationDC]).slice(1);
  f.concentrationDC = f.concentrationChecks[0] ?? null;
}

const hurt = (f, event) => event.victims.find(note => note.f === f);
// The creature that has hurt this one, when it can still be answered.
const culprit = (f, event) => hurt(f, event) && event.source && event.source !== f && alive(event.source) ? event.source : null;

define({
  id: 'hellish-rebuke', rule: 'R12', name: 'Hellish Rebuke', on: 'damaged',
  offer(f, event) {
    const source = culprit(f, event), spell = source && seesNow(f, source) && castable(f, 'hellish-rebuke');
    return spell ? { ...spell, useful: !allies(f, source), facts: [within(f, source, 60), sees(f, source)], text: `${source.name}: DEX przeciw ST ${spell.dc}, 2k10 ognia (+k10 za wyższy krąg), połowa po sukcesie.` } : null;
  },
  use(f, event, values) {
    const { source } = event, cast = castable(f, 'hellish-rebuke').cast(values);
    if (!cast) return;
    const { success } = askSave(source, 'dex', cast.dc, { title: 'Hellish Rebuke', spell: 'hellish-rebuke', casterId: f.id });
    const rolled = rollFor(f, 'Hellish Rebuke: obrażenia ognia', 1 + cast.level, 10);
    causedBy(f.id, () => context().damage(source, rolled, 'ogień', { saved: success, half: true, evasion: true }));
    say(`${f.name}: Hellish Rebuke → ${source.name}, ${source.lastDamage.amount} obrażeń.`);
  },
});

define({
  id: 'retaliation', rule: 'R24', name: 'Retaliation', on: 'damaged',
  offer(f, event) {
    const source = culprit(f, event);
    return source && canReact(f) && isClass(f, 'Barbarian', 10, 'Path of the Berserker') ? { useful: !allies(f, source), facts: [within(f, source, 5)], text: `Jeden atak wręcz przeciw: ${source.name}.` } : null;
  },
  use(f, event) { reactionAttack(f, event.source, { title: 'Retaliation', reason: 'Retaliation' }); },
});

define({
  id: 'storms-thunder', rule: 'R29', name: 'Storm’s Thunder', on: 'damaged',
  offer(f, event) {
    const source = culprit(f, event);
    if (!source || !canReact(f) || f.goliathAncestry?.id !== 'storm' || !(f.giantAncestryUses > 0)) return null;
    return { useful: !allies(f, source), cost: `reakcja, 1 z ${f.giantAncestryUses} użyć`, price: 1.2, facts: [within(f, source, 60)], text: `${source.name}: k8 obrażeń Thunder, bez rzutu obronnego.` };
  },
  use(f, { source }) {
    const rolled = rollFor(f, 'Storm’s Thunder', 1, 8);
    react(f, 'Storm’s Thunder');
    spendAncestry(f);
    causedBy(f.id, () => context().damage(source, rolled, 'grom'));
    say(`${f.name}: Storm’s Thunder → ${source.name}, ${source.lastDamage.amount} obrażeń.`);
  },
});

define({
  id: 'misty-escape', rule: 'R39', name: 'Misty Escape (Misty Step)', on: 'damaged',
  offer(f, event) {
    const spell = hurt(f, event) && isClass(f, 'Warlock', 6, 'Archfey Patron') && castable(f, 'misty-step');
    // One window: the effect is chosen with the reaction, and nothing is chosen in advance.
    return spell ? { ...spell, useful: true, text: 'Teleportacja do 30 stóp i jeden efekt Steps of the Fey.',
      fields: [...spell.fields, select('step', 'Steps of the Fey', [...steps(f).map(({ id, name, text }) => ({ value: id, label: `${name}: ${text}` })), { value: 'none', label: 'Bez dodatkowego efektu' }], null)] } : null;
  },
  use(f, event, values) { if (castable(f, 'misty-step').cast(values)) mistyStep(f, values.step); },
});
onEvent('misty-step', ({ actorId }) => { if (alive(byId(actorId))) mistyStep(byId(actorId)); });
const taunt = 'Rzut na WIS istot do 5 stóp od';
const steps = f => [
  { id: 'refreshing', name: 'Refreshing Step', text: 'k10 tymczasowych PW dla ciebie albo istoty do 10 stóp po teleportacji.' },
  { id: 'taunting', name: 'Taunting Step', text: `${taunt} opuszczonego miejsca: porażka to utrudnienie ataków na innych niż ty do początku twojej następnej tury.` },
  ...(isClass(f, 'Warlock', 6, 'Archfey Patron') ? [{ id: 'disappearing', name: 'Disappearing Step', text: 'Invisible do początku twojej następnej tury albo do ataku, zadania obrażeń lub rzucenia czaru.' },
    { id: 'dreadful', name: 'Dreadful Step', text: `${taunt} opuszczonego albo nowego miejsca: porażka to 2k10 obrażeń psychicznych.` }] : []),
].map(step => ({ ...step, cost: 'w ramach czaru' }));
// Misty Step of an Archfey warlock, cast in any way. "chosen" is an effect that
// has been chosen together with the spell.
export function mistyStep(f, chosen = null) {
  const { b } = context(), dc = 8 + f.proficiency + (f.attackAbilityModifiers.cha ?? 0);
  const others = b.fighters.filter(other => other !== f && alive(other)).map(other => ({ value: other.id, label: other.name }));
  if (!isClass(f, 'Warlock', 3, 'Archfey Patron')) { teleport(f, 30, 'Misty Step'); return; }
  const option = chosen ?? ask({ kind: 'choice', to: f.id, about: 'steps', title: 'Steps of the Fey: wybierz efekt', pass: true, options: steps(f) }).option;
  const area = (title, place) => {
    if (!others.length) return [];
    const { values } = ask({ kind: 'form', to: null, about: f.id, title: `${title}: kto stoi do 5 stóp od ${place}?`, fields: [several('targets', 'Istoty w obszarze', others, { min: 0 })] });
    return values.targets.map(byId);
  };
  const near = option === 'taunting' ? area('Taunting Step', 'opuszczanego miejsca') : [];
  let from = null;
  if (option === 'dreadful') {
    from = ask({ kind: 'choice', to: f.id, about: 'place', title: 'Dreadful Step: które miejsce?', options: [{ id: 'old', name: 'Opuszczane miejsce', cost: '', text: '' }, { id: 'new', name: 'Nowe miejsce', cost: '', text: '' }] }).option;
    if (from === 'old') near.push(...area('Dreadful Step', 'opuszczanego miejsca'));
  }
  if (!teleport(f, 30, 'Misty Step')) return;
  if (from === 'new') near.push(...area('Dreadful Step', 'nowego miejsca'));
  if (option === 'refreshing') {
    const { values } = ask({ kind: 'form', to: f.id, about: 'refreshing', title: 'Refreshing Step', fields: [select('target', 'Kto otrzymuje tymczasowe PW', [{ value: f.id, label: `${f.name} (ty)` }, ...others.filter(other => seesNow(f, byId(other.value)))])] });
    const target = byId(values.target);
    if (target === f || confirmed(f, [within(f, target, 10), sees(f, target)], 'Refreshing Step')) grantTempHp(target, rollFor(f, 'Refreshing Step: tymczasowe PW', 1, 10), f, 'Refreshing Step');
  }
  if (option === 'disappearing') {
    addMark(b, f, { kind: 'condition', condition: 'invisible', ownerId: f.id, sourceId: f.id, untilActs: true, name: 'Disappearing Step' });
    say(`${f.name}: Disappearing Step — Invisible.`);
  }
  const failed = near.filter(target => !askSave(target, 'wis', dc, { title: option === 'taunting' ? 'Taunting Step' : 'Dreadful Step', casterId: f.id }).success);
  if (option === 'taunting') for (const target of failed) addMark(b, target, { kind: 'taunted', ownerId: f.id, name: 'Taunting Step' });
  if (option === 'dreadful' && failed.length) {
    const rolled = rollFor(f, 'Dreadful Step: obrażenia psychiczne', 2, 10);
    causedBy(f.id, () => { for (const target of failed) context().damage(target, rolled, 'psychiczne'); });
  }
}

// Blindness that ends by itself after a turn can still be made longer.
const lastingBlindness = f => hasCondition({ ...f, marks: f.marks?.filter(mark => mark.condition !== 'blinded') }, 'blinded');
define({
  id: 'fount-of-moonlight', rule: 'R56', name: 'Fount of Moonlight: oślepienie', on: 'damaged',
  offer(f, event) {
    const source = culprit(f, event), light = source && canReact(f) && timed(f, 'fount-of-moonlight');
    if (!light || !seesNow(f, source)) return null;
    return { useful: !allies(f, source) && !lastingBlindness(source), facts: [within(f, source, 60), sees(f, source)], text: `${source.name}: CON przeciw ST ${light.dc}; porażka to Blinded do końca twojej następnej tury.` };
  },
  use(f, { source }) {
    react(f, 'Fount of Moonlight');
    if (askSave(source, 'con', timed(f, 'fount-of-moonlight').dc, { title: 'Fount of Moonlight', condition: 'blinded', casterId: f.id }).success) return;
    addMark(context().b, source, { kind: 'condition', condition: 'blinded', ownerId: f.id, sourceId: f.id, until: 'next-end', name: 'Fount of Moonlight' });
    say(`${source.name}: Blinded do końca następnej tury ${f.name}.`);
  },
});

define({
  id: 'guided-prayer', rule: 'R47', name: 'Guided Prayer', on: 'damaged',
  offer(f, event) {
    const spell = hurt(f, event) && f.hp <= f.maxHp / 2 && !healingBlocked(f) && castable(f, 'guided-prayer');
    if (!spell) return null;
    const bonus = spell.ability ?? 0;
    return { ...spell, useful: true, text: `Leczenie 8k4 + ${bonus} (od ${8 + bonus} do ${32 + bonus}, średnio ${averageDice(8, 4) + bonus}) i ułatwienie następnego ataku do końca twojej następnej tury.` };
  },
  use(f, event, values) {
    const { b, db, persistVitals } = context(), cast = castable(f, 'guided-prayer').cast(values);
    if (!cast) return;
    const before = f.hp;
    f.hp = Math.min(f.maxHp, f.hp + rollFor(f, 'Guided Prayer: leczenie', 8, 4) + (cast.ability ?? 0));
    persistVitals(db, f);
    addMark(b, f, { kind: 'next-attack', ownerId: f.id, until: 'next-end', name: 'Guided Prayer' });
    say(`${f.name}: Guided Prayer, +${f.hp - before} PW.`);
  },
});

// Answers to the attack itself.
define({
  id: 'riposte', rule: 'R17', name: 'Riposte', on: 'attack-missed',
  offer(f, event) {
    const dice = event.target === f && event.melee && alive(event.attacker) && canReact(f) && maneuverDice(f, 'riposte');
    return dice ? { useful: !allies(f, event.attacker), cost: `reakcja, ${dice.cost}`, price: 1 + dice.price, fields: dice.fields, facts: [within(f, event.attacker, 5)], text: `Atak wręcz przeciw: ${event.attacker.name}, +k${dice.sides} do obrażeń.` } : null;
  },
  use(f, event, values) {
    const sides = maneuverDice(f, 'riposte').spend(values);
    reactionAttack(f, event.attacker, { title: 'Riposte', reason: 'Riposte', maneuver: 'riposte', extra: [{ id: 'riposte', label: 'Riposte', count: 1, sides }] });
  },
});
define({
  id: 'soul-of-vengeance', rule: 'R43', name: 'Soul of Vengeance', on: ['attack-struck', 'attack-missed'],
  offer(f, event) {
    const { attacker } = event;
    if (attacker === f || !alive(attacker) || !canReact(f) || f.vowOfEnmity?.targetId !== attacker.id || f.vowOfEnmity.transferAvailable || !isClass(f, 'Paladin', 15, 'Oath of Vengeance')) return null;
    return { useful: true, facts: [within(f, attacker, 5)], text: `Atak wręcz przeciw: ${attacker.name}, z ułatwieniem z Vow of Enmity. Nie zmienia wyniku jego ataku.` };
  },
  use(f, event) { reactionAttack(f, event.attacker, { title: 'Soul of Vengeance', reason: 'Soul of Vengeance' }); },
});
