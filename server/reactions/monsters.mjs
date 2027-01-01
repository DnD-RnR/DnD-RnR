import { damageTypeName } from '../../shared/warlock.mjs';
import { monsterFeatureRemaining, monsterFeatures } from '../../shared/monster-usage.mjs';
import { raiseArmor, reactionAttack } from './attacks.mjs';
import { statBlockOf } from './casting.mjs';
import { averageDice } from './chance.mjs';
import { ask, causedBy, context } from './flow.mjs';
import { sees, within } from './facts.mjs';
import { helps } from './damage.mjs';
import { onDamageDone, onEvent } from './events.mjs';
import { askSave } from './d20.mjs';
import { addMark } from './marks.mjs';
import { teleport } from './place.mjs';
import { rollFor, select, several } from './questions.mjs';
import { add, defineChange } from './rolls.mjs';
import { alive, allies, byId, canReact, react } from './world.mjs';
import { define } from './window.mjs';

// Reactions printed on the cards of monsters that fit a moment the application
// knows. The numbers come from the card. Every other one is announced by the GM
// in the panel of the monster and settled by hand.
const say = line => { const { b, log } = context(); log(b, line); };
const without = f => f.characterId ? null : statBlockOf(f);
function feature(f, matches) {
  const block = without(f), found = block && canReact(f) && monsterFeatures(block).find(entry => entry.slot === 'reaction' && matches(entry));
  if (!found) return null;
  const { remaining, needsRecharge } = monsterFeatureRemaining(found, f, block);
  return remaining === 0 || needsRecharge ? null : { ...found, remaining };
}
function spend(f, found) {
  react(f, found.name);
  if (found.uses_per_day || found.recharge) f.monsterFeatureUses = { ...f.monsterFeatureUses, [found.id]: (f.monsterFeatureUses?.[found.id] ?? 0) + 1 };
}
const armorText = /adds (\d+) to its AC against (?:that|the) attack/i;
const armorOf = f => feature(f, entry => armorText.test(entry.description));
const bonusOf = found => Number(found.description.match(armorText)[1]);
const name = found => found.name.replace(/\s*\(.*\)$/, '');

