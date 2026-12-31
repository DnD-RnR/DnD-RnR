import { check } from '../../shared/errors.mjs';
import { canSeeConditionTarget, cannotHarm, isIncapacitated } from '../../shared/conditions.mjs';
import { warlockProfile } from '../../shared/warlock.mjs';
import { spellById } from '../../shared/spellcasting.mjs';
import { spellAction } from '../../shared/combat-spells.mjs';
import { casterData, resourceState, saveResources, spendSpell } from '../spell-resources.mjs';
import { endConcentration, startConcentration } from '../concentration.mjs';
import { endProtectiveSpell } from '../protective-spells.mjs';
import { endSpeciesHide } from '../species.mjs';
import { context } from './flow.mjs';
import { select } from './questions.mjs';
import { sees, within } from './facts.mjs';
import { askSave } from './d20.mjs';
import { define, openWindow } from './window.mjs';
import { allies, byId, canReact, canSpeakSpells, resources } from './world.mjs';

// Casting a spell as a reaction, and what others may do about any spell being cast.
const concentrates = spell => Boolean(spell.duration?.includes('Koncentracja'));
function caster(f) {
  const ctx = context();
  ctx.casters ??= new Map();
  if (!ctx.casters.has(f.characterId)) ctx.casters.set(f.characterId, casterData(ctx.db, f.characterId));
  return ctx.casters.get(f.characterId);
}
// The ways to pay for a spell now, the cheapest first. A slot is possible once a turn.
export function spellPayments(f, spellId) {
  if (!f.characterId || !canSpeakSpells(f)) return [];
  const c = caster(f), spell = c.spells.find(s => s.id === spellId);
  if (!spell || c.error || c.blocked) return [];
  const free = [['originFreeCast', 'origin', 'atut, bez miejsca'], ['legacyFreeCast', 'legacy', 'gatunek, bez miejsca'], ['signatureFreeCast', 'signature', 'Signature Spells, bez miejsca'],
    ['naturalRecoveryFreeCast', 'natural-recovery', 'Natural Recovery, bez miejsca'], ['arcanumRemaining', 'arcanum', 'Mystic Arcanum']]
    .filter(([key]) => spell[key]).map(([, source, label]) => ({ value: `${source}:${spell.level}`, label: `${spell.level}. krąg · ${label}`, level: spell.level, price: 0.5 }));
  const slots = (context().b.slotCasters ?? []).includes(f.id) ? [] : c.slots.filter(slot => slot.level >= spell.level && slot.remaining > 0)
    .map(slot => ({ value: `${slot.source}:${slot.level}`, label: `miejsce ${slot.level}. kręgu (zostało ${slot.remaining})`, level: slot.level, price: slot.level }));
  return [...free, ...slots];
}
// Spells that take an action and can be aimed at one creature, for War Caster.
export function castableActions(f) {
  if (!f.characterId || !canSpeakSpells(f) || caster(f).error || caster(f).blocked) return [];
  return caster(f).spells.filter(spell => spell.action === 'action' && !spell.ritualOnly && !spell.effect?.self && !spell.effect?.zone && !(spell.effect?.area && !spell.effect.maxTargets)
    && !['heal', 'temp-hp', 'restore-condition'].includes(spell.effect?.mode) && (spell.level === 0 || spellPayments(f, spell.id).length)).map(spell => spell.id);
}
export const castSlots = f => f.characterId ? caster(f).slots : [];
// A slot given up for a feature, without casting anything.
export function spendSlot(f, payment) {
  const [source, level] = payment.split(':'), slot = castSlots(f).find(slot => slot.source === source && slot.level === Number(level));
  check(slot?.remaining > 0, 'Brak dostępnego miejsca na czar.');
  resources(f, state => {
    if (source === 'pact') state.pactSpent++;
    else state.spent[slot.level - 1] = (state.spent[slot.level - 1] ?? 0) + 1;
  });
  context().casters.delete(f.characterId);
}
export const spellNumbers = (f, spellId) => { const { dc, attack, ability } = caster(f).spells.find(s => s.id === spellId); return { dc, attack, ability }; };
export const paymentField = payments => payments.length > 1 ? [select('payment', 'Czym rzucasz', payments)] : [];
export const paymentOf = (payments, values) => values.payment ?? payments[0].value;

