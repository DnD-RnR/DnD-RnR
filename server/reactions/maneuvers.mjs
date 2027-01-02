import { classLevel } from '../../shared/class-levels.mjs';
import { canSeeConditionTarget } from '../../shared/conditions.mjs';
import { maneuverById } from '../../shared/maneuvers.mjs';
import { check } from '../../shared/errors.mjs';
import { timedSize } from '../../shared/timed-effects.mjs';
import { spellClimbSpeed, spellFlySpeed, spellSpeed } from '../spell-conditions.mjs';
import { hasTimedModifier } from '../../shared/timed-effects.mjs';
import { persistConditionState } from '../conditions.mjs';
import { onSettledAttack, raiseArmor, reactionAttack } from './attacks.mjs';
import { beforeEveryRoll, askSave } from './d20.mjs';
import { grantTempHp } from './before-roll.mjs';
import { statBlockOf } from './casting.mjs';
import { addDamageDie } from './defense.mjs';
import { onDamageDone } from './events.mjs';
import { agree, ask, causedBy, context } from './flow.mjs';
import { confirmed, hears, movedAway, other, pushed, sees, within } from './facts.mjs';
import { addMark, dropMarks, marksOf } from './marks.mjs';
import { disengages, moveSpecially } from './movement.mjs';
import { select, several, rollFor } from './questions.mjs';
import { guardOf } from './reduce.mjs';
import { add, defineChange } from './rolls.mjs';
import { maneuverDice } from './superiority.mjs';
import { alive, allies, byId, canReact, held, holdsShield, mod, react, sheet, turnKey } from './world.mjs';
import { define } from './window.mjs';

// Maneuvers of the Battle Master other than Parry, Riposte and Precision Attack.
const say = line => { const { b, log } = context(); log(b, line); };
const maneuverDc = f => 8 + f.proficiency + Math.max(mod(f, 'str'), mod(f, 'dex'));
const option = f => ({ value: f.id, label: f.name });
const names = id => maneuverById.get(id).name;
// Hears or sees: only the GM knows about the first.
const notices = (listener, f) => hears(listener, f);
function atMostLarge(target) {
  const size = (target.characterId ? timedSize(target) : statBlockOf(target)?.size)?.toLowerCase();
  if (size) return { possible: !/huge|gargantuan/.test(size), facts: [] };
  return { possible: true, facts: [other(`${target.name} ma rozmiar najwyżej Large.`)] };
}

