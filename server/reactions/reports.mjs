import { check } from '../../shared/errors.mjs';
import { canSeeConditionTarget } from '../../shared/conditions.mjs';
import { afterDice, beforeD20, reviewSaves } from './d20.mjs';
import { reactionAttack } from './attacks.mjs';
import { ask, causedBy, context } from './flow.mjs';
import { noGuard, prepareDamage } from './damage.mjs';
import { damageTypeName } from '../../shared/warlock.mjs';
import { damage as dealDamage } from '../battle/damage.mjs';
import { reflectThoughtShield } from '../warlock-features.mjs';
import { movedAway } from './facts.mjs';
import { enterReach, leaveReach, passGuard } from './movement.mjs';
import { spellById } from '../../shared/spellcasting.mjs';
import { spellTargets } from './monster-casting.mjs';
import { spellReaches } from './reach.mjs';
import { alive, byId } from './world.mjs';

// Things that happen outside the application: a move on a real map, a roll or an
// attack that the GM settles alone. The GM reports them, and everybody who can
// react is asked in the ordinary way. A player can report only a movement that
// concerns their own creature; the GM then confirms it before any cost.
const say = line => { const { b, log } = context(); log(b, line); };
const abilities = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
const die = n => Number.isInteger(n) && n >= 1 && n <= 20;
const whole = (n, limit) => Number.isInteger(n) && Math.abs(n) <= limit;
const someone = (id, message) => { const f = byId(id); check(f && !(f.deathFailures >= 3), message); return f; };

