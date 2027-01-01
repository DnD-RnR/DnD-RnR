import { check } from '../shared/errors.mjs';
import { hasTimedModifier } from '../shared/timed-effects.mjs';
import { movedAway } from './reactions/facts.mjs';
import { emit } from './reactions/flow.mjs';
import { noGuard } from './reactions/damage.mjs';
import { resourceState, saveResources } from './spell-resources.mjs';
import { persistConditionState } from './conditions.mjs';

export function handleFalling(context) {
  const { db, b, body, gm, canControl, activeMember, damage, log } = context;
  if (!['fall-start', 'fall-stop', 'fall-land'].includes(body.kind)) return false;
  check(!b.pending && !b.fighters.some(f => f.concentrationDC), 'Najpierw rozstrzygnij działanie i koncentrację.');
  if (body.kind === 'fall-start') {
    check(gm && Array.isArray(body.targetIds) && body.targetIds.length > 0 && body.targetIds.length <= 50 && new Set(body.targetIds).size === body.targetIds.length, 'MG wskazuje spadające stworzenia.');
    const targets = body.targetIds.map(id => b.fighters.find(f => f.id === id));
    check(targets.every(f => f && !f.falling), 'Wybierz istniejące stworzenia, które jeszcze nie spadają.');
    for (const f of targets) {
      f.falling = true; f.fallLiquid = body.liquid === true; f.fallWaterSuccess = false; delete f.slowFall;
      f.aloft = true; f.flightNeedsReview = false;
      movedAway(b, f, { willing: false, reported: true });
      log(b, `${f.name}: MG deklaruje spadanie${f.fallLiquid ? ' w stronę cieczy' : ''}.`);
    }
    emit(b, { type: 'falling', ids: targets.map(f => f.id), liquid: body.liquid === true });
    return true;
  }
  const f = b.fighters.find(f => f.id === body.actorId);
  check(f?.falling, 'To stworzenie nie ma zadeklarowanego spadania.');
  check(gm, 'Zatrzymanie spadania i lądowanie rozstrzyga MG.');
  if (body.kind === 'fall-stop') {
    f.falling = false; f.fallLiquid = false; f.flightNeedsReview = false; delete f.slowFall;
    movedAway(b, f, { willing: false });
    log(b, `${f.name}: MG zatrzymuje spadanie przed lądowaniem. Pozycję i źródło ratunku rozstrzyga MG.`);
    return true;
  }
  check(Number.isInteger(body.feet) && body.feet >= 0 && body.feet <= 1000000, 'Podaj wysokość całego upadku w stopach.');
  const protectedFall = hasTimedModifier(f, 'fallProtection');
  const count = protectedFall ? 0 : Math.min(20, Math.floor(body.feet / 10));
  check(Array.isArray(body.rolls) && body.rolls.length === count && body.rolls.every(n => Number.isInteger(n) && n >= 1 && n <= 6), `Podaj ${count} wyników k6 upadku.`);
  const raw = body.rolls.reduce((sum, n) => sum + n, 0);
  const manual = { obuchowe: { immune: body.immune === true, resistant: body.resistant === true, vulnerable: body.vulnerable === true } };
  // The shared damage event handles reductions, temporary HP, death and concentration.
  damage(db, f, raw, false, 'obuchowe', false, null, { saved: f.fallWaterSuccess === true, half: true, manual, cause: { title: `${f.name}: obrażenia od upadku`, sourceId: null, fall: true },
    ...(f.slowFall && { guard: { ...noGuard(), reduction: f.slowFall } }) });
  if (f.lastDamage.amount > 0 && body.proneImmune !== true) { f.prone = true; persistConditionState(db, f); }
  if (protectedFall) {
    f.timedEffects = (f.timedEffects ?? []).filter(e => e.spellId !== 'feather-fall');
    if (f.characterId) {
      const state = resourceState(db, f.characterId);
      state.activeEffects = (state.activeEffects ?? []).filter(e => e.spellId !== 'feather-fall');
      saveResources(db, f.characterId, state);
    }
  }
  f.falling = false; f.fallLiquid = false; f.aloft = false; f.flightNeedsReview = false; delete f.slowFall;
  movedAway(b, f, { willing: false });
  log(b, `${f.name}: lądowanie po ${body.feet} stopach, ${f.lastDamage.amount} obrażeń obuchowych${protectedFall ? '; Feather Fall kończy się tylko na tym stworzeniu' : ''}.`);
  return true;
}
