import { barbarianSaveTotal } from '../barbarian-features.mjs';
import { automaticSaveFailure, exhaustionPenalty } from '../../shared/conditions.mjs';
import { speciesD20 } from '../../shared/species.mjs';
import { testBonus, testModes } from '../ability-tests.mjs';
import { luckBonus } from '../warlock-features.mjs';
import { check } from '../../shared/errors.mjs';
import { agree, ask, context } from './flow.mjs';
import { dice } from './questions.mjs';
import { resultTest } from './tests.mjs';
import { confirmed } from './facts.mjs';
import { openWindow, reactions } from './window.mjs';

// Every d20 test passes through these steps: before the roll, two equal dice,
// and the result. "roll" says what is rolled: { kind, f, target, ability }.
export function beforeD20(roll, advantage, disadvantage, declared = []) {
  const original = { advantage: Boolean(advantage), disadvantage: Boolean(disadvantage), bonus: 0, changed: false };
  if (!context()) return original;
  const event = { ...roll, ...original, neutral: false };
  for (const prepare of preparations) prepare(event);
  // Whoever rolls decides about their own abilities together with the roll, so
  // before the result; everybody else is asked now and does not see it.
  for (const id of new Set([].concat(declared ?? []))) {
    const definition = reactions.find(d => d.id === id && d.on.includes('before-roll')), offer = definition?.offer(roll.f, event);
    check(offer, 'Ta zdolność nie pasuje do tego rzutu.');
    agree(confirmed(roll.f, offer.facts, definition.name), `${definition.name}: warunki nie są spełnione, rzut trzeba zadeklarować ponownie.`);
    definition.use(roll.f, event, {});
  }
  openWindow('before-roll', event, { only: other => other.id !== roll.f.id });
  const settled = event.neutral ? { advantage: false, disadvantage: false } : { advantage: event.advantage, disadvantage: event.disadvantage };
  return { ...settled, bonus: event.bonus, event, changed: (settled.advantage !== settled.disadvantage) !== (original.advantage !== original.disadvantage) };
}
// Lasting effects that change a roll before anybody reacts.
const preparations = [];
export const beforeEveryRoll = prepare => preparations.push(prepare);
// The first die stays. A reaction that adds advantage or disadvantage only adds the other one.
export function otherDie(f, body, prepared) {
  if (!prepared.changed || prepared.advantage === prepared.disadvantage || body.roll2 != null) return body;
  const answer = ask({ kind: 'form', to: f.id, title: `${f.name}: druga kość k20 (${prepared.advantage ? 'ułatwienie' : 'utrudnienie'} po reakcji)`, fields: [dice('second', 'Druga kość k20', 1, 20)] });
  return { ...body, roll2: answer.values.second[0] };
}
export function afterDice(f, body, prepared) {
  if (context() && prepared.advantage !== prepared.disadvantage && body.roll != null && body.roll === body.roll2)
    openWindow('same-dice', { f, title: `${f.name}: obie kości pokazują ${body.roll}` }, { only: other => other.id === f.id });
}

