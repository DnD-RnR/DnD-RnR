import assert from 'node:assert/strict';

// Answers the questions of a flow, until the battle goes on. "plan" chooses:
//   use     { fighterId or '*': { reactionId: values } } — reactions to take, each one time
//   dice    (question, field) => list of results; by default the middle of each die
//   facts   true, false or question => boolean
//   forms   { attack, save, damage, cast, move, form, order, choice }: question => answer
// Everything else is passed. Returns the last result and the questions asked.
export function answerFlow(call, result, users, { use = {}, dice = () => null, facts = true, forms = {} } = {}, sent = {}) {
  const asked = [], left = structuredClone(use);
  // The dice as they fall: those the test has sent with the declaration.
  let fallen = sent;
  for (let step = 0; result.battle?.flow; step++) {
    assert.ok(step < 200, 'Pytania się nie kończą.');
    const view = call('', {}, users.gm).battle, { flow } = view, question = flow.questions[0];
    asked.push(question);
    const given = answer(question);
    if (Number.isInteger(given.action?.roll)) fallen = given.action;
    const user = question.to ? users[view.fighters.find(f => f.id === question.to).characterId ?? 'gm'] : users.gm;
    result = call('act', { kind: 'flow-answer', flowId: flow.id, key: question.key, ...given }, user);
    assert.equal(result.status, 200, `${question.kind} ${question.title}: ${result.error}`);
  }
  return { result, asked };
  function answer(question) {
    const { kind } = question, custom = forms[kind]?.(question);
    if (custom) return custom;
    if (kind === 'choice') {
      const mine = left[question.to] ?? left['*'] ?? {}, option = question.options.find(option => Object.hasOwn(mine, option.id));
      if (!option) { assert.ok(question.pass, `Brak odpowiedzi: ${question.title}`); return { pass: true }; }
      const values = mine[option.id]; delete mine[option.id];
      return { option: option.id, values: { ...read(question, option.fields), ...values } };
    }
    if (kind === 'facts') return { yes: typeof facts === 'function' ? facts(question) : facts };
    if (kind === 'order') return { pass: true };
    if (kind === 'form') return { values: read(question, question.fields) };
    if (kind === 'roll') return { action: { ...fallen, roll: fallen.roll ?? 10, roll2: fallen.roll2 ?? fallen.roll ?? 10 } };
    if (kind === 'save') return { action: { roll: 10, roll2: 10 } };
    if (kind === 'check') return { action: { roll: 10, roll2: 10, bonus: 0 } };
    if (kind === 'attack') return { action: { attackId: question.attackIds[0], roll: 15, roll2: 15, attack: { name: 'Cios', bonus: 5, dice: 1, sides: 6, damageBonus: 2, type: 'obuchowe' } } };
    if (kind === 'damage') return { action: damageDice(question.pending) };
    return { pass: true };
  }
  function read(question, fields = []) {
    return Object.fromEntries(fields.map(field => [field.id, field.type === 'dice' ? dice(question, field) ?? Array(field.count).fill(Math.ceil(field.sides / 2))
      : field.type === 'targets' ? field.value : field.value]));
  }
}
export function damageDice(p, value = sides => Math.ceil(sides / 2)) {
  const times = p.critical ? 2 : 1, roll = (count, sides) => Array(count).fill(value(sides));
  return { rolls: roll(p.attack.dice * times, p.attack.sides), bonusDice: Object.fromEntries((p.bonusDice ?? []).map(extra => [extra.id, roll(extra.count * times, extra.sides)])) };
}
