import { primalSkills } from '../shared/barbarian.mjs';
import { check } from '../shared/errors.mjs';
import { isHiding } from '../shared/conditions.mjs';
import { sameSide } from '../shared/sides.mjs';
import { persistConditionState } from './conditions.mjs';
import { askCheck } from './reactions/d20.mjs';
import { confirmed, other } from './reactions/facts.mjs';
import { agree, context } from './reactions/flow.mjs';
import { endSpeciesHide } from './species.mjs';

// The Hide and Search actions, for every creature. A successful Hide gives the
// Invisible condition, and its total is what an enemy has to beat to find the
// creature. The condition ends on an attack roll, a spell with a Verbal component,
// when somebody finds the creature and when the GM or the player says so.
export const searchSkills = ['perception', 'insight', 'medicine', 'survival'];
const primal = (actor, body, skill) => body.primal === true && actor.rage && actor.rageProfile?.primalKnowledge && primalSkills.includes(skill) ? { primal: true } : {};

// Cunning Action of a Rogue takes a Bonus Action instead of an action.
export const actionSlot = (actor, body) => body.slot === 'bonus' && actor.cunningAction ? 'bonus' : 'action';
function spend(actor, body, label) {
  const slot = actionSlot(actor, body);
  check(!actor[slot], 'Działanie zostało już wykorzystane.');
  check(context(), 'To działanie wymaga włączonych reakcji.');
  actor[slot] = label;
}

// Whether there is a place to hide only the GM knows, so the GM is asked, whatever
// the request of the player says. A refusal costs nothing.
const hidingPlace = f => other(`${f.name}: miejsce jest mocno przesłonięte albo osłania co najmniej w trzech czwartych${f.species === 'Niziołek (Halfling)' && !f.form ? ' (Naturally Stealthy: wystarczy zasłaniająca istota większa co najmniej o jeden rozmiar)' : ''}, a żaden wróg nie widzi tej postaci.`);
export function hide({ db, body, actor, log, b }) {
  spend(actor, body, 'Ukrycie');
  agree(confirmed(actor, [hidingPlace(actor)], 'Ukrycie się (Hide)'), 'MG: w tym miejscu nie można się teraz ukryć.');
  const { success, total } = askCheck(actor, 'stealth', 15, { title: 'Ukrycie się (Hide)', test: primal(actor, body, 'stealth'), then: { kind: 'hide' } });
  endSpeciesHide(db, actor);
  if (success) becomeHidden(db, actor, total);
  log(b, `${actor.name}: ${success ? 'jest w ukryciu (Invisible)' : 'nie udaje się ukryć'}.`);
}
function becomeHidden(db, f, total) {
  f.hideDC = total;
  f.conditionSources = [...(f.conditionSources ?? []), { id: `species-hide:${f.characterId ?? f.id}`, kind: 'invisible', sourceId: f.id, ...(f.characterId && { sourceCharacterId: f.characterId }), sourceName: 'Hide', speciesHide: true, dc: total }];
  persistConditionState(db, f);
}

export function search({ db, body, actor, log, b }) {
  check(searchSkills.includes(body.skill), 'Wybierz umiejętność: Perception, Insight, Medicine albo Survival.');
  const target = body.skill === 'perception' && body.targetId ? b.fighters.find(f => f.id === body.targetId) : null;
  check(!body.targetId || body.skill !== 'perception' || target && !sameSide(target, actor), 'Wybierz ukrytego przeciwnika.');
  spend(actor, body, 'Szukanie');
  // Somebody invisible for another reason cannot be found this way; the GM reads the total.
  const sought = target && isHiding(target) ? target : null;
  const { success } = askCheck(actor, body.skill, sought ? sought.hideDC : null, { title: `Szukanie (Search)${target ? `: ${target.name}` : ''}`, openDc: false, dcFrom: sought?.id, test: primal(actor, body, body.skill), then: sought && { kind: 'find', targetId: sought.id } });
  if (sought && success) found({ db, b, log }, actor, sought);
}
function found({ db, b, log }, f, target) {
  endSpeciesHide(db, target);
  log(b, `${f.name} znajduje: ${target.name}. Koniec ukrycia.`);
}

// What was decided by a check that succeeded only afterwards, thanks to Tactical Mind.
export function settleCheck({ db, b, log }, f, { then, total }) {
  if (then?.kind === 'hide') { becomeHidden(db, f, total); log(b, `${f.name}: jest w ukryciu (Invisible).`); }
  const target = then?.kind === 'find' && b.fighters.find(other => other.id === then.targetId);
  if (target && isHiding(target)) found({ db, b, log }, f, target);
}

export function endHide({ db, b, body, gm, canControl, log }) {
  const f = b.fighters.find(other => other.id === body.actorId);
  check(f && (gm || canControl(f)) && isHiding(f), 'Ta istota nie jest w ukryciu.');
  endSpeciesHide(db, f);
  log(b, `${f.name}: koniec ukrycia.`);
}
