import { canSeeConditionTarget, conditionSpeedZero, hasCondition } from '../../shared/conditions.mjs';
import { check } from '../../shared/errors.mjs';
import { endCondition } from '../conditions.mjs';
import { onOpportunityHit, reactionAttack } from './attacks.mjs';
import { grantTempHp } from './before-roll.mjs';
import { askSave, reviewSaves } from './d20.mjs';
import { onEvent } from './events.mjs';
import { agree, ask, context, emit } from './flow.mjs';
import { confirmed, sees, within } from './facts.mjs';
import { moveSpecially } from './movement.mjs';
import { stop, teleport } from './place.mjs';
import { rollFor, select, several, tick } from './questions.mjs';
import { alive, allies, bardicDice, byId, canReact, holdsShield, isClass, mod, react, spendBardic } from './world.mjs';
import { define, openWindow } from './window.mjs';

// Abilities that move their owner or somebody else outside the ordinary movement.
const say = line => { const { b, log } = context(); log(b, line); };
const option = f => ({ value: f.id, label: f.name });

onEvent('turn-start', ({ actorId }) => {
  const f = byId(actorId);
  if (alive(f)) openWindow('turn-start', { type: 'turn-start', f, title: `Początek tury: ${f.name}`, detail: () => '' }, { over: () => !alive(f) });
});
define({
  id: 'branches-of-the-tree', rule: 'R25', name: 'Branches of the Tree', on: 'turn-start',
  offer(f, event) {
    const target = event.f;
    if (target === f || event.moved || !f.rage || !canReact(f) || !isClass(f, 'Barbarian', 6, 'Path of the World Tree') || !canSeeConditionTarget(f, target)) return null;
    return { useful: true, facts: [within(f, target, 30), sees(f, target)], fields: [tick('stop', `Szybkość 0 do końca tej tury: ${target.name}`, !allies(f, target))],
      text: `${target.name}: STR przeciw ST ${branchesDc(f)}; porażka to teleportacja na wolne miejsce obok ciebie albo najbliższe.` };
  },
  use(f, event, values) {
    const target = event.f;
    react(f, 'Branches of the Tree');
    if (askSave(target, 'str', branchesDc(f), { title: 'Branches of the Tree', casterId: f.id }).success) return;
    event.moved = teleport(target, 30, 'Branches of the Tree', { into: `wolne miejsce do 5 stóp od: ${f.name}, albo najbliższe temu miejscu`, willing: false });
    if (event.moved && values.stop) stop(target, 'Branches of the Tree');
  },
});
const branchesDc = f => 8 + f.proficiency + mod(f, 'str');

// An opportunity attack that hits. Nothing more is spent.
onOpportunityHit((f, target) => {
  if (!isClass(f, 'Paladin', 7, 'Oath of Vengeance')) return;
  const halted = conditionSpeedZero(target) || !alive(target);
  const { option: chosen, values } = ask({ kind: 'choice', to: f.id, about: 'avenger', title: 'Relentless Avenger', pass: true, options: [{ id: 'relentless-avenger', name: 'Relentless Avenger', cost: 'w ramach tej samej reakcji', text: 'Zatrzymaj cel do końca tej tury i przejdź do połowy szybkości bez ataków okazyjnych.',
    fields: [...(halted ? [] : [tick('stop', `Szybkość 0: ${target.name}`, true)]), tick('move', 'Twój ruch do połowy szybkości', true)] }] });
  if (!chosen) return;
  if (values.stop) stop(target, 'Relentless Avenger');
  if (values.move) moveSpecially(f, { share: 0.5, name: 'Relentless Avenger', provokes: false });
});

// Shadowy Dodge has been used before the roll; the attack is over now.
onEvent('after-attack', ({ actorId }) => {
  const f = byId(actorId);
  if (!alive(f)) return;
  const { option: chosen } = ask({ kind: 'choice', to: f.id, about: 'shadowy', title: 'Shadowy Dodge: po ataku', pass: true, options: [{ id: 'teleport', name: 'Teleportacja do 30 stóp', cost: 'w ramach tej samej reakcji', text: 'Na wolne miejsce, które widzisz. Bez zwykłego ruchu i ataków okazyjnych.' }] });
  if (chosen) teleport(f, 30, 'Shadowy Dodge');
});