// The components others can notice, see Psychic Spells of the Great Old One.
export function visibleComponents(c) {
  const hidden = c.character?.class && warlockProfile(c.character, c.stats.values.cha, c.state).greatOldOne && ['Enchantment', 'Illusion'].includes(c.spell.school);
  return (c.spell.components ?? '').split(',').map(part => part.trim()).filter(part => part && (!hidden || !['V', 'S'].includes(part))).join(', ');
}
// Others may answer a spell while it is being cast. False when it was stopped.
export function castingGoesOn(f, spell, level, components) {
  if (!context()) return true;
  const event = { type: 'casting', casterId: f.id, spell, level, components, stopped: false,
    title: `${f.name} rzuca ${spell.name}${level ? ` (${level}. krąg)` : ''}`, detail: () => `Komponenty: ${components || 'niewidoczne'}.` };
  openWindow('casting', event, { over: () => event.stopped, only: other => other.id !== f.id });
  return !event.stopped;
}
// A stopped spell costs the action, but not the slot.
export function refundCasting(f, source, level, concentrationKey) {
  const { db, b, log } = context();
  if (['slot', 'pact'].includes(source) && level > 0) {
    if (f.characterId) {
      const state = resourceState(db, f.characterId);
      if (source === 'pact') state.pactSpent = Math.max(0, state.pactSpent - 1);
      else state.spent[level - 1] = Math.max(0, state.spent[level - 1] - 1);
      saveResources(db, f.characterId, state);
    }
    b.slotCasters = (b.slotCasters ?? []).filter(id => id !== f.id);
    log(b, `${f.name}: miejsce na przerwany czar nie zostało zużyte; działanie pozostaje zużyte.`);
  }
  if (concentrationKey && f.concentrationKey === concentrationKey) endConcentration(db, f);
}
// Ready: the spell is cast now, with an action, and its energy is held.
export function readySpell(f, { spellId, level, source }) {
  const spell = f.characterId && caster(f).spells.find(s => s.id === spellId);
  check(spell?.action === 'action' && !spell.ritualOnly, 'Przygotować można czar o czasie rzucania „akcja”.');
  check(canSpeakSpells(f), 'Szał albo Wild Shape uniemożliwia rzucanie czarów.');
  return castReaction(f, spellId, `${source}:${level}`, { ready: true });
}
export function castReaction(f, spellId, payment, { ready = false } = {}) {
  const ctx = context(), { db, b, log } = ctx;
  check(ready || canReact(f), 'Reakcja jest niedostępna.');
  if (!f.characterId) {
    const spell = spellById.get(spellId);
    f.reaction = `Czar: ${spell.name}`;
    log(b, `${f.name}: ${spell.name} — reakcja.`);
    return castingGoesOn(f, spell, spell.level, spell.components) ? { spell, level: spell.level, source: 'none', dc: monsterSpellDc(f), attack: null, ability: null } : null;
  }
  const [source, level] = payment.split(':');
  const c = spendSpell(db, f.characterId, spellId, Number(level), source);
  ctx.casters?.delete(f.characterId);
  check(!c.blocked, 'Brak wyszkolenia w założonym pancerzu blokuje rzucanie czarów.');
  if (['slot', 'pact'].includes(source) && c.spell.level > 0) {
    check(!(b.slotCasters ?? []).includes(f.id), 'W tej turze wykorzystano już miejsce na czar.');
    b.slotCasters = [...(b.slotCasters ?? []), f.id];
  }
  if (!ready) f.reaction = `Czar: ${c.spell.name}`;
  endProtectiveSpell(db, f, 'sanctuary');
  if (/\bV\b/.test(c.spell.components ?? '')) endSpeciesHide(db, f);
  if (ready || concentrates(c.spell)) startConcentration(db, f, ready ? { id: 'ready', name: `Ready: ${c.spell.name}`, duration: '' } : c.spell, b);
  const key = ready || concentrates(c.spell) ? f.concentrationKey : null;
  log(b, `${f.name}: ${c.spell.name} (${c.castingLevel}. krąg, ${['slot', 'pact'].includes(source) ? 'zużyto miejsce' : 'bez miejsca'}) — ${ready ? 'przygotowany (Ready)' : 'reakcja'}.`);
  if (castingGoesOn(f, c.spell, c.castingLevel, visibleComponents(c))) { spellWasCast(f, c.spell, c.castingLevel, source); return { ...c, level: c.castingLevel, source }; }
  refundCasting(f, source, c.castingLevel, key);
  return null;
}
// Features that notice a finished spell of their owner, for example Arcane Ward.
const castWatchers = [];
export const whenCast = watcher => castWatchers.push(watcher);
export function spellWasCast(f, spell, level, source) { for (const watcher of castWatchers) watcher(f, spell, level, source); }