// After a hit: the die joins the damage, the rest follows once it is dealt.
const onHit = {
  'trip-attack': { save: 'str', large: true, condition: 'prone', fail({ target }) { target.prone = true; persistConditionState(context().db, target); return 'Prone'; } },
  'pushing-attack': { save: 'str', large: true, fail({ target }) { pushed(context().b, target, `${target.name}: odepchnięcie do 15 stóp.`, context().log); return null; } },
  'disarming-attack': { save: 'str', fail: () => 'upuszcza wybrany przedmiot (ekwipunek aktualizuje MG)' },
  'menacing-attack': { save: 'wis', condition: 'frightened', fail({ f, target }) { addMark(context().b, target, { kind: 'condition', condition: 'frightened', ownerId: f.id, sourceId: f.id, until: 'next-end', name: 'Menacing Attack' }); return 'Frightened do końca następnej tury atakującego'; } },
  'goading-attack': { save: 'wis', fail({ f, target }) { addMark(context().b, target, { kind: 'taunted', ownerId: f.id, until: 'next-end', name: 'Goading Attack' }); return `utrudnienie ataków na innych niż ${f.name}`; } },
  'distracting-strike': { always({ f, target }) { addMark(context().b, target, { kind: 'exposed', ownerId: f.id, sourceId: f.id, name: 'Distracting Strike' }); return 'następny atak kogoś innego ma ułatwienie'; } },
  'mortal-strike': { always({ f, target }) { addMark(context().b, target, { kind: 'no-healing', ownerId: f.id, until: 'next-end', name: 'Mortal Strike' }); return 'nie odzyskuje PW do końca następnej tury atakującego'; } },
  'maneuvering-attack': { field: (f, target) => [select('ally', 'Kto się porusza', [{ value: '', label: 'nikt' }, ...context().b.fighters.filter(t => t !== f && t !== target && allies(f, t) && canReact(t)).map(option)])] },
};
for (const [id, rule] of Object.entries(onHit)) define({
  id, rule: id === 'maneuvering-attack' ? 'R19' : 'BM', name: names(id), on: 'attack-struck', order: 20,
  offer(f, event) {
    const dice = event.attacker === f && event.weapon && !context().b.pending?.maneuver && maneuverDice(f, id);
    if (!dice) return null;
    const size = rule.large ? atMostLarge(event.target) : { possible: true, facts: [] };
    return { useful: true, price: 1 + dice.price, cost: `${dice.cost}, bez reakcji`, fields: [...dice.fields, ...(rule.field?.(f, event.target) ?? [])], facts: size.possible ? size.facts : [],
      text: `${maneuverById.get(id).text}${rule.save && size.possible ? ` ST ${maneuverDc(f)}.` : ''}${size.possible ? '' : ' Cel jest za duży na dodatkowy efekt.'}` };
  },
  use(f, event, values) {
    const p = context().b.pending;
    addDamageDie(p, { id, label: names(id), count: 1, sides: maneuverDice(f, id).spend(values) });
    p.maneuver = id;
    say(`${f.name}: ${names(id)}.`);
    if (id === 'maneuvering-attack') { if (values.ally) commandMove(f, byId(values.ally), event.target); return; }
    if (!rule.large || atMostLarge(event.target).possible) guardOf().after.push({ kind: 'maneuver', id, ownerId: f.id });
  },
});
function commandMove(f, ally, target) {
  const { option: accepted } = ask({ kind: 'choice', to: ally.id, about: 'maneuvering', title: `${f.name}: Maneuvering Attack`, pass: true, options: [{ id: 'move', name: 'Przejdź do połowy szybkości', cost: 'twoja reakcja', text: `Bez ataku okazyjnego ze strony: ${target.name}.` }] });
  if (!accepted || !confirmed(ally, [notices(ally, f)], 'Maneuvering Attack', { byGm: false })) return;
  react(ally, 'Maneuvering Attack');
  moveSpecially(ally, { share: 0.5, name: 'Maneuvering Attack', except: target });
}
onDamageDone('maneuver', ({ id, ownerId }, note) => {
  const f = byId(ownerId), target = byId(note.targetId), rule = onHit[id];
  if (!f || !alive(target)) return;
  const failed = rule.save && !askSave(target, rule.save, maneuverDc(f), { title: names(id), condition: rule.condition ?? null, casterId: f.id }).success;
  const effect = rule.always?.({ f, target }) ?? (failed ? rule.fail({ f, target }) : null);
  if (effect) say(`${target.name}: ${names(id)} — ${effect}.`);
});

