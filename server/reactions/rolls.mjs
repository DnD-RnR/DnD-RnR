import { canSeeConditionTarget } from '../../shared/conditions.mjs';
import { activeInspiration } from '../bard.mjs';
import { clericResources } from '../cleric.mjs';
import { applyTimedEffect } from '../timed-effects.mjs';
import { endConcentration } from '../concentration.mjs';
import { randomUUID } from 'node:crypto';
import { forceResult } from './attacks.mjs';
import { castable } from './casting.mjs';
import { grantTempHp } from './before-roll.mjs';
import { cuttingFacts } from './defense.mjs';
import { timed } from './effects.mjs';
import { ask, context } from './flow.mjs';
import { sees, within } from './facts.mjs';
import { askSave } from './d20.mjs';
import { dice, rollFor, select } from './questions.mjs';
import { maneuverDice } from './superiority.mjs';
import { failed, passed } from './tests.mjs';
import { allies, alive, bardicDice, byId, canReact, isClass, pool, react, resources, sheet, spellDc, spendBardic, spendPool, turnKey } from './world.mjs';
import { define } from './window.mjs';

// Reactions and other abilities that change a d20 already rolled, before its
// result is settled. "who" says for one test what the ability can do with it:
// { dir, count, sides, flat, cost, price, facts, text }; "pay" takes the cost.
const say = text => { const { b, log } = context(); log(b, text); };
const seesNow = canSeeConditionTarget;
const moments = { attack: ['attack-miss', 'attack-hit'], save: ['save'], check: ['check'] };
const labels = { str: 'STR', dex: 'DEX', con: 'CON', int: 'INT', wis: 'WIS', cha: 'CHA' };
const testName = test => `${test.f.name}: ${test.kind === 'attack' ? 'atak' : `${test.kind === 'save' ? 'rzut obronny' : 'test'} ${labels[test.ability] ?? ''}`.trim()}`;

export function defineChange({ kinds = ['attack', 'save', 'check'], who, change, pay, ...definition }) {
  const usable = (f, event) => event.tests.filter(test => kinds.includes(test.kind) && test.need() < Infinity).flatMap(test => {
    const spec = who(f, test, event);
    return spec ? [{ test, spec }] : [];
  });
  const picked = (f, event, values) => { const all = usable(f, event); return all.find(({ test }) => test.id === values.test) ?? all[0]; };
  define({
    ...definition, on: kinds.flatMap(kind => moments[kind]),
    offer(f, event) {
      const all = usable(f, event);
      if (!all.length) return null;
      const { spec } = all[0], sided = all.filter(({ test, spec }) => spec.helps ?? (spec.dir > 0) === allies(f, test.f));
      const useful = sided.length > 0;
      return { useful, cost: spec.cost, price: spec.price, text: all.length > 1 && spec.manyText || spec.text, tests: (useful ? sided : all).map(({ test }) => test.id), gain: { flat: spec.flat, count: spec.count, sides: spec.sides, reroll: spec.reroll }, fields: [...(spec.fields ?? []), ...(all.length > 1 ? [select('test', 'Który rzut', all.map(({ test }) => ({ value: test.id, label: testName(test) })), (sided[0] ?? all[0]).test.id)] : [])],
        facts: values => picked(f, event, values).spec.facts };
    },
    use(f, event, values) {
      const { test, spec } = picked(f, event, values);
      const before = test.success;
      if (change(f, test, spec, event, values) === false) return;
      say(`${f.name}: ${definition.name}${test.f === f ? '' : ` → ${test.f.name}`}${test.success == null ? '' : `, ${verdict(test, before)}`}.`);
    },
  });
}
const verdict = (test, before) => test.kind === 'attack' ? test.success ? 'atak trafia' : 'atak chybia' : `${test.success ? 'sukces' : 'porażka'}${test.success === before ? ' (bez zmiany)' : ''}`;
// A die or a number added to the total.
export const add = (pay, title) => (f, test, spec) => {
  const rolled = spec.count ? rollFor(f, title, spec.count, spec.sides) : 0;
  pay(f, test);
  test.raise(spec.dir * (rolled + (spec.flat ?? 0)));
};
// One die is rolled again. With Disadvantage the other die still counts.
const near = (f, test, feet) => test.f === f ? [] : [within(f, test.f, feet), sees(f, test.f)];