export const statBlockOf = f => context().b.monsterStatBlocks?.[f.monsterStatBlockId];
export const monsterSpellDc = f => f.counterspellDC ?? Number(JSON.stringify(statBlockOf(f)?.actions ?? '').match(/spell save DC (\d+)/i)?.[1] ?? NaN);
const monsterCasts = (f, name) => new RegExp(`\\bcasts? [^.]*${name}`, 'i').test(JSON.stringify(statBlockOf(f)?.reactions ?? ''));
// What a creature needs to cast this spell as a reaction, or null.
export function castable(f, spellId) {
  if (!canReact(f)) return null;
  const spell = spellById.get(spellId);
  if (!f.characterId) return monsterCasts(f, spell.name) || spellId === 'counterspell' && Number.isInteger(f.counterspellDC)
    ? { payments: [], fields: [], cost: 'reakcja', price: 1, dc: monsterSpellDc(f), ability: null, cast: () => castReaction(f, spellId) } : null;
  const payments = spellPayments(f, spellId);
  if (!payments.length) return null;
  return { payments, fields: paymentField(payments), cost: `reakcja, ${payments.length > 1 ? 'miejsce do wyboru' : payments[0].label}`, price: 1 + payments[0].price, ...spellNumbers(f, spellId),
    cast: values => castReaction(f, spellId, paymentOf(payments, values)) };
}

define({
  id: 'counterspell', rule: 'R01', name: 'Counterspell', on: 'casting',
  offer(f, event) {
    const target = byId(event.casterId);
    if (!event.components || !canSeeConditionTarget(f, target) || cannotHarm(f, target)) return null;
    const spell = castable(f, 'counterspell');
    if (!Number.isInteger(spell?.dc)) return null;
    return { ...spell, useful: !allies(f, target), facts: [within(f, target, 60), sees(f, target)], text: `${target.name} rzuca na CON przeciw ST ${spell.dc}. Porażka przerywa czar.` };
  },
  use(f, event, values) {
    const { b, log } = context(), c = castable(f, 'counterspell').cast(values);
    if (!c) return;
    if (!askSave(byId(event.casterId), 'con', c.dc, { title: 'rzut przeciw Counterspell' }).success) event.stopped = true;
    log(b, `Counterspell: ${event.spell.name} — ${event.stopped ? 'czar przerwany' : 'czar trwa'}.`);
  },
});

// The GM announces a spell of a monster, so that others can answer it.
export function handleMonsterCasting({ db, b, body, gm, log }) {
  if (!['monster-cast', 'monster-counterspell-config'].includes(body.kind)) return false;
  const f = b.fighters.find(f => f.id === body.actorId);
  check(gm && f && !f.characterId, 'Tylko MG deklaruje czary potwora.');
  if (body.kind === 'monster-counterspell-config') {
    check(!b.pending && (body.dc === null || Number.isInteger(body.dc) && body.dc >= 1 && body.dc <= 40), 'Podaj ST Counterspell poza rozpoczętym działaniem.');
    f.counterspellDC = body.dc; return true;
  }
  const spell = spellById.get(body.spellId);
  check(spell && spellAction(spell) === body.slot && body.confirmedResources === true, 'MG musi potwierdzić czar, jego czas rzucania i dostępne zasoby potwora.');
  check(!b.pending, 'Najpierw rozstrzygnij rozpoczęte działanie.');
  check(f.hp > 0 && !isIncapacitated(f) && !f[body.slot] && (f.id === b.fighters[b.turn].id || body.slot === 'reaction'), 'Potwór nie może teraz rzucić tego czaru.');
  check(Number.isInteger(body.level) && body.level >= spell.level && body.level <= 9 && (spell.level > 0 || body.level === 0), 'Niepoprawny krąg czaru potwora.');
  check(typeof body.usesSlot === 'boolean' && (!body.usesSlot || spell.level > 0 && !(b.slotCasters ?? []).includes(f.id)), 'Potwierdź, czy potwór wydaje miejsce na czar; obowiązuje jedno miejsce na turę.');
  if (body.usesSlot) b.slotCasters = [...(b.slotCasters ?? []), f.id];
  f[body.slot] = `Czar: ${spell.name}`; endProtectiveSpell(db, f, 'sanctuary');
  if (concentrates(spell)) startConcentration(db, f, spell, b);
  log(b, `${f.name}: MG deklaruje rzucanie ${spell.name} (${body.level}. krąg).`);
  if (!castingGoesOn(f, spell, body.level, body.withoutComponents === true ? '' : spell.components)) {
    refundCasting(f, body.usesSlot ? 'slot' : 'none', body.level, concentrates(spell) ? f.concentrationKey : null);
    return true;
  }
  b.pending = { kind: 'request', actorId: f.id, slot: body.slot, spellId: spell.id, castingLevel: body.level, description: `${spell.name}: ${spell.description ?? ''}\nEfekty oraz zasoby potwora rozlicza MG.` };
  return true;
}