define({
  id: 'sweeping-attack', rule: 'BM', name: names('sweeping-attack'), on: 'attack-struck', order: 20,
  offer(f, event) {
    const dice = event.attacker === f && event.weapon && event.melee && !context().b.pending?.maneuver && maneuverDice(f, 'sweeping-attack');
    const targets = dice ? context().b.fighters.filter(t => t !== f && t !== event.target && alive(t)) : [];
    if (!targets.length) return null;
    const enemies = targets.filter(t => !allies(f, t));
    return { useful: enemies.length > 0, price: 1 + dice.price, cost: `${dice.cost}, bez reakcji`, text: maneuverById.get('sweeping-attack').text,
      fields: [...dice.fields, select('second', 'Drugi cel', targets.map(option), (enemies[0] ?? targets[0]).id)],
      facts: values => [within(event.target, byId(values.second), 5), other(`${byId(values.second).name} jest w zasięgu ataku: ${f.name}.`)] };
  },
  use(f, event, values) {
    const { b, damage } = context(), second = byId(values.second), p = b.pending, sides = maneuverDice(f, 'sweeping-attack').spend(values);
    p.maneuver = 'sweeping-attack';
    if (event.r.natural !== 20 && event.r.total < second.ac) { say(`${f.name}: Sweeping Attack — rzut nie trafia: ${second.name}.`); return; }
    const rolled = rollFor(f, 'Sweeping Attack', 1, sides);
    causedBy(f.id, () => damage(second, rolled, p.attack.type));
    say(`${f.name}: Sweeping Attack → ${second.name}, ${second.lastDamage.amount} obrażeń.`);
  },
});
define({
  id: 'lunging-attack', rule: 'BM', name: names('lunging-attack'), on: 'attack-struck', order: 15,
  offer: (f, event) => event.attacker === f && event.weapon && event.melee && f.lunge?.turn === turnKey() && !context().b.pending?.maneuver
    ? { useful: true, price: 0, cost: 'kość wydana przy Zrywie', facts: [other(`${f.name}: co najmniej 5 stóp ruchu wprost do celu tuż przed atakiem.`)], text: `+k${f.lunge.sides} do obrażeń.` } : null,
  use(f) {
    const p = context().b.pending;
    addDamageDie(p, { id: 'lunging-attack', label: names('lunging-attack'), count: 1, sides: f.lunge.sides });
    p.maneuver = 'lunging-attack';
    delete f.lunge;
  },
});
define({
  id: 'warding-maneuver', rule: 'BM', name: names('warding-maneuver'), on: 'attack-hit', order: 20,
  offer(f, event) {
    const { target } = event, dice = event.attacker !== f && canReact(f) && canSeeConditionTarget(f, target) && (holdsShield(f) || held(f).some(weapon => !weapon.ranged)) && maneuverDice(f, 'warding-maneuver');
    return dice ? { useful: allies(f, target), chance: undefined, price: 1 + dice.price, cost: `reakcja, ${dice.cost}`, fields: dice.fields, facts: [within(f, target, 5), sees(f, target)], text: `+k${dice.sides} KP${target === f ? '' : ` (${target.name})`} przeciw temu atakowi; jeśli nadal trafia, odporność na jego obrażenia.` } : null;
  },
  use(f, event, values) {
    const rolled = rollFor(f, 'Warding Maneuver', 1, maneuverDice(f, 'warding-maneuver').spend(values));
    react(f, 'Warding Maneuver');
    raiseArmor(event.r, rolled);
    if (event.r.hit) guardOf().resist.push('all');
    say(`${f.name}: Warding Maneuver +${rolled} KP — ${event.r.hit ? 'atak trafia, obrażenia zmniejsza odporność' : 'atak chybia'}.`);
  },
});

const checks = { ambush: ['stealth'], 'commanding-presence': ['intimidation', 'performance', 'persuasion'], 'tactical-assessment': ['history', 'investigation', 'insight'] };
for (const [id, skills] of Object.entries(checks)) defineChange({
  id, rule: 'BM', name: names(id), order: 10, kinds: ['check'],
  who(f, test) {
    const dice = test.f === f && test.success !== true && skills.includes(test.skill) && maneuverDice(f, id);
    return dice ? { dir: 1, count: 1, sides: dice.sides, cost: `${dice.cost}, bez reakcji`, price: 0.4 + dice.price, text: `+k${dice.sides} do testu.` } : null;
  },
  change: add(f => maneuverDice(f, id).spend(), names(id)),
});

// Feinting Attack and both shouts work by themselves on the next attack.
beforeEveryRoll(event => {
  const { feint } = event.f;
  if (event.kind !== 'attack' || !feint) return;
  if (feint.turn !== turnKey()) { delete event.f.feint; return; }
  if (feint.targetId === event.target.id) { event.advantage = true; feint.rolled = true; }
});
onSettledAttack(({ attacker, target, r, melee, weapon }) => {
  const { b } = context(), p = b.pending;
  if (attacker.feint?.rolled) {
    if (r.hit) { addDamageDie(p, { id: 'feinting-attack', label: names('feinting-attack'), count: 1, sides: attacker.feint.sides }); p.maneuver = 'feinting-attack'; }
    delete attacker.feint;
  }
  if (!r.hit || !melee || !weapon) return;
  for (const mark of [...marksOf(attacker, 'battle-shout'), ...marksOf(attacker, 'demoralized').filter(mark => mark.ownerId !== target.id)]) {
    p.attack = { ...p.attack, damageBonus: p.attack.damageBonus + mark.bonus };
    dropMarks(attacker, given => given === mark);
    say(`${attacker.name}: ${mark.name}, ${mark.bonus > 0 ? '+' : '−'}${Math.abs(mark.bonus)} do obrażeń.`);
  }
});

