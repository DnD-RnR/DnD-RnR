// The dice in an answer. They are the only part of it that survives a change of the
// situation: a decision can be made again, a die cannot be thrown again.
const isDice = key => /^(roll2?|rolls|bonusDice|.+Rolls?2?)$/.test(key);
const number = value => typeof value === 'number';
const thrownValue = value => number(value) || Array.isArray(value) && value.length > 0 && value.every(number)
  || Boolean(value) && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length > 0 && Object.values(value).every(list => Array.isArray(list) && list.every(number));

// What has been thrown in this answer, or undefined.
export function diceOf(question, { option, values, action }) {
  const fields = option ? question.options.find(own => own.id === option)?.fields : question.fields;
  const dice = values ? Object.fromEntries((fields ?? []).filter(field => field.type === 'dice' && values[field.id]).map(field => [field.id, values[field.id]]))
    : Object.fromEntries(Object.entries(action ?? {}).filter(([key, value]) => isDice(key) && thrownValue(value)));
  if (!Object.keys(dice).length) return undefined;
  const { kind, to = null, about = null, title } = question;
  return { kind, to, about, title, ...(option && { option }), dice };
}
export const sameRoll = (entry, { kind, to = null, about = null, title, options }) => entry.kind === kind && entry.to === to && entry.about === about && entry.title === title
  && (!entry.option || Boolean(options?.some(option => option.id === entry.option)));

// The first dice are those already on the table; only what is missing is new.
const keep = (old, next) => !Array.isArray(next) ? old : next.map((value, index) => old[index] ?? value);
// Puts the dice that have already been thrown into a new answer to the same roll.
export function keepThrown(question, body) {
  const { thrown } = question;
  if (!thrown || body.pass === true) return body;
  if (body.values) return { ...body, values: { ...body.values, ...Object.fromEntries(Object.entries(thrown).filter(([id]) => body.values[id]).map(([id, old]) => [id, keep(old, body.values[id])])) } };
  if (!body.action || typeof body.action !== 'object' || body.action.fail === true) return body;
  const action = { ...body.action };
  // The form may only declare the roll again; its die is known.
  if (thrown.roll != null) { action.roll = thrown.roll; if (thrown.roll2 != null) action.roll2 ??= thrown.roll2; delete action.rollLater; }
  for (const [key, old] of Object.entries(thrown)) {
    if (action[key] == null) continue;
    if (number(old)) action[key] = old;
    else if (Array.isArray(old)) action[key] = keep(old, action[key]);
    else action[key] = Object.fromEntries(Object.entries(action[key]).map(([id, next]) => [id, old[id] ? keep(old[id], next) : next]));
  }
  return { ...body, action };
}
