import { check as requireValue } from '../../shared/errors.mjs';
import { strongestEffects } from '../../shared/timed-effects.mjs';
import { dueStartZoneEvents, zoneMovementDue } from '../spell-zones.mjs';

// Everything in a battle that can wait for a roll, a decision or a position. The
// data stays where each rule keeps it; this table says when something waits, what
// to do about it, and which actions stay possible in the meantime. An entry
// without "allows" does not stop other actions by itself. To add one, put it here
// and into the lists below that it should hold up.

// Records facts or finishes a spell that is being settled already.
const settling = ['condition', 'condition-source', 'condition-sight', 'exhaustion', 'flight-state', 'base-size', 'concentration', 'end-concentration', 'relentless-rage',
  'spell-save', 'spell-defense', 'spell-effect', 'zone-place', 'zone-end', 'resolve'];
const current = b => b.fighters[b.turn];
const repeatSaves = 'Powtórz rzuty obronne na koniec tury.';

export const waiting = {
  // Before the first turn: nothing but these and the end of the battle, see initiative.mjs.
  initiativeSwap: { ask: 'Najpierw zdecydujcie o zamianie inicjatywy z atutu Alert.', open: b => b.initiativeSwaps?.length, allows: ['initiative-swap'] },
  initiative: { ask: 'Najpierw ustalcie kolejność przy remisie inicjatywy.', open: b => b.initiativeTies?.length, allows: ['initiative-order'] },
  legendary: { ask: 'Najpierw rozstrzygnij akcje legendarne.', open: b => b.legendaryWindow,
    allows: ['monster-feature', 'resolve', 'concentration', 'relentless-rage', 'condition', 'condition-source'] },
  casting: { ask: 'Najpierw rozstrzygnij rzucany czar.', open: b => b.pending?.kind === 'casting',
    allows: ['casting-pass', 'casting-continue', 'counterspell-save'], allowsAlso: body => ['cast', 'monster-cast'].includes(body.kind) && body.spellId === 'counterspell' },
  zoneStart: { ask: 'Najpierw rozlicz wyzwalacze początku tury w Web.', open: b => dueStartZoneEvents(b, current(b)).length,
    allows: [...settling, 'zone-start', 'zone-leave', 'zone-free', 'zone-fire-members', 'death'] },
  zonePosition: { ask: 'MG musi odtworzyć położenie stref lub potwierdzić przesunięcie chmury na początku tury.', open: zoneMovementDue, allows: [...settling, 'zone-move'] },
  zoneEffect: { ask: 'Najpierw rozlicz działanie strefy.', open: b => b.pending?.zoneId },
  webFire: { ask: 'Rozlicz wypalanie płonących fragmentów Web albo koniec czaru przed zakończeniem walki.', open: b => b.spellZones?.some(zone => zone.fires?.some(fire => !fire.expired)) },
  concentration: { ask: 'Najpierw rozstrzygnij rzuty koncentracji.', open: b => b.fighters.some(f => f.concentrationDC) },
  retaliation: { ask: 'Najpierw rozlicz automatyczne obrażenia osłon.', open: b => b.pending?.reactive || b.retaliations?.length || b.retaliationSuspended },
  delayedRoll: { ask: 'Najpierw rozlicz obrażenia opóźnione.', open: b => b.pending?.delayedDamageId },
  delayedDamage: { ask: 'Dokończ tury celów i rozlicz obrażenia opóźnione przed zakończeniem walki.', open: b => b.delayedSpellDamage?.length },
  heatSave: { ask: 'Najpierw rozlicz CON po Heat Metal.', open: b => b.pending?.stage === 'heat-save' },
  heatedMetal: { ask: 'Dokończ krótki skutek Heat Metal do początku następnej tury rzucającego.', open: b => b.fighters.some(f => f.spellConditions?.some(e => e.kind === 'heated-metal')) },
  falling: { ask: 'Rozlicz lądowanie lub zatrzymaj spadanie przed zakończeniem walki.', open: b => b.fighters.some(f => f.falling) },
  fearSave: { ask: 'Powtórz rzuty przeciw Intimidating Presence przed końcem tury.', open: b => current(b).barbarianFears?.some(e => e.lastSave !== `${b.round}:${b.turn}`) },
  conditionSave: { ask: repeatSaves, open: b => current(b).spellConditions?.some(e => e.concentrationKey && e.lastSaveRound !== b.round) },
  effectSave: { ask: repeatSaves, open: b => strongestEffects(current(b).timedEffects).some(e => e.modifiers.repeatSave && e.lastSaveRound !== b.round) },
};

// What holds up the next turn and the end of the battle, once it is known who asks.
// The first one that is open is reported.
export const beforeNextTurn = ['delayedRoll', 'heatSave', 'retaliation', 'zoneEffect', 'zonePosition', 'fearSave', 'conditionSave', 'effectSave'];
export const beforeEnd = ['heatedMetal', 'heatSave', 'retaliation', 'zoneEffect', 'delayedDamage', 'concentration'];

export const isWaiting = (b, name) => Boolean(waiting[name].open(b));
export function requireSettled(b, names) {
  for (const name of names) requireValue(!isWaiting(b, name), waiting[name].ask);
}
export function requireAllowed(b, names, body) {
  for (const name of names) {
    const { ask, allows, allowsAlso } = waiting[name];
    requireValue(!isWaiting(b, name) || allows.includes(body.kind) || allowsAlso?.(body), ask);
  }
}
