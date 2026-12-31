import { check } from '../../shared/errors.mjs';
import { resourceState, saveResources } from '../spell-resources.mjs';
import { askAll, context } from './flow.mjs';
import { confirmed } from './facts.mjs';
import { chanceAtLeast, chanceD20 } from './chance.mjs';
import { masterIn } from '../battle/fighters.mjs';
import { canReact, orderedBy, react } from './world.mjs';

// The one place where creatures decide about reactions. A definition says when it
// is possible, what it costs and what it does:
//   on      the moments at which it is offered
//   order   the usual order when several people choose at once
//   offer   (f, event) => null, or { useful, cost, text, chance, facts, fields }
//   use     (f, event, values) => what happens; false when it came to nothing
const definitions = [];
export function define(...added) {
  for (const definition of added) definitions.push({ order: 50, ...definition, on: [].concat(definition.on) });
}
export const reactions = definitions;

function offersFor(f, moment, event, refused) {
  return definitions.filter(d => d.on.includes(moment) && !f.mutedReactions?.includes(d.id) && !refused.has(`${f.id}:${d.id}`)).flatMap(d => {
    const offer = d.offer(f, event);
    return offer ? [{ definition: d, ...offer }] : [];
  });
}
// An option that changes a rolled number says by how much ("gain") and which
// tests it can change ("tests", by default all). It makes sense when it can be
// enough alone or with what others may add. One reaction is possible for each
// creature, so only its best one counts.
const most = gain => gain.reroll ? 19 : (gain.flat ?? 0) + (gain.count ?? 0) * (gain.sides ?? 0);
function judge(event, asked) {
  if (!event.tests) return;
  const reaches = (option, test) => option.gain && (!option.tests || option.tests.includes(test.id));
  const best = new Map(event.tests.map(test => [test.id, asked.map(({ options }) => Math.max(0, ...options.filter(option => reaches(option, test)).map(option => most(option.gain))))]));
  asked.forEach(({ f, options }, index) => {
    for (const option of options.filter(option => option.gain)) {
      const { flat = 0, count = 0, sides = 0, reroll } = option.gain;
      let possible = false;
      for (const test of event.tests.filter(test => reaches(option, test))) {
        const need = test.need(), all = best.get(test.id), others = all.reduce((sum, n) => sum + n, 0) - all[index];
        if (test.hidden(f)) { possible ||= need < Infinity; option.secret = true; continue; }
        possible ||= most(option.gain) + others >= need;
        option.chance = Math.max(option.chance ?? 0, reroll ? chanceD20((test.natural ?? 10) + need, { advantage: reroll === 'advantage' }) : count ? chanceAtLeast(count, sides, need - flat) : Number(flat >= need));
      }
      if (option.secret) delete option.chance;
      option.useful = (option.useful ?? true) && possible;
    }
  });
}
const percent = chance => chance == null ? undefined : Math.round(chance * 100);
const orderKey = f => `order:${f.id}`;
function question(f, event, options, by = null) {
  // The cheapest of the options that work as well as any other.
  const best = Math.max(...options.map(option => option.chance ?? 0));
  const effective = options.filter(option => option.useful && (option.chance ?? 0) >= best - 0.001);
  const recommended = effective.sort((a, c) => (a.price ?? 1) - (c.price ?? 1))[0];
  return { kind: 'choice', to: by?.id ?? f.id, ...(by && { about: `order:${f.id}` }), title: by ? `Dominate, rozkaz dla ${f.name} (twoja reakcja i jego): ${event.title}` : event.title, detail: event.detail?.(by ?? f), pass: true,
    options: options.map(option => ({ id: option.definition.id, name: option.definition.name, cost: option.cost ?? 'reakcja', text: option.text,
      chance: percent(option.chance), recommended: options.length > 1 && option === recommended || undefined, helps: option.useful || option.secret ? undefined : false, fields: option.fields })) };
}

