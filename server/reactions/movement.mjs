import { canSeeConditionTarget, cannotHarm, conditionSpeedZero, isIncapacitated } from '../../shared/conditions.mjs';
import { check } from '../../shared/errors.mjs';
import { hasSpellCondition } from '../spell-conditions.mjs';
import { moveCost, movementModes, speedIn } from '../battle/movement.mjs';
import { onOpportunityHit, reactionAttack } from './attacks.mjs';
import { castableActions } from './casting.mjs';
import { onEvent } from './events.mjs';
import { confirmed, movedAway, other, sees, within } from './facts.mjs';
import { ask, context, emit } from './flow.mjs';
import { hasMark } from './marks.mjs';
import { stop } from './place.mjs';
import { askWhoseReach, queued, settleReady, triggerReady } from './ready-triggers.mjs';
import { several, text, tick } from './questions.mjs';
import { alive, allies, byId, canReact, hasFeat, polearms, react } from './world.mjs';
import { define, openWindow } from './window.mjs';

// Reactions to movement. Without a map nobody can tell whose reach a creature
// leaves or enters, so somebody has to say it: the one who moves together with
// the move, the GM at any time, or a player who wants to react.
const say = line => { const { b, log } = context(); log(b, line); };
const moving = f => alive(f) && !isIncapacitated(f) && !conditionSpeedZero(f);
const list = value => Array.isArray(value) ? value : [];
function named(ids, mover) {
  const chosen = list(ids).map(byId);
  check(chosen.every(f => f && f !== mover) && new Set(ids).size === chosen.length, 'Wybierz uczestników walki, których zasięgu dotyczy ruch.');
  return new Set(chosen.map(f => f.id));
}

// Before the creature leaves. The creatures are asked in one window; the first one
// that stops it ends the window, because then nobody's reach is left any more.
export function leaveReach(mover, ids, { known = true } = {}) {
  const reactors = named(ids, mover);
  if (!context() || !reactors.size) return true;
  // A prepared action does not hold the move; it waits for its end.
  const held = () => (context().b.postponed ?? []).filter(next => !['ready', 'new-place'].includes(next.type)).length, waiting = held(), interrupted = () => held() > waiting;
  openWindow('leave-reach', { type: 'leave-reach', mover, known, title: `${mover.name} opuszcza zasięg`, detail: () => 'Atak następuje, zanim cel opuści zasięg.' }, { only: f => reactors.has(f.id), over: () => !moving(mover) || interrupted() });
  if (!moving(mover)) say(`${mover.name}: ruch przerwany, zanim opuszcza zasięg.`);
  else if (interrupted()) say(`${mover.name}: ruch czeka na rozliczenie reakcji.`);
  return moving(mover) && !interrupted();
}
// After the creature has come closer, in any way.
export function enterReach(mover, ids, { known = true } = {}) {
  const reactors = named(ids, mover);
  if (!context() || !reactors.size) return;
  openWindow('enter-reach', { type: 'enter-reach', mover, known, title: `${mover.name} wchodzi w zasięg`, detail: () => '' }, { only: f => reactors.has(f.id), over: () => !alive(mover) });
  if (alive(mover)) triggerReady('enter-reach', mover, { among: reactors, known });
}
// The ordinary move of a turn, see server/battle/basic.mjs.
const flyby = f => context()?.b.monsterStatBlocks?.[f.monsterStatBlockId]?.traits?.some(trait => trait.name === 'Flyby');
export const passReach = (mover, { leaves, movementMode }, options) => mover.disengaged || movementMode === 'fly' && flyby(mover) || leaveReach(mover, leaves, options);
// The GM is asked about a prepared action only when the one who moves has not
// named its owner, because a player does not know what the others wait for.
export function arrive(mover, { enters }, { known }) {
  enterReach(mover, enters, { known });
  if (known || !context() || !alive(mover)) return;
  askWhoseReach(mover, list(enters));
}
export const disengages = (b, mover) => emit(b, { type: 'disengage', moverId: mover.id });
onEvent('disengage', ({ moverId }) => { if (alive(byId(moverId))) passGuard(byId(moverId)); });
export function passGuard(mover, ids = null, { known = true } = {}) {
  const reactors = ids && named(ids, mover);
  openWindow('disengage', { type: 'disengage', mover, known, title: `${mover.name}: Wycofanie (Disengage) albo trafienie kogoś innego`, detail: () => '' }, { only: f => !reactors || reactors.has(f.id), over: () => !alive(mover) });
}