defineChange({
  id: 'bardic-inspiration', rule: 'R70', name: 'Bardic Inspiration', order: 10,
  who(f, test) {
    const die = test.f === f && failed(test) && f.characterId && activeInspiration(resources(f))?.die;
    return die ? { dir: 1, count: 1, sides: die, cost: `kość inspiracji k${die}, bez reakcji`, price: 0.6, text: `+k${die} do wyniku.` } : null;
  },
  change: add(f => resources(f, state => { delete state.bardicInspiration; }), 'Bardic Inspiration'),
});
defineChange({
  id: 'precision-attack', rule: 'R17', name: 'Precision Attack', order: 10, kinds: ['attack'],
  who(f, test, event) {
    const dice = test.f === f && !test.success && event.weapon && !event.r.maneuver && maneuverDice(f, 'precision-attack');
    return dice ? { dir: 1, count: 1, sides: dice.sides, cost: `${dice.cost}, bez reakcji`, price: 0.4 + dice.price, fields: dice.fields, text: `+k${dice.sides} do ataku. Jeden manewr na atak.` } : null;
  },
  change(f, test, spec, event, values) {
    const rolled = rollFor(f, 'Precision Attack', 1, maneuverDice(f, 'precision-attack').spend(values));
    event.r.maneuver = 'precision-attack';
    event.r.pending.maneuver = 'precision-attack';
    test.raise(rolled);
  },
});
// The die is spent only when it helps.
defineChange({
  id: 'peerless-skill', rule: 'R15', name: 'Peerless Skill', order: 10, kinds: ['attack', 'check'],
  who(f, test, event) {
    const { die, remaining } = bardicDice(f);
    if (test.f !== f || !failed(test) || !f.bard?.peerlessSkill || !remaining || !canReact(f)) return null;
    return { dir: 1, count: 1, sides: die, cost: 'reakcja; kość Bardic Inspiration tylko przy sukcesie', price: 1.1, text: `+k${die} do wyniku.` };
  },
  change(f, test, spec) {
    const rolled = rollFor(f, 'Peerless Skill', 1, spec.sides);
    react(f, 'Peerless Skill');
    test.raise(rolled);
    if (test.success !== false) spendBardic(f); else test.raise(-rolled);
  },
});
const channel = f => {
  const own = isClass(f, 'Cleric', 3, 'War Domain') && sheet(f);
  return own ? clericResources(own.character, resources(f), own.stats.spells?.choices) : null;
};
defineChange({
  id: 'guided-strike', rule: 'R23', name: 'Guided Strike', order: 20, kinds: ['attack'],
  who(f, test) {
    const own = test.f === f, uses = !test.success && (own || canReact(f)) && channel(f)?.channelRemaining;
    return uses ? { dir: 1, flat: 10, cost: `${own ? 'bez reakcji' : 'reakcja'}, 1 z ${uses} Channel Divinity`, price: own ? 1 : 1.8, facts: own ? [] : [within(f, test.f, 30)], text: '+10 do ataku.' } : null;
  },
  change: add((f, test) => {
    if (test.f !== f) react(f, 'Guided Strike');
    resources(f, state => { state.clericChannelSpent = (state.clericChannelSpent ?? 0) + 1; });
  }),
});
defineChange({
  id: 'bend-luck', rule: 'R37', name: 'Bend Luck', order: 30,
  who(f, test) {
    const points = test.f !== f && canReact(f) && isClass(f, 'Sorcerer', 6, 'Wild Magic Sorcery') && pool(f, 'sorcery');
    if (!points?.remaining || !seesNow(f, test.f)) return null;
    const dir = test.success == null ? allies(f, test.f) ? 1 : -1 : test.success ? -1 : 1;
    return { dir, count: 1, sides: 4, cost: `reakcja, 1 z ${points.remaining} Sorcery Points`, price: 1.4, facts: [sees(f, test.f)], text: `${dir > 0 ? '+' : '−'}k4 do rzutu.`, manyText: '±k4 do jednego z rzutów.' };
  },
  change: add(f => { react(f, 'Bend Luck'); spendPool(f, 'sorcery'); }, 'Bend Luck'),
});
defineChange({
  id: 'improve-fate', rule: 'C', name: 'Improve Fate', order: 30,
  who(f, test) {
    if (!f.epicBoons?.includes('Boon of Fate') || !alive(f) || resources(f).epicFateUsed) return null;
    const dir = test.success == null ? allies(f, test.f) ? 1 : -1 : test.success ? -1 : 1;
    return { dir, count: 2, sides: 4, cost: 'jedno użycie, bez reakcji', price: 0.9, facts: [within(f, test.f, 60)], text: `${dir > 0 ? '+' : '−'}2k4 do rzutu.`, manyText: '±2k4 do jednego z rzutów.' };
  },
  change: add(f => resources(f, state => { state.epicFateUsed = true; }), 'Improve Fate'),
});
defineChange({
  id: 'cutting-words-check', rule: 'R15', name: 'Cutting Words', order: 30, kinds: ['check'],
  who(f, test) {
    const { die, remaining } = bardicDice(f);
    if (test.f === f || !passed(test) || !f.bard?.cuttingWords || !remaining || !canReact(f) || !seesNow(f, test.f)) return null;
    return { dir: -1, count: 1, sides: die, cost: `reakcja, 1 z ${remaining} Bardic Inspiration`, price: 1.5, facts: cuttingFacts(f, test.f), text: `−k${die} od wyniku testu.` };
  },
  change: add(f => { react(f, 'Cutting Words'); spendBardic(f); }, 'Cutting Words'),
});
defineChange({
  id: 'arcane-omens', rule: 'R63', name: 'Helpful Premonition (Arcane Omens)', order: 30, kinds: ['save'],
  who(f, test) {
    const uses = failed(test) && canReact(f) && (test.f === f || seesNow(f, test.f)) && pool(f, 'arcane-omens');
    return uses?.remaining ? { dir: 1, count: 1, sides: 4, cost: `reakcja, 1 z ${uses.remaining} użyć`, price: 1.2, facts: near(f, test, 30), text: '+k4 do rzutu obronnego.' } : null;
  },
  change: add(f => { react(f, 'Arcane Omens'); spendPool(f, 'arcane-omens'); }, 'Arcane Omens'),
});
defineChange({
  id: 'transmuted-anatomy', rule: 'R64', name: 'Transmuted Anatomy', order: 20, kinds: ['save'],
  who(f, test) {
    const uses = test.f === f && test.ability === 'con' && failed(test) && canReact(f) && pool(f, 'transmuted-anatomy');
    return uses?.remaining ? { dir: 1, count: 1, sides: 4, cost: `reakcja, 1 z ${uses.remaining} użyć`, price: 1.2, text: '+k4 do rzutu na CON.' } : null;
  },
  change: add(f => { react(f, 'Transmuted Anatomy'); spendPool(f, 'transmuted-anatomy'); }, 'Transmuted Anatomy'),
});
const mindConditions = ['charmed', 'frightened', 'fear', 'hypnotic-pattern'];
const against = (test, kinds) => test.conditions.some(kind => kinds.includes(kind));
defineChange({
  id: 'steel-yourself', rule: 'R65', name: 'Steel Yourself (Survivor)', order: 20, kinds: ['save'],
  who(f, test) {
    const uses = test.f === f && failed(test) && against(test, mindConditions) && canReact(f) && pool(f, 'steel-yourself');
    return uses?.remaining ? { dir: 1, flat: f.proficiency, cost: 'reakcja, jedyne użycie do długiego odpoczynku', price: 1.5, text: `+${f.proficiency} do rzutu obronnego.` } : null;
  },
  change: add(f => { react(f, 'Steel Yourself'); spendPool(f, 'steel-yourself'); }),
});

