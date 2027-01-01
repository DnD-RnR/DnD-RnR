import { barbarianSaveTotal } from '../barbarian-features.mjs';
import { automaticSaveFailure, exhaustionPenalty } from '../../shared/conditions.mjs';
import { speciesD20 } from '../../shared/species.mjs';
import { knowledgeBonus, testBonus, testModes } from '../ability-tests.mjs';
import { luckBonus } from '../warlock-features.mjs';
import { check } from '../../shared/errors.mjs';
import { ask, context, declaredDice, diceStay, questionsAsked } from './flow.mjs';
import { dice } from './questions.mjs';
import { strongestEffects, timedSkillBonus } from '../../shared/timed-effects.mjs';
import { isParty } from '../../shared/sides.mjs';
import { openSource } from '../battle/secrets.mjs';
import { resultTest } from './tests.mjs';
import { marksOf } from './marks.mjs';
import { openWindow, reactions } from './window.mjs';

// Every d20 test passes through these steps: it is declared, others react before
// the roll, the dice are thrown, two equal dice, and the result. "roll" says what
// is rolled: { kind, f, target, ability, title }.
export function beforeD20(roll, advantage, disadvantage) {
  const original = { advantage: Boolean(advantage), disadvantage: Boolean(disadvantage), bonus: 0, changed: false, asked: false, roll };
  if (!context()) return original;
  const event = { ...roll, ...original, neutral: false }, already = questionsAsked();
  for (const prepare of preparations) prepare(event);
  // The moment before the roll is over once its dice have counted.
  if (!diceStay(rollId(roll))) openWindow('before-roll', event);
  const settled = event.neutral ? { advantage: false, disadvantage: false } : { advantage: event.advantage, disadvantage: event.disadvantage };
  return { ...settled, bonus: event.bonus, event, roll, asked: questionsAsked() > already, changed: (settled.advantage !== settled.disadvantage) !== (original.advantage !== original.disadvantage) };
}
const rollId = roll => `${roll.f.id}:${roll.kind}:${roll.title}`;
// Lasting effects that change a roll before anybody reacts.
const preparations = [];
export const beforeEveryRoll = prepare => preparations.push(prepare);
// The dice of a test. They are thrown only after everybody has decided, so dice
// sent together with the declaration count only when nobody was asked before the
// roll. "rollLater" declares a roll without dice. Nothing but dice is taken from the answer.
const diceKeys = ['roll', 'roll2', 'halflingRoll', 'halflingRoll2', 'blessRoll', 'baneRoll', 'mindSliverRoll', 'luckRoll', 'indomitableRoll', 'indomitableRoll2', 'fanaticalRoll', 'fanaticalRoll2', 'knowledgeRoll'];
// A declaration that has to wait, for example for a save against Sanctuary.
export const withoutDice = body => context() ? { ...Object.fromEntries(Object.entries(body).filter(([key]) => !diceKeys.includes(key))), rollLater: true } : body;
export function throwDice(f, body, prepared) {
  if (!context()) return body;
  const { roll, advantage, disadvantage, bonus } = prepared, id = rollId(roll);
  if (body.roll != null && diceStay(id) || !prepared.asked && body.rollLater !== true) { if (body.roll != null) declaredDice(id); return otherDie(f, body, prepared); }
  const { action } = ask({ kind: 'roll', to: f.id, title: roll.title.replace(/ — przed rzutem$/, ''), roll: roll.kind, ability: roll.ability ?? null, skill: roll.skill, death: roll.death || undefined, advantage, disadvantage, bonus, dice: advantage === disadvantage ? 1 : 2 });
  return { ...withoutDice(body), ...Object.fromEntries(diceKeys.filter(key => action[key] != null).map(key => [key, action[key]])) };
}
// An effect that needs nobody's decision can still change how many dice there are. The first die stays.
function otherDie(f, body, prepared) {
  if (!prepared.changed || prepared.advantage === prepared.disadvantage || body.roll2 != null) return body;
  const answer = ask({ kind: 'form', to: f.id, title: `${f.name}: druga kość k20 (${prepared.advantage ? 'ułatwienie' : 'utrudnienie'} po wcześniejszym efekcie)`, fields: [dice('second', 'Druga kość k20', 1, 20)] });
  return { ...body, roll2: answer.values.second[0] };
}
// The whole test at once, for rolls without special rules. Returns the natural
// number and the body with the dice.
export function rollD20(f, body, roll, advantage, disadvantage) {
  const prepared = beforeD20({ ...roll, f }, advantage, disadvantage);
  body = throwDice(f, body, prepared);
  const first = speciesD20(f, body.roll, body.halflingRoll), second = speciesD20(f, body.roll2, body.halflingRoll2), one = prepared.advantage === prepared.disadvantage;
  check(die(first) && (one || die(second)), 'Podaj k20 i drugą kość przy ułatwieniu lub utrudnieniu.');
  afterDice(f, body, prepared);
  return { body, prepared, natural: one ? first : prepared.advantage ? Math.max(first, second) : Math.min(first, second) };
}
const die = n => Number.isInteger(n) && n >= 1 && n <= 20;
// Whose rolls somebody may still want to change before the dice are thrown. Their
// forms ask for the dice only after the declaration. Only a hint for the interface:
// throwDice() above guards the order in every case.
export function rollsLater() {
  const { b } = context(), found = {};
  const add = (roller, kinds) => { if (kinds?.length) found[roller.id] = [...new Set([...(found[roller.id] ?? []), ...kinds])]; };
  for (const f of b.fighters.filter(f => f.characterId)) for (const definition of reactions.filter(d => d.watch && !f.mutedReactions?.includes(d.id))) {
    const watch = definition.watch(f);
    if (watch) for (const roller of b.fighters) if (f.askAlways || watch.whose(roller)) add(roller, watch.kinds);
  }
  for (const target of b.fighters) if (marksOf(target, 'guarded').length) for (const roller of b.fighters) if (roller !== target) add(roller, ['attack']);
  // A save against Sanctuary comes before the attack roll too.
  for (const target of b.fighters) if (target.timedEffects?.some(effect => effect.spellId === 'sanctuary')) for (const roller of b.fighters) if (roller !== target) add(roller, ['attack']);
  // A die that joins the test, like the one of Guidance.
  for (const f of b.fighters) if (strongestEffects(f.timedEffects).some(effect => effect.modifiers.checkDie)) add(f, ['check']);
  return found;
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
  if (secretDc(info)) for (const result of results) result.secretDc = true;
  const kind = info.check ? 'check' : 'save', event = { type: 'saves', results, tests: results.map(result => resultTest(result, kind)), title: info.title ?? 'Wynik rzutu obronnego', ...info,
    detail: () => results.map(r => `${r.f.name}: ${label[r.ability]} ${!isParty(r.f) ? '' : Number.isFinite(r.total) ? r.total : 'automatyczna porażka'} — ${r.dc == null ? 'ST zna MG' : r.success ? 'sukces' : 'porażka'}`).join(' · ') };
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
// A DC is known only to the GM unless it comes from the party or the rules state it
// ("openDc"). "dcFrom" names whose DC it is when nobody cast a spell.
const secretDc = ({ openDc = false, dcFrom = null, casterId = null }) => !openDc && !openSource(context().b, { sourceId: dcFrom ?? casterId });
// A saving throw that a reaction or its effect calls for.
export function askSave(f, ability, dc, { title, condition = null, advantage = false, disadvantage = false, spell = null, casterId = null, dcFrom = null, openDc = false, review = true } = {}) {
  const { db, b, log } = context();
  const result = { f, ability, dc, conditions: [].concat(condition ?? []), spell, casterId, total: -Infinity, success: false };
  if (automaticSaveFailure(f, ability)) result.automatic = true;
  else {
    check(f.saves?.[ability] != null, `Uzupełnij rzut obronny ${label[ability]} — ${f.name}.`);
    const capture = {};
    const { action } = ask({ kind: 'save', to: f.id, title, ability, dc, secretDc: secretDc({ openDc, dcFrom, casterId }) || undefined, condition, advantage, disadvantage });
    // SRD, Saving Throws: a creature may choose to fail without rolling.
    if (action.fail === true) result.automatic = true;
    else result.total = barbarianSaveTotal(db, b, f, ability, { ...action, advantage: advantage || action.advantage === true, disadvantage: disadvantage || action.disadvantage === true, condition }, 0, null, capture, { dc, log });
    if (!result.automatic) Object.assign(result, { natural: capture.roll, modifier: capture.modifier, success: result.total >= dc });
  }
  if (review) reviewSaves([result], { title, spell, casterId, dcFrom, openDc });
  log(b, `${f.name}: ${title}, ${label[ability]} — ${result.success ? 'sukces' : 'porażka'}.`);
  return result;
}

// An ability check that a reaction calls for. The GM adds the modifier of a monster.
// "then" is what a success means, for an ability that changes the result later.
export function askCheck(f, skill, dc, { title, openDc = true, dcFrom = null, test = {}, then = null } = {}) {
  const { db, b, log } = context(), body = { kind: 'ability-check', skill, ...test }, secret = secretDc({ openDc, dcFrom });
  const own = f.characterId ? testBonus(db, f, body) : null, modes = own ? testModes(b, f, own.ability, own.skill, body) : { advantage: false, disadvantage: false };
  const { action } = ask({ kind: 'check', to: f.id, title, skill, dc, secretDc: secret || undefined, bonus: own?.bonus ?? null, ...modes });
  check(own || Number.isInteger(action.bonus) && Math.abs(action.bonus) <= 40, 'MG podaje modyfikator testu potwora.');
  const { body: dice, prepared, natural } = rollD20(f, action, { kind: 'check', ability: own?.ability ?? null, skill, title: `${f.name}: ${title} — przed rzutem` }, modes.advantage || action.advantage === true, modes.disadvantage || action.disadvantage === true);
  const modifier = (own?.bonus ?? action.bonus + timedSkillBonus(f, skill)) + prepared.bonus - exhaustionPenalty(f) + (f.characterId ? luckBonus(db, f.characterId, dice.luckRoll) + knowledgeBonus(db, f, own.skill, dice.knowledgeRoll) : 0);
  const result = { f, ability: own?.ability ?? null, skill, dc, natural, modifier, total: natural + modifier, success: dc == null ? null : natural + modifier >= dc, conditions: [] };
  reviewSaves([result], { title: `${f.name}: ${title}`, check: true, openDc, dcFrom });
  if (f.characterId && then) f.lastAbilityCheck = { total: result.total, dc, ...(secret && { secretDc: true }), then, attempted: false };
  log(b, `${f.name}: ${title}${isParty(f) ? `, wynik ${result.total}` : ''}${dc == null ? '' : ` — ${result.success ? 'sukces' : 'porażka'}`}.`);
  return result;
}
