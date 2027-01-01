import { check } from '../../shared/errors.mjs';
import { conditionSpeedZero } from '../../shared/conditions.mjs';
import { endConcentration, startConcentration } from '../concentration.mjs';
import { casterData } from '../spell-resources.mjs';
import { reactionAttack } from './attacks.mjs';
import { readySpell } from './casting.mjs';
import { onEvent } from './events.mjs';
import { ask, context } from './flow.mjs';
import { confirmed, other } from './facts.mjs';
import { disengages, moveSpecially } from './movement.mjs';
import { select, tick } from './questions.mjs';
import { readyTriggers } from './ready-triggers.mjs';
import { alive, allies, byId, canReact, react } from './world.mjs';
import { define, openWindow } from './window.mjs';

// The Ready action. A trigger that the application knows opens the decision by
// itself, see ready-triggers.mjs; the GM announces every other one.
const actions = { dodge: 'Unik', disengage: 'Wycofanie', help: 'Pomoc', other: 'działanie rozstrzygane przez MG' };
const line = (f, text) => { const { b, log } = context(); log(b, `${f.name}: ${text}`); };

export function handleReady({ b, db, body, gm, canControl, activeMember }) {
  if (body.kind === 'ready') {
    const f = b.fighters[b.turn];
    check(context() && canControl(f) && activeMember(db, b.sessionId, f) && alive(f), 'Nie możesz sterować tym uczestnikiem.');
    check(!b.pending && !f.action, 'Ready wymaga wolnej akcji.');
    const triggerId = Object.hasOwn(readyTriggers, body.trigger) ? body.trigger : null;
    const trigger = triggerId ? readyTriggers[triggerId].text : (typeof body.trigger === 'string' ? body.trigger.trim() : '');
    check(trigger && trigger.length <= 200, 'Opisz dostrzegalny wyzwalacz (do 200 znaków).');
    check(['attack', 'move', 'spell', 'action'].includes(body.response), 'Wybierz przygotowaną reakcję.');
    const ready = { triggerId, trigger, response: body.response };
    if (body.response === 'action') {
      check(Object.hasOwn(actions, body.readyAction), 'Wybierz przygotowane działanie.');
      const description = typeof body.description === 'string' ? body.description.trim() : '';
      check(body.readyAction !== 'other' || description && description.length <= 300, 'Opisz przygotowane działanie.');
      Object.assign(ready, { action: body.readyAction, ...(description && { description: description.slice(0, 300) }) });
    }
    if (body.response === 'spell') {
      // The spell is cast now and waits; others can counter this casting only.
      const cast = readySpell(f, body);
      if (!cast) { f.action = 'Ready'; return true; }
      Object.assign(ready, { spell: { spellId: cast.spell.id, name: cast.spell.name, level: cast.level, source: cast.source }, concentrationKey: f.concentrationKey });
    }
    f.action = 'Ready';
    f.ready = ready;
    // The plan of a monster belongs to the GM.
    line(f, f.characterId ? `Ready — ${describeReady(ready)}. Wyzwalacz: ${trigger}.` : 'przygotowuje działanie (Ready).');
    return true;
  }
  if (body.kind !== 'ready-trigger') return false;
  // Sent by the GM, or by the player who says that the trigger has happened.
  const f = b.fighters.find(t => t.id === body.actorId);
  check(context() && f?.ready && (gm || canControl(f) && activeMember(db, b.sessionId, f)), 'Ta postać nie ma przygotowanego działania.');
  check(!b.pending, 'Najpierw rozstrzygnij rozpoczęte działanie.');
  if (!confirmed(f, [other(`Wyzwalacz nastąpił: ${f.ready.trigger}.`)], 'Ready', { byGm: gm })) { line(f, 'Ready — MG: wyzwalacz nie nastąpił, przygotowanie trwa.'); return true; }
  (b.events ??= []).push({ type: 'ready', ids: [f.id] });
  return true;
}
export const describeReady = ready => ready.response === 'attack' ? 'jeden atak' : ready.response === 'move' ? 'ruch do szybkości' : ready.response === 'spell' ? `czar ${ready.spell.name}` : ready.description ?? actions[ready.action];
export function dropReady(db, f) {
  if (!f.ready) return;
  const { concentrationKey } = f.ready;
  delete f.ready;
  if (concentrationKey && f.concentrationKey === concentrationKey) endConcentration(db, f);
}
// A readied spell is lost together with its concentration.
export function syncReady(b, log) {
  for (const f of b.fighters) if (f.ready?.concentrationKey && f.ready.concentrationKey !== f.concentrationKey) { delete f.ready; log(b, `${f.name}: przygotowany czar przepada razem z koncentracją.`); }
}