const mayOpportunity = (f, target) => canReact(f) && target !== f && canSeeConditionTarget(f, target) && !cannotHarm(f, target) && !hasSpellCondition(f, 'shocking-grasp') && !f.brutalEffects?.some(effect => effect.kind === 'no-opportunity') && !hasMark(f, 'lethargy')
  // A familiar cannot attack, except when its owner commands it.
  && f.summon?.kind !== 'familiar';
const armed = f => !f.characterId || context().engine.attacksOf(f).some(attack => attack.melee);
// The GM who names the creatures says at the same time that they see the mover.
const left = (f, event) => event.known ? [] : [sees(f, event.mover), other(`${event.mover.name} opuszcza zasięg ${f.name} własnym ruchem.`)];

define({
  id: 'opportunity-attack', rule: 'R03', name: 'Atak okazyjny', on: 'leave-reach',
  offer: (f, event) => mayOpportunity(f, event.mover) && armed(f) ? { useful: !allies(f, event.mover), facts: left(f, event), text: `Jeden atak wręcz bronią albo bez broni: ${event.mover.name}.` } : null,
  use(f, event) { reactionAttack(f, event.mover, { title: 'Atak okazyjny', reason: 'Atak okazyjny', opportunity: true }); },
}, {
  id: 'sentinel-guardian', rule: 'R04', name: 'Sentinel (Guardian)', on: ['attack-struck', 'disengage'],
  offer(f, event) {
    const target = event.mover ?? event.attacker;
    if (event.target === f || !hasFeat(f, 'Sentinel') || !alive(target) || !mayOpportunity(f, target) || !armed(f)) return null;
    return { useful: !allies(f, target), facts: [within(f, target, 5), sees(f, target), ...(event.known === false ? [other(`${target.name} właśnie wykonał(a) Wycofanie albo trafił(a) kogoś innego niż ${f.name}.`)] : [])], text: `Atak okazyjny: ${target.name}. Trafienie zatrzymuje go do końca tej tury.` };
  },
  use(f, event) { reactionAttack(f, event.mover ?? event.attacker, { title: 'Sentinel', reason: 'Atak okazyjny (Sentinel)', opportunity: true }); },
}, {
  id: 'war-caster', rule: 'R05', name: 'War Caster: czar', on: 'leave-reach',
  offer(f, event) {
    if (!hasFeat(f, 'War Caster') || !mayOpportunity(f, event.mover)) return null;
    const spells = castableActions(f);
    return spells.length ? { useful: !allies(f, event.mover), facts: left(f, event), price: 1.5, cost: 'reakcja i koszt czaru', text: `Zamiast ataku okazyjnego czar o czasie rzucania „akcja”, skierowany tylko w: ${event.mover.name}.` } : null;
  },
  use(f, event) {
    const { mover } = event, { action } = ask({ kind: 'cast', to: f.id, title: 'War Caster', targetId: mover.id, spells: castableActions(f) });
    castAt(f, action, mover, 'War Caster');
  },
}, {
  id: 'reactive-strike', rule: 'R27', name: 'Reactive Strike (Polearm Master)', on: 'enter-reach',
  offer(f, { mover, known }) {
    const weapons = hasFeat(f, 'Polearm Master') && canReact(f) && !cannotHarm(f, mover) ? polearms(f) : [];
    return weapons.length ? { useful: !allies(f, mover), facts: known ? [] : [other(`${mover.name} wchodzi w zasięg broni drzewcowej: ${f.name}.`)], text: `Jeden atak trzymaną bronią drzewcową: ${mover.name}. Nie jest to atak okazyjny.` } : null;
  },
  use(f, { mover }) { const weapons = polearms(f); reactionAttack(f, mover, { title: 'Reactive Strike', reason: 'Reactive Strike', only: attack => weapons.includes(attack.id), melee: true }); },
});
onOpportunityHit((f, target) => { if (hasFeat(f, 'Sentinel')) stop(target, 'Sentinel: Halt'); });

// A spell cast at one creature as a part of a reaction. Its attack, saves and
// damage are settled afterwards with the ordinary forms.
export function castAt(f, action, target, name) {
  const { b, engine } = context(), spell = sheetSpell(f, action.spellId);
  check(spell && castableActions(f).includes(spell.id), 'Ten czar nie pasuje do tej reakcji.');
  if (!spell.effect && !confirmed(f, [other(`${spell.name} jest skierowany wyłącznie w: ${target.name}.`)], name)) return false;
  const kept = b.pending;
  b.pending = null;
  engine.cast({ ...action, actorId: f.id, targetIds: Array(Math.max(1, list(action.targetIds).length)).fill(target.id) });
  const started = b.pending;
  b.pending = kept;
  if (started) (b.postponed ??= []).push({ type: 'settle', pending: started });
  return true;
}
const sheetSpell = (f, spellId) => context().casters.get(f.characterId)?.spells.find(spell => spell.id === spellId);