define({
  id: 'inspiring-movement', rule: 'R69', name: 'Inspiring Movement', on: 'turn-end',
  offer(f, event) {
    const enemy = event.f, { die, remaining } = bardicDice(f);
    if (enemy === f || !remaining || !canReact(f) || !isClass(f, 'Bard', 6, 'College of Dance') || !canSeeConditionTarget(f, enemy)) return null;
    return { useful: !allies(f, enemy), cost: `reakcja, 1 z ${remaining} Bardic Inspiration`, facts: [within(f, enemy, 5), sees(f, enemy)], text: 'Przejdź do połowy szybkości; potem jeden sojusznik do 30 stóp może reakcją zrobić to samo. Bez ataków okazyjnych.',
      fields: agile(f) ? [select('strike', `Agile Strikes: cios bez broni (k${die})`, [{ value: '', label: 'bez ciosu' }, { value: 'before', label: 'przed ruchem' }, { value: 'during', label: 'w trakcie ruchu' }, { value: 'after', label: 'po ruchu' }])] : [] };
  },
  use(f, event, values) {
    const { b } = context();
    react(f, 'Inspiring Movement');
    spendBardic(f);
    let struck = false;
    const strike = when => {
      if (values.strike !== when || struck) return;
      struck = true;
      const targets = b.fighters.filter(t => t !== f && alive(t));
      const { values: { target } } = ask({ kind: 'form', to: f.id, about: 'agile', title: 'Agile Strikes', fields: [select('target', 'Cel ciosu', targets.map(option), event.f.id)] });
      reactionAttack(f, byId(target), { title: 'Agile Strikes', reason: 'Inspiring Movement', only: attack => attack.id === 'unarmed', melee: true, slot: false });
    };
    strike('before');
    moveSpecially(f, { share: 0.5, name: 'Inspiring Movement', provokes: false, between: () => strike('during') });
    strike('during'); strike('after');
    const others = b.fighters.filter(t => t !== f && allies(f, t) && canReact(t) && !conditionSpeedZero(t));
    if (!others.length) return;
    const { values: { ally } } = ask({ kind: 'form', to: f.id, about: 'ally', title: 'Inspiring Movement: sojusznik', fields: [select('ally', 'Kto jeszcze się porusza', [{ value: '', label: 'nikt' }, ...others.map(option)])] });
    const moved = byId(ally);
    if (!moved) return;
    const { option: accepted } = ask({ kind: 'choice', to: moved.id, about: 'inspiring', title: `${f.name}: Inspiring Movement`, pass: true, options: [{ id: 'move', name: 'Przejdź do połowy szybkości', cost: 'twoja reakcja', text: 'Bez ataków okazyjnych.' }] });
    if (!accepted || !confirmed(moved, [within(f, moved, 30)], 'Inspiring Movement', { byGm: false })) return;
    react(moved, 'Inspiring Movement');
    moveSpecially(moved, { share: 0.5, name: 'Inspiring Movement', provokes: false });
  },
});
const agile = f => isClass(f, 'Bard', 3, 'College of Dance') && !f.wearingArmor && !holdsShield(f);