// A test rolled again. The new number has to be used.
const again = { reroll: true };
const oneDie = (f, title) => rollFor(f, title, 1, 20, 'Nowy wynik k20');
export function twoDice(f, title) {
  const { values: { roll } } = ask({ kind: 'form', to: f.id, title, fields: [dice('roll', 'Dwie kości k20 (ułatwienie)', 2, 20)] });
  return Math.max(...roll);
}
defineChange({
  id: 'living-legend-save', rule: 'R42', name: 'Living Legend: przerzut', order: 40, kinds: ['save'],
  who(f, test) {
    if (test.f !== f || !failed(test) || !timed(f, 'living-legend') || !canReact(f)) return null;
    return { dir: 1, ...again, helps: true, cost: 'reakcja', price: 1, text: 'Rzut obronny od nowa; nowy wynik obowiązuje.' };
  },
  change(f, test) { const die = oneDie(f, 'Living Legend'); react(f, 'Living Legend'); test.setDie(die); },
});
defineChange({
  id: 'countercharm', rule: 'R16', name: 'Countercharm', order: 40, kinds: ['save'],
  who(f, test) {
    if (!failed(test) || !against(test, mindConditions) || !f.bard?.countercharm || !canReact(f)) return null;
    return { dir: 1, reroll: 'advantage', cost: 'reakcja', price: 1, facts: test.f === f ? [] : [within(f, test.f, 30)], text: 'Rzut obronny od nowa, z ułatwieniem.' };
  },
  change(f, test) { const die = twoDice(test.f, `Countercharm (${f.name}): nowy rzut`); react(f, 'Countercharm'); test.setDie(die); },
});
defineChange({
  id: 'reweave-fate', rule: 'R50', name: 'Reweave Fate', order: 60,
  who(f, test) {
    const spell = failed(test) && (test.f === f || seesNow(f, test.f)) && castable(f, 'reweave-fate');
    return spell ? { ...spell, dir: 1, reroll: 'advantage', spell, facts: near(f, test, 60), text: 'Rzut od nowa z ułatwieniem; nowy wynik obowiązuje. Sukces daje też 6k10 tymczasowych PW.' } : null;
  },
  change(f, test, spec, event, values) {
    // One's own roll needs nobody else's consent.
    const { option } = test.f === f ? { option: 'accept' } : ask({ kind: 'choice', to: test.f.id, about: 'reweave', title: `${f.name} proponuje Reweave Fate`, pass: true, options: [{ id: 'accept', name: 'Przyjmij', cost: 'bez kosztu', text: 'Rzucasz jeszcze raz z ułatwieniem i musisz przyjąć nowy wynik.' }] });
    if (!option) { say(`${test.f.name} nie przyjmuje Reweave Fate, bez kosztu.`); return false; }
    if (!spec.spell.cast(values)) return false;
    test.setDie(twoDice(test.f, 'Reweave Fate: nowy rzut'));
    const won = test.success ?? ask({ kind: 'facts', about: test.f.id, title: 'Reweave Fate', facts: [`Nowy rzut (${test.f.name}) jest udany.`] }).yes;
    if (won) grantTempHp(test.f, rollFor(f, 'Reweave Fate: tymczasowe PW', 6, 10), f, 'Reweave Fate');
  },
});
defineChange({
  id: 'moment-of-prescience', rule: 'R51', name: 'Moment of Prescience', order: 60,
  who(f, test) {
    const spell = test.f === f && failed(test) && castable(f, 'moment-of-prescience');
    // Twenty on the die hits always, but a save or a check still needs its total.
    return spell ? { ...spell, dir: 1, spell, flat: test.kind === 'attack' ? 100 : 20 - (test.natural ?? 1), text: 'Kość pokazuje 20; modyfikatory liczą się jak zwykle.' } : null;
  },
  change(f, test, spec, event, values) { if (!spec.spell.cast(values)) return false; test.setDie(20); },
});