const settleFirst = pending => { const { b } = context(); b.postponed = [{ type: 'settle', pending }, ...(b.postponed ?? [])]; };
// "causeId" and "triggerId" are missing when a person has announced the trigger.
onEvent('ready', ({ ids, triggerId = null, causeId = null, ...details }) => {
  const cause = byId(causeId), waiting = ids.map(byId).filter(f => f?.ready && (!triggerId || f.ready.triggerId === triggerId));
  if (!waiting.length || triggerId && !cause) return;
  openWindow('ready', { type: 'ready', waiting, cause, facts: f => triggerId ? readyTriggers[triggerId].facts(f, cause, details) : [], title: `Ready: ${triggerId ? readyTriggers[triggerId].title(cause, details) : waiting[0].ready.trigger}`, detail: () => '' }, { only: f => waiting.includes(f) });
});
define({
  id: 'ready', rule: 'R21', name: 'Przygotowane działanie (Ready)', on: ['ready', 'casting'],
  offer(f, event) {
    if (!event.waiting.includes(f) || !f.ready || !canReact(f)) return null;
    const { b } = context(), { ready } = f, targets = b.fighters.filter(t => t !== f && alive(t));
    if (ready.response === 'move' && conditionSpeedZero(f)) return null;
    return { useful: true, facts: event.facts(f), text: `${describeReady(ready)}. Możesz też nie reagować; przygotowanie trwa do początku twojej następnej tury.`,
      fields: ready.response === 'attack' ? [select('target', 'Cel', targets.map(t => ({ value: t.id, label: t.name })), (targets.find(t => t === event.cause) ?? targets.find(t => !allies(f, t)) ?? targets[0])?.id)] : [] };
  },
  use(f, event, values) {
    const { b, db, engine } = context(), { ready } = f;
    if (ready.response !== 'attack') react(f, 'Ready');
    delete f.ready;
    if (ready.response === 'attack') { reactionAttack(f, byId(values.target), { title: 'Ready', reason: 'Ready', only: () => true }); return; }
    if (ready.response === 'move') { moveSpecially(f, { name: 'Ready' }); return; }
    if (ready.response === 'spell') {
      const { spellId, level, source } = ready.spell, sheet = casterData(db, f.characterId), spell = sheet.spells.find(s => s.id === spellId);
      check(spell, 'Przygotowany czar nie jest już dostępny.');
      const { action } = ask({ kind: 'cast', to: f.id, title: `Ready: ${spell.name}`, spells: [spellId], paid: { level, source } });
      if (spell.duration?.includes('Koncentracja')) startConcentration(db, f, spell, b); else endConcentration(db, f);
      line(f, `uwalnia przygotowany czar ${spell.name}.`);
      // What has been interrupted waits until the released spell is settled.
      const kept = b.pending;
      b.pending = null;
      engine.release({ ...action, actorId: f.id, spellId, level, source }, { ...sheet, spell, castingLevel: level, ability: spell.ability, attack: spell.attack, dc: spell.dc });
      if (b.pending) settleFirst(b.pending);
      b.pending = kept;
      return;
    }
    if (ready.action === 'dodge') f.dodge = true;
    if (ready.action === 'disengage') { f.disengaged = true; disengages(b, f); }
    line(f, `Ready — ${describeReady(ready)}.`);
    if (ready.action !== 'other') return;
    // At the beginning of a spell the GM settles it at once, because it can spoil the spell.
    if (event.type === 'casting') {
      const { values: { stops } } = ask({ kind: 'form', to: null, about: f.id, title: `${f.name}: Ready — ${ready.description}`, fields: [tick('stops', `Po tym działaniu ${event.cause.name} nie dokończy czaru`)] });
      if (stops) event.stopped = true;
    } else settleFirst({ kind: 'request', actorId: f.id, slot: 'reaction', description: ready.description });
  },
});
