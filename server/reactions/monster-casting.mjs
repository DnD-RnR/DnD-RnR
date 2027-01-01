import { check } from '../../shared/errors.mjs';
import { isIncapacitated } from '../../shared/conditions.mjs';
import { spellById } from '../../shared/spellcasting.mjs';
import { spellAction } from '../../shared/combat-spells.mjs';
import { startConcentration } from '../concentration.mjs';
import { endProtectiveSpell } from '../protective-spells.mjs';
import { castingGoesOn, concentrates, refundCasting } from './casting.mjs';
import { spellReaches } from './reach.mjs';
import { byId } from './world.mjs';

export function spellTargets(b, ids) {
  const targets = Array.isArray(ids) ? ids.map(id => b.fighters.find(f => f.id === id)) : [null];
  check(targets.every(t => t && !(t.deathFailures >= 3)) && new Set(targets).size === targets.length, 'Wybierz cele czaru.');
  return targets;
}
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
  const reached = spellTargets(b, body.targetIds ?? []);
  if (body.usesSlot) b.slotCasters = [...(b.slotCasters ?? []), f.id];
  f[body.slot] = `Czar: ${spell.name}`; endProtectiveSpell(db, f, 'sanctuary');
  if (concentrates(spell)) startConcentration(db, f, spell, b);
  log(b, `${f.name}: MG deklaruje rzucanie ${spell.name} (${body.level}. krąg).`);
  if (!castingGoesOn(f, spell, body.level, body.withoutComponents === true ? '' : spell.components)) {
    refundCasting(f, body.usesSlot ? 'slot' : 'none', body.level, concentrates(spell) ? f.concentrationKey : null);
    return true;
  }
  const kept = [...spellReaches(f, spell, body.level, reached)].map(id => byId(id)?.name);
  const request = { kind: 'request', actorId: f.id, slot: body.slot, spellId: spell.id, castingLevel: body.level, description: `${spell.name}: ${spell.description ?? ''}\n${kept.length ? `Czar nie działa na: ${kept.join(', ')}.\n` : ''}Efekty oraz zasoby potwora rozlicza MG.` };
  // A readied spell released at the beginning of this one is settled before it.
  if (b.postponed?.some(next => next.type === 'settle')) b.postponed.push({ type: 'settle', pending: request, casting: true });
  else b.pending = request;
  return true;
}