// A miss that simply becomes a hit.
define({
  id: 'peerless-aim', rule: 'C', name: 'Peerless Aim', on: 'attack-miss', order: 15,
  offer: (f, event) => event.attacker === f && !f.epicProwessUsed && f.epicBoons?.includes('Boon of Combat Prowess') && event.r.forced !== false
    ? { useful: true, chance: 1, price: 0.5, cost: 'raz na rundę, bez reakcji', text: 'Pudło staje się trafieniem.' } : null,
  use(f, event) { f.epicProwessUsed = true; forceResult(event.r, true); say(`${f.name}: Peerless Aim — trafienie.`); },
}, {
  id: 'unerring-strike', rule: 'R42', name: 'Living Legend: Unerring Strike', on: 'attack-miss', order: 15,
  offer: (f, event) => event.attacker === f && event.weapon && event.r.forced !== false && timed(f, 'living-legend') && turnKey().endsWith(`:${f.id}`) && f.unerringTurn !== turnKey()
    ? { useful: true, chance: 1, price: 0.4, cost: 'raz w twojej turze, bez reakcji', text: 'Pudło bronią staje się trafieniem.' } : null,
  use(f, event) { f.unerringTurn = turnKey(); forceResult(event.r, true); say(`${f.name}: Unerring Strike — trafienie.`); },
});