// Mantle of Inspiration: everybody gets the Temporary Hit Points, then each may
// use a reaction to move. The Bard, whose turn it is, sets the order.
export function handleMantle({ b, db, body, canControl, activeMember }) {
  if (body.kind !== 'bard-mantle') return false;
  const f = b.fighters[b.turn], { die, remaining } = bardicDice(f), limit = Math.max(1, mod(f, 'cha'));
  check(context() && isClass(f, 'Bard', 3, 'College of Glamour') && canControl(f) && activeMember(db, b.sessionId, f) && alive(f), 'Mantle of Inspiration jest niedostępne.');
  check(!b.pending && !f.bonus && remaining > 0, 'Mantle of Inspiration wymaga wolnej akcji dodatkowej i użycia Bardic Inspiration.');
  const targets = (Array.isArray(body.targetIds) ? body.targetIds : []).map(byId);
  check(targets.length && targets.length <= limit && new Set(targets).size === targets.length && targets.every(t => t && t !== f && alive(t)), `Wybierz od 1 do ${limit} innych istot.`);
  agree(confirmed(f, targets.map(t => within(f, t, 60)), 'Mantle of Inspiration'), 'Mantle of Inspiration: MG — cel jest dalej niż 60 stóp.');
  const amount = 2 * rollFor(f, 'Mantle of Inspiration', 1, die);
  f.bonus = 'Mantle of Inspiration';
  spendBardic(f);
  for (const t of targets) grantTempHp(t, amount, f, 'Mantle of Inspiration');
  emit(b, { type: 'mantle', sourceId: f.id, ids: targets.map(t => t.id) });
  return true;
}
onEvent('mantle', ({ ids, sourceId }) => openWindow('mantle', { type: 'mantle', title: `${byId(sourceId)?.name}: Mantle of Inspiration`, detail: () => '' }, { only: f => ids.includes(f.id) }));
define({
  id: 'mantle-move', rule: 'R34', name: 'Ruch z Mantle of Inspiration', on: 'mantle',
  offer: f => canReact(f) && !conditionSpeedZero(f) ? { useful: true, text: 'Przejdź do swojej szybkości bez ataków okazyjnych.' } : null,
  use(f) { react(f, 'Mantle of Inspiration'); moveSpecially(f, { name: 'Mantle of Inspiration', provokes: false }); },
});

// Power Word Heal: a target that still lies may stand up at once.
onEvent('stand-up', ({ targetId, name }) => {
  const f = byId(targetId);
  if (alive(f) && hasCondition(f, 'prone') && canReact(f)) openWindow('stand-up', { type: 'stand-up', f, title: name, detail: () => '' }, { only: other => other === f });
});
define({
  id: 'stand-up', rule: 'R61', name: 'Wstań', on: 'stand-up',
  offer: f => canReact(f) && hasCondition(f, 'prone') ? { useful: true, text: 'Wstajesz od razu, bez zwykłego ruchu.' } : null,
  use(f) { react(f, 'Power Word Heal: wstanie'); endCondition(context().db, f, 'prone'); say(`${f.name}: wstaje dzięki Power Word Heal.`); },
});

// Wall of Stone: the GM says who would be closed in on every side.
onEvent('spell-done', ({ spellId, casterId, dc }) => {
  if (spellId !== 'wall-of-stone') return;
  const { b } = context(), caster = byId(casterId), others = b.fighters.filter(alive);
  const { near } = ask({ kind: 'form', to: null, about: casterId, title: 'Wall of Stone: kogo ściana zamyka ze wszystkich stron?', fields: [several('near', 'Całkowicie otoczeni', others.map(option), { min: 0 })] }).values;
  if (!near.length) return;
  const results = reviewSaves(near.map(byId).map(f => askSave(f, 'dex', dc, { title: 'Wall of Stone', casterId, review: false })), { title: 'Wall of Stone', spell: spellId, casterId });
  const free = new Set(results.filter(result => result.success).map(result => result.f.id));
  if (free.size) openWindow('enclosed', { type: 'enclosed', title: `${caster?.name ?? ''}: Wall of Stone`, detail: () => '' }, { only: f => free.has(f.id) });
});
define({
  id: 'escape-wall', rule: 'R58', name: 'Uciekaj przed zamknięciem', on: 'enclosed',
  offer: f => canReact(f) && !conditionSpeedZero(f) ? { useful: true, text: 'Przejdź do swojej szybkości, żeby znaleźć się poza ścianą. Ruch może wywołać ataki okazyjne.' } : null,
  use(f) {
    react(f, 'Wall of Stone: ucieczka');
    moveSpecially(f, { name: 'Wall of Stone: ucieczka' });
    const { yes } = ask({ kind: 'facts', about: f.id, title: 'Wall of Stone', facts: [`${f.name} znajduje się poza ścianą.`] });
    say(`${f.name}: ${yes ? 'poza ścianą' : 'zamknięty ścianą'}.`);
  },
});