// Results of saving throws made at the same time. Reactions change "total" and
// "success"; everybody affected is shown in one window.
const label = { str: 'STR', dex: 'DEX', con: 'CON', int: 'INT', wis: 'WIS', cha: 'CHA' };
export function reviewSaves(results, info = {}) {
  if (!context() || !results.length) return results;
  const kind = info.check ? 'check' : 'save', event = { type: 'saves', results, tests: results.map(result => resultTest(result, kind)), title: info.title ?? 'Wynik rzutu obronnego', ...info,
    detail: () => results.map(r => `${r.f.name}: ${label[r.ability]} ${!r.f.characterId ? '' : Number.isFinite(r.total) ? r.total : 'automatyczna porażka'} — ${r.dc == null ? 'ST zna MG' : r.success ? 'sukces' : 'porażka'}`).join(' · ') };
  openWindow(kind, event);
  openWindow(`${kind}-final`, event);
  return results;
}
// Once everybody has rolled against a spell, the results are reviewed together.
export function finishSpellSaves(b, p) {
  if (p.fanaticalTargetId || p.targets.some(t => t.saved === undefined)) return;
  const results = p.targets.map(t => ({ t, f: b.fighters.find(f => f.id === t.id), ability: p.spec.save, dc: p.dc, conditions: [p.conditionChoice ?? p.spec.condition ?? p.spec.rider].filter(Boolean),
    total: t.total ?? -Infinity, success: t.saved, natural: t.natural, modifier: t.rerollModifier })).filter(result => result.f);
  reviewSaves(results, { title: `Rzuty obronne: ${p.spellName}`, casterId: p.sourceId ?? p.actorId, spell: p.spellId, level: p.castingLevel, pending: p });
  for (const { t, total, success } of results) { t.saved = success; if (Number.isFinite(total)) t.total = total; }
  if (b.pending !== p) return;
  if (!p.spec.half && !p.spec.successRider && p.targets.every(t => t.saved)) b.pending = null;
  else p.stage = 'effect';
}
// A saving throw that a reaction or its effect calls for.
export function askSave(f, ability, dc, { title, condition = null, advantage = false, disadvantage = false, spell = null, casterId = null, review = true } = {}) {
  const { db, b, log } = context();
  const result = { f, ability, dc, conditions: [].concat(condition ?? []), spell, casterId, total: -Infinity, success: false };
  if (automaticSaveFailure(f, ability)) result.automatic = true;
  else {
    check(f.saves?.[ability] != null, `Uzupełnij rzut obronny ${label[ability]} — ${f.name}.`);
    const capture = {};
    const { action } = ask({ kind: 'save', to: f.id, title, ability, dc, condition, advantage, disadvantage });
    // SRD, Saving Throws: a creature may choose to fail without rolling.
    if (action.fail === true) result.automatic = true;
    else result.total = barbarianSaveTotal(db, b, f, ability, { ...action, advantage: advantage || action.advantage === true, disadvantage: disadvantage || action.disadvantage === true, condition }, 0, null, capture, { dc, log });
    if (!result.automatic) Object.assign(result, { natural: capture.roll, modifier: capture.modifier, success: result.total >= dc });
  }
  if (review) reviewSaves([result], { title, spell, casterId });
  log(b, `${f.name}: ${title}, ${label[ability]} — ${result.success ? 'sukces' : 'porażka'}.`);
  return result;
}

// An ability check that a reaction calls for. The GM adds the modifier of a monster.
export function askCheck(f, skill, dc, { title }) {
  const { db, b, log } = context(), body = { kind: 'ability-check', skill };
  const own = f.characterId ? testBonus(db, f, body) : null, modes = own ? testModes(b, f, own.ability, own.skill, body) : { advantage: false, disadvantage: false };
  const { action } = ask({ kind: 'check', to: f.id, title, skill, dc, bonus: own?.bonus ?? null, ...modes });
  const advantage = modes.advantage || action.advantage === true, disadvantage = modes.disadvantage || action.disadvantage === true;
  const first = speciesD20(f, action.roll, action.halflingRoll), second = speciesD20(f, action.roll2, action.halflingRoll2);
  const die = n => Number.isInteger(n) && n >= 1 && n <= 20;
  check(die(first) && (advantage === disadvantage || die(second)), 'Podaj k20 i drugą kość przy ułatwieniu lub utrudnieniu.');
  check(own || Number.isInteger(action.bonus) && Math.abs(action.bonus) <= 40, 'MG podaje modyfikator testu potwora.');
  const natural = advantage === disadvantage ? first : advantage ? Math.max(first, second) : Math.min(first, second);
  const modifier = (own?.bonus ?? action.bonus) - exhaustionPenalty(f) + (f.characterId ? luckBonus(db, f.characterId, action.luckRoll) : 0);
  const result = { f, ability: own?.ability ?? null, skill, dc, natural, modifier, total: natural + modifier, success: natural + modifier >= dc, conditions: [] };
  reviewSaves([result], { title: `${f.name}: ${title}`, check: true });
  log(b, `${f.name}: ${title}, wynik ${result.total} — ${result.success ? 'sukces' : 'porażka'}.`);
  return result;
}