// Asks everybody who can react, applies what they chose and asks again, because
// each reaction changes what still makes sense. "over" ends the window early.
export function openWindow(moment, event, { over = () => false, only = null } = {}) {
  const { b, log } = context();
  event.passed ??= {};
  const passed = event.passed[moment] ??= new Set(), refused = new Set();
  for (let used = false; ; used = true) {
    if (over()) return used;
    // Under Dominate the caster decides first, and an order costs both reactions.
    const possible = b.fighters.filter(f => !passed.has(f.id) && (!only || only(f))).map(f => {
      const master = masterIn(b, f), by = master && canReact(master) && !passed.has(orderKey(f)) ? master : null;
      return { f, by, options: offersFor(f, moment, event, refused) };
    });
    judge(event, possible);
    const asked = possible.filter(({ f, by, options }) => options.some(option => option.useful || (by ?? f).askAlways));
    if (!asked.length) return used;
    for (const { f, options } of asked) f.offered = [...new Set([...(f.offered ?? []), ...options.map(option => option.definition.id)])];
    const answers = askAll(asked.map(({ f, by, options }) => question(f, event, options, by)));
    let chosen = asked.flatMap(({ f, by }, index) => {
      if (answers[index].option) return [{ f, by, id: answers[index].option, values: answers[index].values }];
      passed.add(by ? orderKey(f) : f.id);
      return [];
    }).map(choice => ({ ...choice, definition: definitions.find(d => d.id === choice.id) })).sort((a, c) => a.definition.order - c.definition.order);
    chosen.push(...event.alongside?.(chosen) ?? []);
    if (chosen.length > 1) {
      // Things that happen at the same time are ordered by whoever's turn it is.
      const items = chosen.map(({ f, definition, key = f.id }) => ({ id: key, name: `${f.name}: ${definition.name}` }));
      const { order, pass } = askAll([{ kind: 'order', to: orderedBy(), title: 'Kolejność jednoczesnych reakcji', items, pass: true }])[0];
      if (!pass) chosen = order.map(id => chosen.find(choice => (choice.key ?? choice.f.id) === id));
    }
    for (const { f, by, definition, values } of chosen) {
      const still = !over() && b.fighters.includes(f) && (!by || canReact(by)) && definition.offer(f, event);
      if (!still) { log(b, `${f.name}: ${definition.name} — już niepotrzebne, bez kosztu.`); continue; }
      const facts = typeof still.facts === 'function' ? still.facts(values) : still.facts;
      if (!confirmed(f, facts, definition.name)) {
        refused.add(`${f.id}:${definition.id}`);
        log(b, `${f.name}: ${definition.name} — MG: warunki nie są spełnione, bez kosztu.`);
        continue;
      }
      const free = !f.reaction;
      definition.use(f, event, values);
      if (by && free && f.reaction) {
        react(by, `Dominate: ${f.name}`);
        log(b, `${by.name}: rozkazuje ${f.name} użyć reakcji — ${definition.name}. Zużyte są obie reakcje.`);
      }
    }
  }
}

// What a player wants to be asked about. "always" also shows legal reactions that
// would change nothing now; "muted" ones are not offered at all.
export function handleReactionSettings({ b, db, body, gm, canControl }) {
  if (body.kind !== 'reaction-settings') return false;
  const f = b.fighters.find(f => f.id === body.actorId);
  check(f && (canControl(f) || gm && !f.characterId), 'Nie możesz zmieniać ustawień tej istoty.');
  check(typeof body.always === 'boolean' && Array.isArray(body.muted) && body.muted.every(id => definitions.some(d => d.id === id)), 'Niepoprawne ustawienia reakcji.');
  const settings = { always: body.always, muted: [...new Set(body.muted)] };
  useSettings(f, settings);
  if (f.characterId) {
    const state = resourceState(db, f.characterId);
    state.reactionSettings = settings;
    saveResources(db, f.characterId, state);
  }
  return true;
}
// Reactions that this creature has already met, or has switched off.
export function reactionList(f) {
  const known = new Set([...(f.offered ?? []), ...(f.mutedReactions ?? [])]);
  return definitions.filter(d => known.has(d.id)).map(({ id, name }) => ({ id, name, muted: Boolean(f.mutedReactions?.includes(id)) }));
}
export function useSettings(f, settings) {
  if (settings?.always) f.askAlways = true; else delete f.askAlways;
  if (settings?.muted?.length) f.mutedReactions = settings.muted; else delete f.mutedReactions;
}
