import { RuleError } from '../../shared/errors.mjs';

// A rule can need a decision in the middle of its work: a reaction, dice, or a
// fact only the GM knows. It asks here. When the answer is not known yet, the
// whole step is undone and the question is kept in the battle; with the answer,
// the step runs again from its beginning. So a cost and its effect are applied
// once, together, whatever happens between the question and the answer.
// A request is handled without waiting for anything, so one variable is enough.
let running = null;

export class Question extends Error {
  constructor(questions, rolled = false) { super('Reakcja czeka na decyzję.'); Object.assign(this, { questions, rolled }); }
}

// Somebody has said no before anything was paid, so the action does not happen.
export class Refusal extends RuleError {}
export function agree(accepted, message) { if (!accepted) throw new Refusal(message); }

export function run({ answers = {}, skip = false, rolled = false, context }, work) {
  const previous = running;
  running = { answers, skip, context, step: 0, rolled, damage: [], source: undefined };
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
  if (open.length) throw new Question(open, running.rolled);
  return keyed.map(({ key, kind, fields }) => {
    const answer = running.answers[key];
    if (answer && !answer.pass && (['roll', 'damage', 'attack', 'save', 'check'].includes(kind) || fields?.some(field => field.type === 'dice'))) diceFell();
    if (answer?.note) running.context.log(running.context.b, answer.note);
    return answer ?? { pass: true };
  });
}
// Between the question and its answer something else may have changed, for example
// the sheet of the character. Then the answer belongs to another question, so it
// is put again, and so is everything that came after it.
export const signature = ({ kind, title, fields, options, facts, items }) => JSON.stringify([kind, title, facts ?? null, (fields ?? []).map(shape), (options ?? []).map(option => [option.id, option.cost ?? null, (option.fields ?? []).map(shape)]), (items ?? []).map(item => item.name)]);
const shape = ({ id, type, count, sides, options }) => [id, type, count ?? null, sides ?? null, (options ?? []).map(option => option.label)];
function answered(question) {
  const answer = Object.hasOwn(running.answers, question.key) ? running.answers[question.key] : null;
  if (!answer || answer.of == null || answer.of === signature(question)) return Boolean(answer);
  for (const key of Object.keys(running.answers)) if (Number.parseInt(key) >= running.step) delete running.answers[key];
  return false;
}
// From now on the action cannot be taken back: somebody has seen a result.
export const canWithdraw = flow => flow.unit.type === 'request' && !flow.rolled;
export function diceFell() { if (running) running.rolled = true; }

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
