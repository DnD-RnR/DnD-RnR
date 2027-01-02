import { canSeeConditionTarget } from '../../shared/conditions.mjs';
import { gainTempHp } from '../../shared/temp-hp.mjs';
import { beforeEveryRoll } from './d20.mjs';
import { context } from './flow.mjs';
import { confirmed, isKnown, sees, within } from './facts.mjs';
import { addMark, dropMarks, hasMark, marksOf } from './marks.mjs';
import { rollFor, tick } from './questions.mjs';
import { allies, byId, canReact, holdsShield, isClass, mod, pool, react, resources, sheet, spendPool } from './world.mjs';
import { define } from './window.mjs';

// Reactions before a d20 is rolled, once the target of the test is known.
const say = text => { const { b, log } = context(); log(b, text); };
const seesNow = canSeeConditionTarget;
const worse = event => { event.disadvantage = true; };
// "watch" says whose rolls of which kind may interest the creature, so that the
// dice are not thrown before it has decided. It never forbids anything by itself.
const everyRoll = ['attack', 'save', 'check'];
const sway = event => event.neutral ? 0 : Number(event.advantage) - Number(event.disadvantage);

// Protection lasts as long as the two stay close. After either of them moves the
// GM is asked again, and the effect ends when they are apart.
beforeEveryRoll(event => {
  if (event.kind !== 'attack') return;
  for (const mark of marksOf(event.target, 'guarded')) {
    const guardian = byId(mark.ownerId), near = guardian && within(guardian, event.target, 5);
    if (!guardian || !isKnown(near) && !confirmed(guardian, [near], 'Protection trwa', { byGm: false })) { dropMarks(event.target, other => other === mark); continue; }
    worse(event);
  }
  if (hasMark(event.f, 'next-attack')) { event.advantage = true; dropMarks(event.f, mark => mark.kind === 'next-attack'); }
  if (hasMark(event.target, 'open-to-attack')) { event.advantage = true; dropMarks(event.target, mark => mark.kind === 'open-to-attack'); }
  for (const mark of marksOf(event.f, 'taunted')) if (mark.ownerId !== event.target.id) worse(event);
  for (const mark of marksOf(event.target, 'exposed')) if (mark.sourceId !== event.f.id) { event.advantage = true; dropMarks(event.target, other => other === mark); }
});

define({
  id: 'protection', rule: 'R10', name: 'Protection', on: 'before-roll', order: 30,
  watch: f => canReact(f) && sheet(f)?.styles.includes('protection') && holdsShield(f) && { kinds: ['attack'], whose: roller => !allies(f, roller) },
  offer(f, event) {
    const { target, f: attacker } = event;
    if (event.kind !== 'attack' || target === f || attacker === f || !canReact(f) || !sheet(f)?.styles.includes('protection') || !holdsShield(f) || !seesNow(f, attacker)) return null;
    return { useful: allies(f, target) && !event.disadvantage, facts: [within(f, target, 5), sees(f, attacker)], text: `Utrudnienie ataków przeciw: ${target.name}, do początku twojej następnej tury, dopóki stoicie do 5 stóp od siebie.` };
  },
  use(f, event) {
    react(f, 'Protection');
    addMark(context().b, event.target, { kind: 'guarded', ownerId: f.id, name: `Protection (${f.name})` });
    worse(event);
    say(`${f.name}: Protection — ${event.f.name} atakuje z utrudnieniem.`);
  },
});

define({
  id: 'warding-flare', rule: 'R22', name: 'Warding Flare', on: 'before-roll', order: 30,
  watch: f => canReact(f) && pool(f, 'warding-flare')?.remaining > 0 && { kinds: ['attack'], whose: roller => !allies(f, roller) },
  offer(f, event) {
    const { target, f: attacker } = event, uses = event.kind === 'attack' && attacker !== f && canReact(f) && pool(f, 'warding-flare');
    if (!uses?.remaining || !seesNow(f, attacker)) return null;
    const improved = isClass(f, 'Cleric', 6), gains = 12 + mod(f, 'wis') > (target.tempHp ?? 0);
    return { useful: allies(f, target) && !allies(f, attacker) && (!event.disadvantage || improved && gains), cost: `reakcja, 1 z ${uses.remaining} użyć`, price: 1.2, facts: [within(f, attacker, 30), sees(f, attacker)],
      fields: improved ? [tick('guard', `2k6 + ${mod(f, 'wis')} tymczasowych PW: ${target.name}`, true)] : [], text: `Utrudnienie tego ataku${improved ? ' i tymczasowe PW dla celu' : ''}.` };
  },
  use(f, event, values) {
    react(f, 'Warding Flare');
    spendPool(f, 'warding-flare');
    worse(event);
    say(`${f.name}: Warding Flare — ${event.f.name} atakuje z utrudnieniem.`);
    if (!values.guard) return;
    grantTempHp(event.target, rollFor(f, 'Improved Warding Flare: tymczasowe PW', 2, 6) + mod(f, 'wis'), f, 'Improved Warding Flare');
  },
});
export function grantTempHp(target, amount, source, name) {
  const { db, persistVitals } = context(), gained = gainTempHp(target, Math.max(0, amount), null, { name });
  persistVitals(db, target);
  say(`${source.name}: ${name} → ${target.name}, ${gained ? `${amount} tymczasowych PW` : `${amount} tymczasowych PW, zostaje większa dotychczasowa pula`}.`);
}

