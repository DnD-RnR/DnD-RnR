import { createHash } from 'node:crypto';
import { RuleError } from '../../shared/errors.mjs';
import { diceOf, sameRoll } from './dice.mjs';

// A rule can need a decision in the middle of its work: a reaction, dice, or a
// fact only the GM knows. It asks here. When the answer is not known yet, the
// whole step is undone and the question is kept in the battle; with the answer,
// the step runs again from its beginning. So a cost and its effect are applied
// once, together, whatever happens between the question and the answer.
// A request is handled without waiting for anything, so one variable is enough.
let running = null;

export class Question extends Error {
  constructor(questions, state) { super('Reakcja czeka na decyzję.'); Object.assign(this, { questions, state }); }
}

// Somebody has said no before anything was paid, so the action does not happen.
export class Refusal extends RuleError {}
export function agree(accepted, message) { if (!accepted) throw new Refusal(message); }

// What a flow remembers between its runs, besides the answers:
//   rolled    dice have been seen, so the action cannot be taken back
//   thrown    dice of answers that no longer fit: { kind, to, about, title, option, dice }
//   declared  the rolls that have used the dice sent together with a declaration
//   again     a question is put again, because the situation has changed
export const memory = ({ rolled, thrown, declared, again } = {}) => ({ ...(rolled && { rolled }), ...(thrown?.length && { thrown }), ...(declared?.length && { declared }), ...(again && { again }) });
export function run({ answers = {}, skip = false, rolled = false, thrown = [], declared = [], again = false, context }, work) {
  const previous = running;
  running = { answers, skip, context, step: 0, rolled, thrown: [...thrown], declared: [...declared], again, damage: [], source: undefined };
  try { return work(running); } finally { running = previous; }
}
// Checks something in advance without asking anybody.
export function aside(work) {
  const previous = running;
  running = null;
  try { return work(); } finally { running = previous; }
}

export const context = () => running?.context ?? null;

// Asks everybody at once. The order of the questions of a step never changes,
// so its number and the person name the answer.
export function askAll(questions) {
  if (!running) return questions.map(question => question.pass ? { pass: true } : null);
  const step = ++running.step;
  questions = questions.map(ordered);
  const keyed = questions.map(question => ({ ...question, key: [step, question.kind, question.to ?? 'gm', question.about].filter(Boolean).join(':') }));
  const known = question => answered(question) || running.skip && question.pass;
  const open = keyed.filter(question => !known(question));
  if (open.length) throw new Question(open.map(withThrown), memory(running));
  return keyed.map(({ key, kind, fields }) => {
    const answer = running.answers[key];
    if (answer && !answer.pass && (['roll', 'damage', 'attack', 'save', 'check'].includes(kind) || fields?.some(field => field.type === 'dice'))) diceFell();
    if (answer?.note) running.context.log(running.context.b, answer.note);
    return answer ?? { pass: true };
  });
}
// Between the question and its answer something else may have changed, for example
// the sheet of the character. An answer fits only the question it was given to, with
// everything in it: who and what it concerns, the values of the options, bonuses,
// Difficulty Classes, costs and chances. Otherwise the question is put again, and so
// is everything that came after it. Identifiers made anew in each run mean nothing.
const madeAnew = new Set(['key', 'thrown', 'castingId', 'rollId']);
export const signature = question => createHash('sha256').update(JSON.stringify(question, (key, value) => madeAnew.has(key) ? undefined : value)).digest('base64url');
function answered(question) {
  const { answers } = running, answer = Object.hasOwn(answers, question.key) ? answers[question.key] : null;
  if (answer && (answer.of == null || answer.of === signature(question))) return true;
  if (answer) {
    running.again = true;
    // The decisions fall, the dice do not: whoever has thrown them keeps the result.
    for (const key of Object.keys(answers).filter(key => key === question.key || Number.parseInt(key) > running.step).sort((a, c) => Number.parseInt(a) - Number.parseInt(c))) {
      if (answers[key].threw) running.thrown.push(answers[key].threw);
      delete answers[key];
    }
  }
  return thrownAlready(question);
}
// Nothing but dice was to be decided, and all of them are known.
function thrownAlready(question) {
  const { thrown = {} } = withThrown(question), { fields } = question;
  if (question.kind !== 'form' || !fields.length || !fields.every(field => field.type === 'dice' && thrown[field.id]?.length === field.count)) return false;
  const answer = { values: thrown, of: signature(question) };
  takeThrown(running, question);
  running.answers[question.key] = { ...answer, threw: diceOf(question, answer) };
  return true;
}
function withThrown(question) {
  const entry = running.thrown.find(entry => sameRoll(entry, question));
  return entry ? { ...question, thrown: entry.dice } : question;
}
// The dice belong to the new answer now.
export function takeThrown(flow, question) {
  const index = (flow.thrown ?? []).findIndex(entry => sameRoll(entry, question));
  if (index >= 0) flow.thrown.splice(index, 1);
}
// From now on the action cannot be taken back: somebody has seen a result.
export const canWithdraw = flow => flow.unit.type === 'request' && !flow.rolled;
export function diceFell() { if (running) running.rolled = true; }
// Dice sent together with a declaration count when nobody is asked before the roll.
// Once they have counted they stay, also when somebody could react after a change.
export function declaredDice(id) { if (running && !running.declared.includes(id)) running.declared.push(id); diceFell(); }
export const diceStay = id => Boolean(running?.declared.includes(id));

// Under Dominate the choices of the creature belong to whoever gives the order;
// dice and the ordinary forms stay with those who know its card.
function ordered(question) {
  const order = running.context.deciding, decision = question.kind === 'choice' || question.kind === 'form' && !question.fields.some(field => field.type === 'dice');
  if (!order || order.by === order.f || question.to !== order.f.id || !decision) return question;
  return { ...question, to: order.by.id, title: `Dominate, rozkaz dla ${order.f.name}: ${question.title}` };
}
export const ask = question => askAll([question])[0];
// How many questions this step has put so far, answered ones included.
export const questionsAsked = () => running?.step ?? 0;

// Something happened that others may react to once the present step is over.
// Without the engine nobody can react, so nothing is kept.
export function emit(b, event) { if (running) (b.events ??= []).push(event); }

// Damage remembers who caused it, so that reactions know their target.
export function causedBy(id, work) {
  if (!running) return work();
  const previous = running.source;
  running.source = id;
  try { return work(); } finally { running.source = previous; }
}
export function noteDamage(entry) {
  if (running) running.damage.push({ sourceId: running.source, ...entry });
}
export function takeDamageNotes() { return running ? running.damage.splice(0) : []; }
