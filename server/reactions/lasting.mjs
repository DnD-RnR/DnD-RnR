import { check } from '../../shared/errors.mjs';
import { hasTimedModifier } from '../../shared/timed-effects.mjs';
import { cannotHarm, isIncapacitated } from '../../shared/conditions.mjs';
import { damageTypeName } from '../../shared/warlock.mjs';
import { healTarget } from '../cleric.mjs';
import { endConcentration } from '../concentration.mjs';
import { onSettledAttack } from './attacks.mjs';
import { beforeEveryRoll } from './d20.mjs';
import { addDamageDie } from './defense.mjs';
import { changeTimed, spendSphere, spheresOf, timed } from './effects.mjs';
import { onEvent } from './events.mjs';
import { agree, ask, context } from './flow.mjs';
import { confirmed, stateTogether, within } from './facts.mjs';
import { rollFor, select } from './questions.mjs';
import { addMark } from './marks.mjs';
import { whenCast } from './casting.mjs';
import { chargesWard, chargeWard } from '../class-abilities.mjs';
import { alive, allies, byId, mod, resources, sheet, turnKey } from './world.mjs';
import { define } from './window.mjs';

// What a spell cast earlier lets its owner do, without a reaction.
const say = text => { const { b, log } = context(); log(b, text); };

// Entropic Embrace, Touch of the Void: once on each own turn, more damage or
// more healing for one creature.
const touch = f => turnKey().endsWith(`:${f.id}`) && f.voidTurn !== turnKey() ? timed(f, 'entropic-embrace') : null;
const list = targets => targets.length > 1 ? [select('target', 'Kogo dotyczy', targets.map(t => ({ value: t.id, label: t.name })))] : [];
define({
  id: 'entropic-touch', rule: 'R46', name: 'Touch of the Void', on: 'damage', order: 10,
  offer(f, event) {
    const effect = event.sourceId === f.id && touch(f), hurt = effect ? event.hurt.filter(victim => victim.f !== f).map(victim => victim.f) : [];
    return hurt.length ? { useful: hurt.some(t => !allies(f, t)), price: 0, cost: 'raz w twojej turze, bez reakcji', fields: list(hurt), text: `+${effect.level}k4 obrażeń nekrotycznych dla jednej istoty.` } : null;
  },
  use(f, event, values) {
    const victim = event.victims.find(({ f: t }) => t.id === values.target) ?? event.hurt.find(({ f: t }) => t !== f);
    const rolled = rollFor(f, 'Touch of the Void', touch(f).level, 4);
    f.voidTurn = turnKey();
    // A successful save does not halve it: only the spell itself is halved.
    victim.parts = [...victim.parts, { type: 'nekrotyczne', amount: rolled, whole: true }];
    say(`${f.name}: Touch of the Void → ${victim.f.name}, +${rolled}.`);
  },
});
onEvent('healed', ({ healerId, targetIds }) => {
  const f = byId(healerId), targets = targetIds.map(byId).filter(t => t && t.hp < t.maxHp), effect = f && targets.length && touch(f);
  if (!effect) return;
  const { option, values } = ask({ kind: 'choice', to: f.id, about: 'void', title: 'Touch of the Void', pass: true, options: [{ id: 'heal', name: 'Ulecz mocniej', cost: 'raz w twojej turze, bez reakcji', text: `+${effect.level}k4 PW dla jednej istoty.`, fields: list(targets) }] });
  if (!option) return;
  const { b, db, persistVitals } = context(), target = byId(values.target) ?? targets[0];
  f.voidTurn = turnKey();
  const restored = healTarget(db, target, rollFor(f, 'Touch of the Void', effect.level, 4), persistVitals);
  context().log(b, `${f.name}: Touch of the Void → ${target.name}, +${restored} PW.`);
});

// Fount of Moonlight: 2d6 more on a hit with a melee attack.
onSettledAttack(({ attacker, r, melee }) => {
  const p = context().b.pending;
  if (r.hit && melee && p && timed(attacker, 'fount-of-moonlight')) addDamageDie(p, { id: 'moonlight', label: 'Fount of Moonlight', count: 2, sides: 6, type: 'promieniste' });
});
// Power Word Pain: everything but Constitution saves is harder.
beforeEveryRoll(event => {
  if (hasTimedModifier(event.f, 'pain') && !(event.kind === 'save' && event.ability === 'con')) event.disadvantage = true;
});

// Confusion decides at the start of each turn what the creature can do in it.
const directions = ['na północ', 'na wschód', 'na południe', 'na zachód'];
onEvent('turn-start', ({ actorId }) => {
  const f = byId(actorId);
  if (!alive(f) || !hasTimedModifier(f, 'confusion')) return;
  const roll = rollFor(f, 'Confusion: zachowanie w tej turze', 1, 10);
  addMark(context().b, f, { kind: 'confused', ownerId: f.id, until: 'end', roll, name: `Confusion: ${roll}` });
  const way = roll === 1 ? directions[rollFor(f, 'Confusion: kierunek ruchu', 1, 4) - 1] : null;
  say(`${f.name}: Confusion ${roll} — ${roll === 1 ? `bez akcji, cały ruch ${way}` : roll < 7 ? 'bez ruchu i akcji' : roll < 9 ? 'bez ruchu; jeden atak wręcz przeciw losowej istocie w zasięgu, którą losuje MG' : 'zachowuje się swobodnie'}.`);
});

// The first Abjuration spell of a day raises the ward, the next ones mend it.
whenCast((f, spell, level, source) => {
  const own = sheet(f);
  if (!own || !chargesWard(own, spell, source)) return;
  const message = resources(f, state => chargeWard({ ...own, state }, level, mod(f, 'int')));
  f.arcaneWard = { ...resources(f).arcaneWard };
  say(`${f.name}: ${message}`);
});