define({
  id: 'shadowy-dodge', rule: 'R71', name: 'Shadowy Dodge', on: 'before-roll', order: 30,
  watch: f => canReact(f) && isClass(f, 'Ranger', 15, 'Gloom Stalker') && { kinds: ['attack'], whose: roller => roller !== f },
  offer(f, event) {
    if (event.kind !== 'attack' || event.target !== f || !canReact(f) || !isClass(f, 'Ranger', 15, 'Gloom Stalker')) return null;
    return { useful: true, text: 'Utrudnienie tego ataku. Po jego rozliczeniu możesz teleportować się do 30 stóp.' };
  },
  use(f, event) {
    const { b } = context();
    react(f, 'Shadowy Dodge');
    worse(event);
    (b.postponed ??= []).push({ type: 'after-attack', actorId: f.id });
    say(`${f.name}: Shadowy Dodge — ${event.f.name} atakuje z utrudnieniem.`);
  },
});

define({
  id: 'restore-balance', rule: 'R38', name: 'Restore Balance', on: 'before-roll', order: 40,
  watch: f => canReact(f) && pool(f, 'restore-balance')?.remaining > 0 && { kinds: everyRoll, whose: () => true },
  offer(f, event) {
    const uses = canReact(f) && pool(f, 'restore-balance'), way = sway(event);
    if (!uses?.remaining || event.f !== f && !seesNow(f, event.f)) return null;
    return { useful: way !== 0 && (way > 0) !== allies(f, event.f), cost: `reakcja, 1 z ${uses.remaining} użyć`, price: 1.2, facts: [within(f, event.f, 60), sees(f, event.f)],
      text: `Ten rzut (${event.f.name}) odbywa się bez ${way < 0 ? 'utrudnienia' : 'ułatwienia'}.` };
  },
  use(f, event) {
    react(f, 'Restore Balance');
    spendPool(f, 'restore-balance');
    event.neutral = true;
    say(`${f.name}: Restore Balance — rzut bez ułatwień i utrudnień: ${event.f.name}.`);
  },
});

define({
  id: 'cosmic-omen', rule: 'R45', name: 'Cosmic Omen', on: 'before-roll', order: 40,
  watch: f => canReact(f) && resources(f).cosmicOmen && pool(f, 'cosmic-omen')?.remaining > 0 && { kinds: everyRoll, whose: roller => (resources(f).cosmicOmen === 'weal') === allies(f, roller) },
  offer(f, event) {
    const uses = canReact(f) && pool(f, 'cosmic-omen'), omen = uses?.remaining && resources(f).cosmicOmen;
    if (!omen || event.f !== f && !seesNow(f, event.f)) return null;
    return { useful: (omen === 'weal') === allies(f, event.f), cost: `reakcja, 1 z ${uses.remaining} użyć`, price: 1.2, facts: [within(f, event.f, 30), sees(f, event.f)],
      text: `${omen === 'weal' ? 'Weal: +' : 'Woe: −'}k6 do tego rzutu (${event.f.name}).` };
  },
  use(f, event) {
    const weal = resources(f).cosmicOmen === 'weal', rolled = rollFor(f, `${f.name}: Cosmic Omen`, 1, 6);
    react(f, 'Cosmic Omen');
    spendPool(f, 'cosmic-omen');
    event.bonus += weal ? rolled : -rolled;
    say(`${f.name}: Cosmic Omen (${weal ? 'Weal' : 'Woe'}) → ${event.f.name}, ${weal ? '+' : '−'}${rolled}.`);
  },
});
