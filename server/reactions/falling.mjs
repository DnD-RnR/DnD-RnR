import { classLevel } from '../../shared/class-levels.mjs';
import { hasTimedModifier } from '../../shared/timed-effects.mjs';
import { canSeeConditionTarget } from '../../shared/conditions.mjs';
import { randomUUID } from 'node:crypto';
import { testBonus } from '../ability-tests.mjs';
import { castable } from './casting.mjs';
import { askCheck } from './d20.mjs';
import { lasting } from './rolls.mjs';
import { onEvent } from './events.mjs';
import { ask, context } from './flow.mjs';
import { isKnown, remember, within } from './facts.mjs';
import { select, several } from './questions.mjs';
import { byId, canReact, isClass, react, sheet } from './world.mjs';
import { define, openWindow } from './window.mjs';

// The GM says who falls. Feather Fall comes first, because it can make the
// other reactions needless; then everybody who falls decides for themselves.
const say = text => { const { b, log } = context(); log(b, text); };
const safe = f => hasTimedModifier(f, 'fallProtection');
const inDanger = event => event.ids.map(byId).filter(f => f?.falling && !safe(f));

onEvent('falling', event => {
  const names = () => inDanger(event).map(f => f.name).join(', ');
  const fall = { ...event, get title() { return `Spadają: ${names()}`; }, detail: () => event.liquid ? 'Upadek do wody lub innej cieczy.' : 'Wysokość i obrażenia MG poda przy lądowaniu.' };
  openWindow('falling', fall, { over: () => !inDanger(event).length });
  openWindow('fall-alone', fall, { over: () => !inDanger(event).length, only: f => f.falling && !safe(f) });
});

define({
  id: 'feather-fall', rule: 'R09', name: 'Feather Fall', on: 'falling',
  offer(f, event) {
    const falling = inDanger(event), spell = falling.some(target => target === f || canSeeConditionTarget(f, target)) && castable(f, 'feather-fall');
    if (!spell) return null;
    return { ...spell, useful: true, text: 'Do pięciu spadających istot w odległości 60 stóp opada przez minutę o 60 stóp na rundę i ląduje bez obrażeń.',
      fields: [...spell.fields, ...(falling.length > 1 ? [several('targets', 'Kogo chronisz', falling.map(target => ({ value: target.id, label: target.name })), { max: 5, value: falling.length <= 5 ? falling.map(target => target.id) : [] })] : [])] };
  },
  use(f, event, values) {
    let targets = (values.targets ?? inDanger(event).map(target => target.id)).map(byId);
    const unknown = targets.filter(target => !isKnown(within(f, target, 60)));
    if (unknown.length) {
      // The GM corrects the choice before anything is spent.
      const { values: { near } } = ask({ kind: 'form', to: null, about: f.id, title: `${f.name}: Feather Fall — kto jest w odległości do 60 stóp?`, fields: [several('near', 'W zasięgu', unknown.map(target => ({ value: target.id, label: target.name })), { min: 0, value: unknown.map(target => target.id) })] });
      targets = targets.filter(target => !unknown.includes(target) || near.includes(target.id));
      for (const target of targets) remember(within(f, target, 60));
    }
    if (!targets.length) { say(`${f.name}: Feather Fall — nikt nie jest w zasięgu, bez kosztu.`); return; }
    const cast = castable(f, 'feather-fall').cast(values);
    if (!cast) return;
    const castingId = randomUUID();
    for (const target of targets) lasting(f, target, cast.spell, cast.level, { castingId });
    say(`Feather Fall chroni: ${targets.map(target => target.name).join(', ')}.`);
  },
}, {
  id: 'slow-fall', rule: 'R08', name: 'Slow Fall', on: 'fall-alone',
  offer: f => canReact(f) && isClass(f, 'Monk', 4) ? { useful: true, chance: 1, text: `Obrażenia od upadku mniejsze o ${5 * classLevel(sheet(f).character, 'Monk')}.` } : null,
  use(f) {
    react(f, 'Slow Fall');
    f.slowFall = 5 * classLevel(sheet(f).character, 'Monk');
    say(`${f.name}: Slow Fall — obrażenia od tego upadku mniejsze o ${f.slowFall}.`);
  },
}, {
  id: 'fall-water', rule: 'R67', name: 'Wejście do wody', on: 'fall-alone',
  offer(f, event) {
    if (!event.liquid || !canReact(f)) return null;
    const { db } = context(), skills = [['athletics', 'STR (Athletics)'], ['acrobatics', 'DEX (Acrobatics)']].map(([value, label]) => ({ value, label, bonus: f.characterId ? testBonus(db, f, { kind: 'ability-check', skill: value }).bonus : 0 })).sort((a, c) => c.bonus - a.bonus);
    return { useful: true, chance: f.characterId ? Math.min(1, Math.max(0, (21 - 15 + skills[0].bonus) / 20)) : undefined, text: 'Test o ST 15; sukces to połowa obrażeń od upadku.',
      fields: [select('skill', 'Test', skills.map(({ value, label, bonus }) => ({ value, label: f.characterId ? `${label} ${bonus < 0 ? '−' : '+'}${Math.abs(bonus)}` : label })))] };
  },
  use(f, event, values) {
    react(f, 'Wejście do wody');
    f.fallWaterSuccess = askCheck(f, values.skill, 15, { title: 'wejście do cieczy' }).success;
  },
});
