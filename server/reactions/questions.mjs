import { check } from '../../shared/errors.mjs';
import { ask } from './flow.mjs';

// What a person can be asked, and how an answer is read. The question holds
// everything that is allowed, so the answer is checked against it and nothing
// else from the request is used.
export const dice = (id, label, count, sides) => ({ id, type: 'dice', label, count, sides });
// A list with the value null has nothing chosen in advance.
export const select = (id, label, options, value = options[0]?.value) => ({ id, type: 'select', label, options, value });
export const tick = (id, label, value = false) => ({ id, type: 'check', label, value });
export const text = (id, label) => ({ id, type: 'text', label });
export const number = (id, label, min, max) => ({ id, type: 'number', label, min, max });
// A pool divided between several creatures: each option has its own "max".
export const shares = (id, label, total, options) => ({ id, type: 'shares', label, total, options });
export const several = (id, label, options, { min = 1, max = options.length, value = [] } = {}) => ({ id, type: 'targets', label, options, min, max, value });

// Asks for the dice of an ability once its cost is certain, and gives their sum.
export function rollFor(f, title, count, sides, label = title) {
  const { values } = ask({ kind: 'form', to: f.id, title, fields: [dice('roll', label, count, sides)] });
  return values.roll.reduce((sum, n) => sum + n, 0);
}

const readField = (field, value) => {
  if (field.type === 'dice') {
    check(Array.isArray(value) && value.length === field.count && value.every(n => Number.isInteger(n) && n >= 1 && n <= field.sides), `${field.label}: podaj ${field.count}k${field.sides}.`);
    return [...value];
  }
  if (field.type === 'select') {
    const chosen = field.options.find(option => option.value === (value ?? field.value));
    check(chosen, `${field.label}: wybierz jedną z możliwości.`);
    return chosen.value;
  }
  if (field.type === 'check') return value == null ? field.value : value === true;
  if (field.type === 'text') {
    check(value == null || typeof value === 'string' && value.length <= 200, `${field.label}: najwyżej 200 znaków.`);
    return (value ?? '').trim();
  }
  if (field.type === 'number') {
    check(Number.isInteger(value) && value >= field.min && value <= field.max, `${field.label}: podaj liczbę od ${field.min} do ${field.max}.`);
    return value;
  }
  if (field.type === 'shares') {
    const given = Object.entries(value ?? {}).filter(([, amount]) => amount !== 0);
    check(given.every(([id, amount]) => Number.isInteger(amount) && amount > 0 && amount <= (field.options.find(option => option.value === id)?.max ?? 0)) && given.reduce((sum, [, amount]) => sum + amount, 0) <= field.total, `${field.label}: razem najwyżej ${field.total}.`);
    return Object.fromEntries(given);
  }
  check(Array.isArray(value) && value.length >= field.min && value.length <= field.max && new Set(value).size === value.length
    && value.every(id => field.options.some(option => option.value === id)), `${field.label}: wybierz ${field.min === field.max ? field.min : `od ${field.min} do ${field.max}`}.`);
  return [...value];
};
export const readFields = (fields, values) => Object.fromEntries((fields ?? []).map(field => [field.id, readField(field, values?.[field.id])]));

// Forms of the ordinary battle: the rules of the action itself check them.
const engineForms = new Set(['attack', 'damage', 'roll', 'save', 'check', 'cast', 'move']);

export function readAnswer(question, body) {
  if (body.pass === true) {
    check(question.pass, 'Z tego rozstrzygnięcia nie można zrezygnować.');
    return { pass: true };
  }
  if (question.kind === 'choice') {
    const option = question.options.find(option => option.id === body.option);
    check(option, 'Wybierz jedną z dostępnych reakcji.');
    return { option: option.id, values: readFields(option.fields, body.values) };
  }
  if (question.kind === 'facts') {
    check(typeof body.yes === 'boolean', 'MG musi potwierdzić warunki albo im zaprzeczyć.');
    return { yes: body.yes };
  }
  if (question.kind === 'order') {
    const ids = question.items.map(item => item.id);
    check(Array.isArray(body.order) && body.order.length === ids.length && ids.every(id => body.order.includes(id)), 'Ustaw kolejność wszystkich reakcji.');
    return { order: [...body.order] };
  }
  if (question.kind === 'form') return { values: readFields(question.fields, body.values) };
  check(engineForms.has(question.kind) && body.action && typeof body.action === 'object' && !Array.isArray(body.action), 'Uzupełnij rozstrzygnięcie.');
  return { action: body.action };
}