const energies = ['Acid', 'Cold', 'Fire', 'Lightning', 'Thunder'];
const strikes = {
  'energy-blast': { spell: 'elminster-s-effulgent-spheres', name: 'Energy Blast', dice: 3, sides: 6, types: energies, bonus: () => 0, pay(f) { spendSphere(f); } },
  'holy-star': { spell: 'holy-star-of-mystra', name: 'Holy Star of Mystra', dice: 4, sides: 10, types: ['Force', 'Radiant'], bonus: effect => effect.ability ?? 0 },
};
export function handleLasting({ b, db, body, gm, canControl, activeMember }) {
  // In a small room the GM says once where everybody stands now, see facts.mjs.
  if (body.kind === 'close-together') {
    check(context() && gm && (body.feet === null || [30, 60, 120].includes(body.feet)), 'Odległość wszystkich istot podaje MG: 30, 60 albo 120 stóp.');
    if (body.feet) b.closeTogether = stateTogether(b, body.feet); else delete b.closeTogether;
    // The newer statement counts also for an aura that reaches so far.
    for (const f of b.fighters) if (body.feet && f.aura?.feet >= body.feet) delete f.auraRuling;
    say(body.feet ? `MG: wszyscy widzą się teraz nawzajem i są w odległości do ${body.feet} stóp.` : 'MG: odległości i widoczność znów potwierdzane osobno.');
    return true;
  }
  if (body.kind === 'block-reactions') {
    const f = b.fighters.find(f => f.id === body.fighterId);
    check(gm && f && typeof body.blocked === 'boolean', 'O braku reakcji spoza zasad aplikacji decyduje MG.');
    f.marks = (f.marks ?? []).filter(mark => !(mark.kind === 'no-reactions' && mark.until === 'gm'));
    if (body.blocked) f.marks.push({ kind: 'no-reactions', ownerId: f.id, until: 'gm', name: 'MG: bez reakcji' });
    if (!f.marks.length) delete f.marks;
    context()?.log(b, `${f.name}: MG ${body.blocked ? 'odbiera możliwość reakcji' : 'przywraca możliwość reakcji'}.`);
    return true;
  }
  // Extra reactions that only the card describes, for example the heads of a Hydra.
  if (body.kind === 'restore-reaction') {
    const f = b.fighters.find(f => f.id === body.fighterId);
    check(gm && f?.reaction, 'Reakcję może zwrócić MG, gdy została zużyta.');
    f.reaction = '';
    context()?.log(b, `${f.name}: MG zwraca reakcję.`);
    return true;
  }
  if (!strikes[body.kind] && body.kind !== 'respite') return false;
  const f = b.fighters[b.turn];
  check(context() && canControl(f) && activeMember(db, b.sessionId, f) && alive(f) && !isIncapacitated(f), 'Nie możesz sterować tym uczestnikiem.');
  check(!b.pending && !b.fighters.some(f => f.concentrationDC), 'Najpierw rozstrzygnij rozpoczęte działanie.');
  const target = byId(body.targetId);
  if (body.kind === 'respite') { respite(f, target); return true; }
  const strike = strikes[body.kind], effect = timed(f, strike.spell);
  check(effect && (body.kind !== 'energy-blast' || spheresOf(f)), `${strike.name}: czar nie działa.`);
  check(target && target !== f && alive(target) && !cannotHarm(f, target) && strike.types.includes(body.damageType), 'Wybierz cel i rodzaj obrażeń.');
  check(Number.isInteger(effect.attack), 'Uzupełnij cechę czarowania postaci.');
  // The bolt of the turn in which the star appears is a part of the casting.
  const free = body.kind === 'holy-star' && effect.castTurn === turnKey() && !effect.struck;
  check(free || !f.bonus, 'Akcja dodatkowa została wykorzystana.');
  if (free) changeTimed(f, strike.spell, own => { own.struck = true; }); else f.bonus = strike.name;
  strike.pay?.(f);
  b.pending = { kind: 'spell', actorId: f.id, spellName: strike.name, spellId: body.kind, spellLevel: 0, castingLevel: effect.level, castingId: effect.castingId, stage: 'attack', attackBonus: effect.attack, dc: effect.dc ?? null, targets: [{ id: target.id }], remainingTargets: [],
    spec: { mode: 'attack', dice: strike.dice, sides: strike.sides, bonus: strike.bonus(effect), type: body.damageType } };
  say(`${f.name}: ${strike.name} → ${target.name} (${damageTypeName(body.damageType)}).`);
  return true;
}
// The healing ends the spell at once, for everybody it protected.
function respite(f, target) {
  const { b, db } = context(), cloak = timed(f, 'alustriel-s-mooncloak');
  check(cloak?.sourceFighterId === f.id, 'Alustriel’s Mooncloak nie działa.');
  check(!f.action, 'Respite wymaga akcji Magia.');
  check(target && alive(target) && allies(f, target), 'Wybierz siebie albo sojusznika w aurze.');
  agree(confirmed(f, [within(f, target, 20)], 'Respite'), 'MG: cel nie jest w aurze.');
  f.action = 'Respite';
  b.pending = { kind: 'spell', actorId: f.id, spellName: 'Respite', spellId: 'respite', spellLevel: 0, castingLevel: cloak.level, castingId: cloak.castingId, stage: 'effect', attackBonus: null, dc: null, targets: [{ id: target.id }], remainingTargets: [],
    spec: { mode: 'heal', dice: 4, sides: 10, bonus: cloak.ability ?? 0 } };
  endConcentration(db, f);
  say(`${f.name}: Respite → ${target.name}. Alustriel’s Mooncloak się kończy.`);
}