define({
  id: 'mooncloak-liberation', rule: 'R57', name: 'Liberation (Mooncloak)', on: 'save', order: 50,
  offer(f, event) {
    const own = event.results?.find(result => result.f === f && result.success !== true), cloak = own && canReact(f) && timed(f, 'alustriel-s-mooncloak');
    if (!cloak || cloak.sourceFighterId !== f.id || !(own.conditions ?? []).some(kind => ['frightened', 'fear', 'grappled', 'restrained', 'web', 'entangle'].includes(kind))) return null;
    const others = context().b.fighters.filter(other => other !== f && timed(other, 'alustriel-s-mooncloak')?.castingId === cloak.castingId).map(other => other.name);
    return { useful: true, chance: 1, cost: 'reakcja i koniec czaru', price: 5, text: `Rzut obronny jest udany. Tracicie osłonę (+2 KP i DEX) i odporności${others.length ? `; chronieni: ${others.join(', ')}` : ''}.` };
  },
  use(f, event) {
    const result = event.results.find(result => result.f === f);
    react(f, 'Mooncloak: Liberation');
    Object.assign(result, { success: true, settled: true });
    endConcentration(context().db, f);
    say(`${f.name}: Liberation — sukces, Alustriel’s Mooncloak się kończy.`);
  },
});

// Two equal dice. The spell itself is an ordinary effect with a duration.
define({
  id: 'entropic-embrace', rule: 'R46', name: 'Entropic Embrace', on: 'same-dice', order: 50,
  offer(f) {
    const spell = !timed(f, 'entropic-embrace') && castable(f, 'entropic-embrace');
    return spell ? { ...spell, useful: true, text: 'Przez minutę: udane rzuty na koncentrację, lekka zasłona i raz w turze k4 więcej obrażeń nekrotycznych albo leczenia.' } : null;
  },
  use(f, event, values) {
    const cast = castable(f, 'entropic-embrace').cast(values);
    if (cast) lasting(f, f, cast.spell, cast.level, cast);
  },
});
export function lasting(source, target, spell, level, { castingId = randomUUID(), ...options } = {}) {
  const { db, b } = context();
  applyTimedEffect(db, b, source, target, spell, level, castingId, options);
  if (!target.characterId) return;
  target.timedEffects = resources(target).activeEffects;
}

// A successful save against Charmed or Frightened turned against somebody else.
define({
  id: 'beguiling-twist', rule: 'R33', name: 'Beguiling Twist', on: 'save-final', order: 50,
  offer(f, event) {
    if (!canReact(f) || !isClass(f, 'Ranger', 7, 'Fey Wanderer')) return null;
    const saved = event.results.filter(result => result.success === true && (result.conditions ?? []).some(kind => mindConditions.includes(kind)) && (result.f === f || seesNow(f, result.f)));
    const targets = saved.length ? context().b.fighters.filter(other => other !== f && alive(other) && seesNow(f, other) && saved.some(result => result.f !== other)) : [];
    if (!targets.length) return null;
    const enemies = targets.filter(target => !allies(f, target));
    return { useful: enemies.length > 0, cost: 'reakcja', fields: [select('target', 'Cel', targets.map(target => ({ value: target.id, label: target.name })), (enemies[0] ?? targets[0]).id),
      select('condition', 'Stan', [{ value: 'charmed', label: 'Charmed' }, { value: 'frightened', label: 'Frightened' }])],
    facts: values => [...(saved.some(result => result.f === f) ? [] : [within(f, saved[0].f, 120), sees(f, saved[0].f)]), within(f, byId(values.target), 120), sees(f, byId(values.target))],
    text: `Inna istota do 120 stóp rzuca na WIS przeciw ST ${spellDc(f, 'wis')}; porażka to wybrany stan na minutę, z rzutem na końcu każdej jej tury.` };
  },
  use(f, event, values) {
    const target = byId(values.target);
    react(f, 'Beguiling Twist');
    if (askSave(target, 'wis', spellDc(f, 'wis'), { title: 'Beguiling Twist', condition: values.condition, casterId: f.id }).success) return;
    lasting(f, target, { id: 'beguiling-twist', name: 'Beguiling Twist' }, 0, { condition: values.condition, dc: spellDc(f, 'wis') });
    say(`${f.name}: Beguiling Twist → ${target.name}, ${values.condition} do minuty.`);
  },
});