// Maneuvers used on one's own turn. The answers of others and of the GM come
// first; only then are the die, the Bonus Action and the attack spent.
export function handleManeuver({ b, body, canControl, activeMember, db }) {
  if (body.kind !== 'maneuver') return false;
  check(context(), 'Manewry wymagają włączonych reakcji.');
  const f = b.fighters[b.turn], id = body.maneuver, dice = maneuverDice(f, id);
  check(f.characterId && canControl(f) && activeMember(db, b.sessionId, f) && alive(f), 'Manewru używa postać w swojej turze.');
  check(!b.pending, 'Najpierw rozstrzygnij rozpoczęte działanie.');
  check(dice && Object.hasOwn(turnManeuvers, id), 'Ten manewr nie jest teraz dostępny.');
  check(maneuverById.get(id).when !== 'bonus' || !f.bonus, 'Akcja dodatkowa została wykorzystana.');
  const bonus = () => { f.bonus = names(id); };
  turnManeuvers[id]({ f, body, bonus, spend: () => dice.spend(body), target: byId(body.targetId) });
  return true;
}
const chosen = (f, body) => {
  const targets = (Array.isArray(body.targetIds) ? body.targetIds : []).map(byId);
  check(targets.length && targets.every(t => t && t !== f && alive(t)) && new Set(targets).size === targets.length, 'Wybierz inne istoty.');
  return targets;
};
const heard = (f, targets, feet, title) => agree(confirmed(f, targets.flatMap(t => [within(f, t, feet), hears(t, f)]), title), 'MG: warunki manewru nie są spełnione.');
const accept = (t, title, text, cost = 'bez kosztu') => agree(ask({ kind: 'choice', to: t.id, about: 'willing', title, pass: true, options: [{ id: 'yes', name: 'Zgadzam się', cost, text }] }).option, `${t.name} odmawia.`);
const turnManeuvers = {
  'commanders-strike'({ f, body, spend }) {
    const ally = byId(body.targetId);
    check(ally && ally !== f && canReact(ally), 'Wybierz sojusznika z wolną reakcją.');
    check(!f.wildShape && !f.form && !f.pactAttackOnly && (!f.action || f.action === 'Atak' && f.attacksLeft > 0), 'Commander’s Strike zastępuje jeden atak akcji Atak.');
    const targets = context().b.fighters.filter(t => t !== ally && alive(t));
    const { option: accepted, values } = ask({ kind: 'choice', to: ally.id, about: 'commander', title: `${f.name}: Commander’s Strike`, pass: true, options: [{ id: 'strike', name: 'Zaatakuj', cost: 'twoja reakcja', text: `Jeden atak bronią albo bez broni, +k${maneuverDice(f, 'commanders-strike').sides} do obrażeń.`,
      fields: [select('target', 'Cel', targets.map(option), (targets.find(t => !allies(ally, t)) ?? targets[0]).id)] }] });
    agree(accepted, `${ally.name} nie atakuje.`);
    agree(confirmed(ally, [notices(ally, f)], 'Commander’s Strike', { byGm: false }), 'MG: sojusznik cię nie widzi ani nie słyszy.');
    if (!f.action) { f.action = 'Atak'; f.epicBlinkReady = true; f.attacksLeft = hasTimedModifier(f, 'slow') ? 1 : f.maxAttacks; }
    f.attacksLeft--;
    const sides = spend();
    say(`${f.name}: Commander’s Strike → ${ally.name}.`);
    reactionAttack(ally, byId(values.target), { title: 'Commander’s Strike', reason: 'Commander’s Strike', only: () => true, extra: [{ id: 'commanders-strike', label: 'Commander’s Strike', count: 1, sides }] });
  },
  'evasive-footwork'({ f, bonus, spend }) {
    bonus();
    const rolled = rollFor(f, 'Evasive Footwork', 1, spend()), { b } = context();
    f.disengaged = true;
    addMark(b, f, { kind: 'armor', ownerId: f.id, ac: rolled, name: 'Evasive Footwork' });
    say(`${f.name}: Evasive Footwork — Wycofanie i +${rolled} KP do początku następnej tury.`);
    disengages(b, f);
  },
  'feinting-attack'({ f, target, bonus, spend }) {
    check(target && target !== f && alive(target), 'Wybierz istotę do 5 stóp.');
    agree(confirmed(f, [within(f, target, 5)], 'Feinting Attack'), 'MG: cel nie jest w odległości 5 stóp.');
    bonus();
    f.feint = { targetId: target.id, sides: spend(), turn: turnKey() };
    say(`${f.name}: Feinting Attack → ${target.name}.`);
  },
  'lunging-attack'({ f, bonus, spend }) {
    bonus();
    f.lunge = { sides: spend(), turn: turnKey() };
    f.extraMove += spellSpeed(f); f.extraFlyMove = (f.extraFlyMove ?? 0) + spellFlySpeed(f); f.extraClimbMove = (f.extraClimbMove ?? 0) + spellClimbSpeed(f);
    say(`${f.name}: Lunging Attack — Zryw.`);
  },
  rally({ f, target, bonus, spend }) {
    check(target && target !== f && alive(target), 'Wybierz sojusznika do 30 stóp.');
    heard(f, [target], 30, 'Rally');
    bonus();
    grantTempHp(target, rollFor(f, 'Rally', 1, spend()) + Math.floor(classLevel(sheet(f).character, 'Fighter') / 2), f, 'Rally');
  },
  'bait-and-switch'({ f, target, body, spend }) {
    check(target && target !== f && alive(target) && ['self', 'other'].includes(body.shield), 'Wybierz istotę obok i kto dostaje premię do KP.');
    check(f.moved + 5 <= spellSpeed(f) + f.extraMove, 'Zamiana wymaga 5 stóp ruchu.');
    accept(target, `${f.name}: Bait and Switch`, 'Zamieniacie się miejscami bez ataków okazyjnych.');
    agree(confirmed(f, [within(f, target, 5)], 'Bait and Switch', { byGm: false }), 'MG: istota nie jest w odległości 5 stóp.');
    f.moved += 5;
    const { b } = context(), rolled = rollFor(f, 'Bait and Switch', 1, spend()), covered = body.shield === 'self' ? f : target;
    movedAway(b, f); movedAway(b, target, { willing: false });
    addMark(b, covered, { kind: 'armor', ownerId: f.id, ac: rolled, name: 'Bait and Switch' });
    say(`${f.name}: Bait and Switch z: ${target.name}. ${covered.name}: +${rolled} KP.`);
  },
  'battle-shout'({ f, body, bonus, spend }) { shout(f, chosen(f, body), { id: 'battle-shout', kind: 'battle-shout', sign: 1, until: 'start', bonus, spend }); },
  'demoralizing-shout'({ f, body, bonus, spend }) { shout(f, chosen(f, body), { id: 'demoralizing-shout', kind: 'demoralized', sign: -1, until: 'next-end', bonus, spend }); },
  'heroic-leap'({ f, bonus, spend }) {
    const { b, damage } = context(), others = b.fighters.filter(t => t !== f && alive(t));
    const { near } = ask({ kind: 'form', to: null, about: f.id, title: `${f.name}: Heroic Leap do ${f.strengthScore ?? 10} stóp — kto stoi do 5 stóp od miejsca lądowania?`, fields: [several('near', 'Istoty obok', others.map(option), { min: 0 })] }).values;
    bonus();
    const rolled = rollFor(f, 'Heroic Leap', 1, spend());
    movedAway(b, f);
    say(`${f.name}: Heroic Leap.`);
    const saved = new Map(near.map(byId).map(t => [t, askSave(t, 'str', maneuverDc(f), { title: 'Heroic Leap', casterId: f.id }).success]));
    causedBy(f.id, () => { for (const [t, success] of saved) damage(t, rolled, 'obuchowe', { saved: success, half: true }); });
  },
};
function shout(f, targets, { id, kind, sign, until, bonus, spend }) {
  heard(f, targets, 30, names(id));
  bonus();
  const { b } = context(), rolled = rollFor(f, names(id), 1, spend());
  for (const t of targets) addMark(b, t, { kind, ownerId: f.id, bonus: sign * rolled, until, name: names(id) });
  say(`${f.name}: ${names(id)} (${sign > 0 ? '+' : '−'}${rolled}) → ${targets.map(t => t.name).join(', ')}.`);
}