const moves = {
  'leave-reach'({ body, mover, reactors, gm }) {
    check(!['forced', 'teleport'].includes(body.source), 'Teleportacja i przemieszczenie wbrew woli nie wywołują ataków okazyjnych.');
    check(!mover.disengaged, `${mover.name}: po Wycofaniu ruch nie wywołuje ataków okazyjnych.`);
    if (leaveReach(mover, reactors, { known: gm })) movedAway(context().b, mover, { reported: true });
  },
  'enter-reach': ({ body, mover, reactors, gm }) => { movedAway(context().b, mover, { willing: body.source !== 'forced', reported: true }); enterReach(mover, reactors, { known: gm }); },
  // Sentinel, when the application has not noticed what calls for it.
  guardian: ({ mover, reactors, gm }) => passGuard(mover, reactors, { known: gm }),
};
const rolls = {
  'before-roll'({ body }) {
    const f = someone(body.actorId, 'Wybierz, kto rzuca.'), attack = body.roll === 'attack', target = attack ? someone(body.targetId, 'Wybierz cel ataku.') : null;
    check(['attack', 'save', 'check'].includes(body.roll) && (attack || abilities.includes(body.ability)), 'Wybierz rodzaj rzutu i cechę.');
    const kind = { attack: 'atak', save: 'rzut obronny', check: 'test' }[body.roll];
    const { advantage, disadvantage, bonus } = beforeD20({ kind: body.roll, f, target, ability: body.ability ?? null, melee: body.melee === true, title: `${f.name}: ${kind}${target ? ` → ${target.name}` : ` ${body.ability.toUpperCase()}`} — przed rzutem` }, body.advantage === true, body.disadvantage === true);
    say(`${f.name}: ${kind} — ${advantage === disadvantage ? 'zwykły rzut' : advantage ? 'ułatwienie' : 'utrudnienie'}${bonus ? `, ${bonus > 0 ? '+' : '−'}${Math.abs(bonus)} do wyniku` : ''}.`);
  },
  'same-dice'({ body }) {
    const f = someone(body.actorId, 'Wybierz, kto rzucił.');
    check(die(body.natural), 'Podaj wynik pokazany na obu kościach.');
    afterDice(f, { roll: body.natural, roll2: body.natural }, { advantage: true, disadvantage: false });
  },
  result({ body }) {
    const save = body.roll === 'save', dc = body.dc ?? null;
    check((save || body.roll === 'check') && abilities.includes(body.ability) && (dc === null || whole(dc, 60)), 'Podaj rodzaj rzutu, cechę i ewentualne ST.');
    check(Array.isArray(body.results) && body.results.length > 0 && body.results.length <= 50 && new Set(body.results.map(r => r?.targetId)).size === body.results.length, 'Podaj wyniki rzutów.');
    const conditions = Array.isArray(body.conditions) ? body.conditions.filter(kind => typeof kind === 'string').slice(0, 5) : [];
    const results = body.results.map(({ targetId, natural, total, success }) => {
      const f = someone(targetId, 'Wybierz, kto rzucał.');
      check(die(natural) && whole(total, 99) && typeof success === 'boolean' && (dc === null || success === (total >= dc)), `${f.name}: podaj wynik k20, sumę i zgodny z ST rezultat.`);
      return { f, ability: body.ability, skill: typeof body.skill === 'string' ? body.skill : null, dc, conditions, natural, total, success, modifier: total - natural, reported: total };
    });
    // The spell behind the save, for the reactions that depend on it.
    const { spell } = body;
    check(spell == null || save && typeof spell === 'object' && Number.isInteger(spell.level) && spell.level >= 0 && spell.level <= 9 && (spell.dc == null || whole(spell.dc, 60)), 'Podaj krąg czaru i ewentualne ST.');
    // The form says that a DC written here shows; that of a monster's spell never does.
    reviewSaves(results, { title: save ? 'Rzuty obronne poza aplikacją' : 'Testy poza aplikacją', check: !save, reportedByGm: true, openDc: !spell,
      ...(spell && { casterId: someone(spell.casterId, 'Wybierz, kto rzucił czar.').id, level: spell.level, spellReport: { level: spell.level, dc: spell.dc ?? null, onlyTarget: spell.onlyTarget === true } }) });
    for (const r of results) {
      if (r.success == null) r.success = ask({ kind: 'facts', about: r.f.id, title: `${r.f.name}: wynik zmienia się z ${r.reported} na ${r.total}`, facts: ['Nowy wynik wystarcza do sukcesu.'] }).yes;
      say(`${r.f.name}: ${save ? 'rzut obronny' : 'test'} ${body.ability.toUpperCase()} poza aplikacją — ${r.success ? 'sukces' : 'porażka'}.`);
    }
  },
  // A spell settled at the table that reaches somebody who can keep it away.
  'spell-reaches'({ body }) {
    const caster = someone(body.casterId, 'Wybierz, kto rzucił czar.'), spell = spellById.get(body.spellId), targets = spellTargets(context().b, body.targetIds);
    check(spell && targets.length && Number.isInteger(body.level) && body.level >= spell.level && body.level <= 9, 'Podaj czar, jego krąg i cele.');
    const kept = spellReaches(caster, spell, body.level, targets);
    say(`${caster.name}: ${spell.name}${kept.size ? ` — nie działa na: ${[...kept].map(id => byId(id).name).join(', ')}` : ' — działa na wszystkie cele'}.`);
  },
  // Damage dealt at the table, for example by a trap. Everybody it hurts is asked together.
  harm({ body }) {
    const { b, db, damage } = context(), source = body.sourceId ? someone(body.sourceId, 'Wybierz źródło obrażeń.') : null;
    check(Array.isArray(body.hits) && body.hits.length > 0 && body.hits.length <= 50 && new Set(body.hits.map(hit => hit?.targetId)).size === body.hits.length, 'Podaj, kto otrzymuje obrażenia.');
    check(body.attack == null || ['melee', 'ranged'].includes(body.attack), 'Wybierz rodzaj ataku.');
    const title = typeof body.title === 'string' && body.title.trim() ? body.title.trim().slice(0, 100) : 'Obrażenia zgłoszone przez MG';
    const victims = body.hits.map(({ targetId, parts }) => {
      const f = someone(targetId, 'Wybierz, kto otrzymuje obrażenia.');
      check(Array.isArray(parts) && parts.length > 0 && parts.length <= 6 && parts.every(part => part && whole(part.amount, 9999) && part.amount >= 0 && (part.type == null || typeof part.type === 'string')), `${f.name}: podaj obrażenia i ich typ.`);
      return { f, parts: parts.map(part => ({ type: damageTypeName(part.type ?? null), amount: part.amount })), rules: {}, guard: noGuard() };
    });
    const cause = { title, sourceId: source?.id ?? null, attacker: source, ...(body.attack && { attack: true, melee: body.attack === 'melee' }) };
    causedBy(source?.id ?? null, () => {
      prepareDamage(victims, cause);
      for (const victim of victims) {
        const dealt = damage(victim.f, 0, null, { victim, cause });
        say(`${victim.f.name}: ${title}, obrażenia: ${victim.f.lastDamage.amount}.`);
        const psychic = dealt.filter(part => part.type === 'psychiczne').reduce((sum, part) => sum + part.amount, 0);
        if (source && victim.f.thoughtShield && psychic > 0) reflectThoughtShield(db, b, victim.f, source, 'psychiczne', psychic, dealDamage, context().log);
      }
    });
  },
  // Whatever has carried a creature elsewhere, when nobody's reach matters: a push, a
  // pull, a teleport or a move on the table. What was known about its place is gone.
  moved({ body }) {
    const movers = Array.isArray(body.moverIds) ? [...new Set(body.moverIds)].map(id => someone(id, 'Wybierz, kto zmienił miejsce.')) : [];
    check(movers.length, 'Wybierz, kto zmienił miejsce.');
    for (const f of movers) movedAway(context().b, f, { willing: body.source === 'own' });
    say(`Zmiana miejsca: ${movers.map(f => f.name).join(', ')}.`);
  },
  // An attack that some other rule allows, for example a Legendary Action.
  attack({ body }) {
    const f = someone(body.actorId, 'Wybierz atakującego.'), target = someone(body.targetId, 'Wybierz cel ataku.');
    check(f !== target && alive(f) && canSeeConditionTarget(f, target) !== undefined, 'Ta istota nie może teraz atakować.');
    const reason = typeof body.reason === 'string' && body.reason.trim() ? body.reason.trim().slice(0, 100) : 'Atak poza turą';
    reactionAttack(f, target, { title: reason, reason, only: () => true, slot: body.reaction === true });
  },
};

export function handleReport({ b, db, body, gm, canControl, activeMember }) {
  if (body.kind !== 'event-report') return false;
  check(context(), 'Zgłoszenia zdarzeń wymagają włączonych reakcji.');
  if (Object.hasOwn(rolls, body.event)) {
    check(gm, 'To zdarzenie zgłasza MG.');
    rolls[body.event]({ body });
    return true;
  }
  check(Object.hasOwn(moves, body.event), 'Nieznane zdarzenie.');
  const mover = someone(body.moverId, 'Wybierz, kto się poruszył.');
  const reactors = gm ? body.reactorIds : [body.actorId];
  if (!gm) {
    const own = byId(body.actorId);
    check(own && canControl(own) && activeMember(db, b.sessionId, own), 'Możesz zgłosić zdarzenie tylko dla swojej postaci.');
  }
  check(Array.isArray(reactors) && reactors.length, 'Wybierz, kto może zareagować.');
  moves[body.event]({ body, mover, reactors, gm });
  return true;
}