// Parry of a Knight, Riposte of a Pirate Captain, Whirlwind of Sand of a Mummy Lord.
define({
  id: 'monster-armor', rule: 'A1', name: 'Reakcja z karty: KP', on: 'attack-hit', order: 20,
  offer(f, event) {
    const found = event.target === f && armorOf(f);
    if (!found || /melee attack roll/i.test(found.description) && !event.melee) return null;
    return { gain: { flat: bonusOf(found) }, cost: 'reakcja', text: `${name(found)}: +${bonusOf(found)} KP przeciw temu atakowi.${/teleports up to/i.test(found.description) ? ' Potem teleportacja.' : ''}` };
  },
  use(f, event) {
    const found = armorOf(f), { description } = found, { b } = context();
    spend(f, found);
    raiseArmor(event.r, bonusOf(found));
    say(`${f.name}: ${name(found)} — ${event.r.hit ? 'atak nadal trafia' : 'atak chybia'}.`);
    const answer = !event.r.hit && description.match(/On a miss, .*? makes one (.+?) attack/i);
    if (answer) reactionAttack(f, event.attacker, { title: name(found), reason: found.name, slot: false, only: attack => attack.name === answer[1] });
    const feet = description.match(/teleports up to (\d+) feet/i);
    if (!feet || !teleport(f, Number(feet[1]), name(found)) || !/Blinded condition/i.test(description)) return;
    const near = b.fighters.filter(t => t !== f && alive(t)).map(t => ({ value: t.id, label: t.name }));
    const { values } = ask({ kind: 'form', to: null, about: f.id, title: `${name(found)}: kto jest Blinded (do 5 stóp od nowego miejsca)?`, fields: [several('targets', 'Istoty', near, { min: 0 })] });
    for (const id of values.targets) addMark(b, byId(id), { kind: 'condition', condition: 'blinded', ownerId: f.id, sourceId: f.id, until: 'next-end', name: name(found) });
  },
});
// Protection of a Shield Guardian, for whoever wears its amulet.
const guardianOf = f => feature(f, entry => /wearer gains a \+(\d+) bonus to AC/i.test(entry.description));
define({
  id: 'monster-protection', rule: 'A1', name: 'Protection (Shield Guardian)', on: 'attack-hit', order: 22,
  offer(f, event) {
    const found = event.target !== f && event.attacker !== f && guardianOf(f);
    return found ? { gain: { flat: 5 }, useful: allies(f, event.target), text: `${event.target.name} nosi amulet: +5 KP, także przeciw temu atakowi, do początku następnej tury strażnika.` } : null;
  },
  use(f, event) {
    spend(f, guardianOf(f));
    addMark(context().b, event.target, { kind: 'armor', ownerId: f.id, ac: 5, name: 'Protection' });
    raiseArmor(event.r, 5);
    say(`${f.name}: Protection → ${event.target.name} — ${event.r.hit ? 'atak nadal trafia' : 'atak chybia'}.`);
  },
});
// Burst of Ingenuity of a Sphinx of Wonder, which can be a familiar too.
const rollOf = f => feature(f, entry => /makes an ability check or a saving throw\. Response: .* adds (\d+) to the roll/i.test(entry.description));
defineChange({
  id: 'monster-roll', rule: 'A1', name: 'Burst of Ingenuity', order: 15, kinds: ['save', 'check'],
  who(f, test) {
    const found = !test.success && rollOf(f);
    if (!found) return null;
    const flat = Number(found.description.match(/adds (\d+)/i)[1]);
    return { dir: 1, flat, cost: `reakcja${found.remaining == null ? '' : `, 1 z ${found.remaining} użyć`}`, price: 1.1, facts: test.f === f ? [] : [within(f, test.f, 30)], text: `+${flat} do rzutu.` };
  },
  change: add(f => spend(f, rollOf(f)), 'Burst of Ingenuity'),
});
// Deflect Missile of a Stone Giant.
const physical = ['obuchowe', 'kłute', 'cięte'], less = /reduces the damage it takes from the attack by \d+ \((\d+)d(\d+)(?: \+ (\d+))?\)/i;
const deflectOf = f => feature(f, entry => less.test(entry.description));
define({
  id: 'monster-deflect', rule: 'A1', name: 'Deflect Missile', on: 'damage', order: 40,
  offer(f, event) {
    const victim = event.attack && !event.melee && event.hurt.find(entry => entry.f === f), found = victim && victim.parts.some(part => physical.includes(damageTypeName(part.type))) && deflectOf(f);
    if (!found) return null;
    const [, count, sides, flat = 0] = found.description.match(less).map(Number);
    return { useful: helps(victim, guard => ({ reduction: guard.reduction + 1 })), text: `Obrażenia mniejsze o ${count}k${sides} + ${flat || 0} (średnio ${averageDice(count, sides) + (flat || 0)}).`, victim, count, sides, flat: flat || 0 };
  },
  use(f, event) {
    const { victim, count, sides, flat } = this.offer(f, event), found = deflectOf(f), reduction = rollFor(f, name(found), count, sides) + flat;
    spend(f, found);
    victim.guard.reduction += reduction;
    victim.guard.after.push({ kind: 'monster-deflect', ownerId: f.id, dc: Number(found.description.match(/DC (\d+)/)?.[1] ?? 0), count, sides, flat });
    say(`${f.name}: ${name(found)}, redukcja ${reduction}.`);
  },
});
onDamageDone('monster-deflect', ({ ownerId, dc, count, sides, flat }, note) => {
  const f = byId(ownerId), { b } = context(), targets = b.fighters.filter(t => t.id !== ownerId && alive(t));
  if (note.amount > 0 || !alive(f) || !dc || !targets.length) return;
  const { option, values } = ask({ kind: 'choice', to: f.id, about: 'deflect', title: 'Deflect Missile: obrażenia spadły do 0', pass: true, options: [{ id: 'redirect', name: 'Przekieruj', cost: 'bez kosztu', text: `Cel do 60 stóp: DEX przeciw ST ${dc} albo ${count}k${sides} + ${flat} (Force).`, fields: [select('target', 'Cel', targets.map(t => ({ value: t.id, label: t.name })), note.sourceId ?? undefined)] }] });
  const target = option && byId(values.target);
  if (!target || askSave(target, 'dex', dc, { title: 'Deflect Missile', casterId: f.id }).success) return;
  const amount = rollFor(f, 'Deflect Missile: obrażenia', count, sides) + flat;
  causedBy(f.id, () => context().damage(target, amount, 'moc'));
});
// Unnerving Gaze of a Chain Devil.
const gazeOf = f => feature(f, entry => /starts its turn within (\d+) feet/i.test(entry.description) && /Frightened condition until the end of its turn/i.test(entry.description));
define({
  id: 'monster-gaze', rule: 'A1', name: 'Unnerving Gaze', on: 'turn-start',
  offer(f, { f: mover }) {
    const found = mover !== f && !mover.gazeImmune?.includes(f.id) && gazeOf(f);
    return found ? { useful: !allies(f, mover), facts: [within(f, mover, 30), sees(f, mover), sees(mover, f)], text: `${mover.name}: WIS przeciw ST ${found.description.match(/DC (\d+)/)[1]} albo Frightened do końca tej tury.` } : null;
  },
  use(f, { f: mover }) {
    const found = gazeOf(f), dc = Number(found.description.match(/DC (\d+)/)[1]);
    spend(f, found);
    if (askSave(mover, 'wis', dc, { title: name(found), condition: 'frightened', casterId: f.id }).success) { mover.gazeImmune = [...(mover.gazeImmune ?? []), f.id]; return; }
    addMark(context().b, mover, { kind: 'condition', condition: 'frightened', ownerId: mover.id, sourceId: f.id, until: 'end', name: name(found) });
  },
});
// Marilith: a reaction on every turn of the combat.
onEvent('turn-start', () => { for (const f of context().b.fighters) if (f.reaction && without(f)?.traits?.some(trait => /can take one Reaction on every turn/i.test(trait.description))) f.reaction = ''; });