// A move given by a reaction or another special effect. It has its own counter and
// can be made in several stretches. "share" is the part of the Speed; "provokes"
// says whether opportunity attacks are possible ("except" leaves out one creature);
// a "required" move goes on until the GM says that the way is closed.
export function moveSpecially(f, { share = 1, name, provokes = true, except = null, required = false, between = null, used = 0 }) {
  const { b } = context();
  for (let stretch = 0; ; stretch++) {
    const limits = Object.fromEntries(movementModes.map(mode => [mode, Math.floor(speedIn(f, mode) * share)]).filter(([, feet]) => feet > 0));
    const limit = Math.max(0, ...Object.values(limits));
    if (!moving(f) || limit - used < 1) break;
    const { pass, action } = ask({ kind: 'move', to: f.id, title: name, limits, used, required, pass: !required,
      detail: provokes ? except ? `Nie wywołuje ataków okazyjnych: ${except.name}.` : 'Może wywołać ataki okazyjne.' : 'Bez ataków okazyjnych.' });
    if (pass) break;
    const { mode, cost } = moveCost(b, f, action);
    check(used + cost <= (limits[mode] ?? 0), `${name}: zostało ${Math.max(0, (limits[mode] ?? 0) - used)} stóp.`);
    const { leaves, enters, closed, reason } = whoseReach(f, name, { provokes, except, required, feet: action.feet });
    if (!leaveReach(f, leaves)) {
      // A spell of War Caster is settled first; then the same move goes on.
      if (moving(f)) b.postponed.push({ type: 'special-move', actorId: f.id, move: { share, name, provokes, exceptId: except?.id ?? null, required, used } });
      break;
    }
    used += cost;
    if (mode === 'fly') f.aloft = true; else if (f.aloft) f.aloft = false;
    movedAway(b, f, { reported: true });
    say(`${f.name}: ${name}, ruch ${action.feet} stóp (${used} z ${limits[mode]}, bez zwykłego ruchu).`);
    // Each stretch is a move of its own for those who wait for it.
    const before = queued();
    enterReach(f, enters);
    if (stretch === 0) between?.();
    const settled = settleReady(before);
    if (!settled && !closed && moving(f)) { b.postponed.push({ type: 'special-move', actorId: f.id, move: { share, name, provokes, exceptId: except?.id ?? null, required, used } }); break; }
    if (closed) { say(`${f.name}: MG kończy ruch${reason ? ` — ${reason}` : ''}.`); break; }
  }
  return used;
}
onEvent('special-move', ({ actorId, move: { exceptId, ...move } }) => { const f = byId(actorId); if (alive(f)) moveSpecially(f, { ...move, except: byId(exceptId) ?? null }); });
// The GM is asked only when the answer can change something.
function whoseReach(f, name, { provokes, except, required, feet }) {
  const { b } = context(), option = t => ({ value: t.id, label: t.name }), foes = b.fighters.filter(t => t !== f && alive(t) && !allies(t, f));
  const threats = provokes ? foes.filter(t => t !== except && mayOpportunity(t, f) && (armed(t) || hasFeat(t, 'War Caster'))) : [];
  const polearm = foes.filter(t => canReact(t) && (hasFeat(t, 'Polearm Master') && polearms(t).length || t.ready?.triggerId === 'enter-reach'));
  const fields = [...(threats.length ? [several('leaves', 'Czyj zasięg opuszcza', threats.map(option), { min: 0 })] : []), ...(polearm.length ? [several('enters', 'W czyj zasięg wchodzi', polearm.map(option), { min: 0 })] : []),
    ...(required ? [tick('closed', 'Dalsza droga jest zamknięta (ściana, przepaść, zagrożenie)'), text('reason', 'Powód')] : [])];
  if (!fields.length) return {};
  return ask({ kind: 'form', to: null, about: f.id, title: `${f.name}: ${name}, ruch ${feet} stóp`, fields }).values;
}

// Dissonant Whispers: whoever failed has to run, with their own reaction.
onEvent('flee', ({ targetId, sourceId, name }) => {
  const f = byId(targetId), source = byId(sourceId);
  if (!moving(f) || !canReact(f)) return;
  react(f, `${name} — ruch`);
  say(`${f.name}: zużywa reakcję i musi oddalić się najbezpieczniejszą drogą${source ? ` od: ${source.name}` : ''}.`);
  moveSpecially(f, { name, required: true });
});
