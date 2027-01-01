import { RuleError } from '../shared/errors.mjs';
// The GM may finish something already waiting for a player who is not there.
// This never starts a new action: the list holds only outstanding resolutions,
// and the handlers still apply every rule to the submitted dice. While the
// player is in the session, the GM has to confirm taking the roll over.
const actor = (b, body) => body.actorId;
const target = (b, body) => body.targetId;
const pendingActor = b => b.pending?.actorId;
const resolutions = {
  concentration: ['koncentracja', actor],
  'relentless-rage': ['Relentless Rage', actor],
  'condition-save': ['powtórny rzut obronny', actor],
  'barb-fear-save': ['powtórny rzut obronny', actor],
  'barb-fanatical': ['Fanatical Focus', actor],
  'spell-save': ['rzut obronny', target],
  'heat-save': ['rzut obronny', target],
  'clairvoyant-save': ['rzut obronny', b => b.pending?.targetId],
  'spell-attack': ['atak czarem', pendingActor],
  'spell-effect': ['skutek czaru', pendingActor],
  damage: ['obrażenia', pendingActor],
  'sanctuary-save': ['rzut przeciw Sanctuary', pendingActor],
  'sanctuary-choice': ['wybór celu po Sanctuary', pendingActor],
  'dispel-check': ['test Dispel Magic', pendingActor],
};

// Optional abilities with limited uses, and choices with a cost, stay with the player.
const playerChoices = ['luckRoll', 'indomitableRoll', 'fanaticalRoll', 'psiRoll', 'giantStrike', 'reckless'];

export const usesPlayerChoice = body => playerChoices.some(key => body?.[key] != null && body[key] !== false);

export function resolveOnBehalf(b, body, gm, inSession) {
  if (!gm) throw new RuleError('Tylko MG może rozstrzygnąć rzut za innego gracza.');
  const resolution = Object.hasOwn(resolutions, body.kind) && resolutions[body.kind];
  if (!resolution) throw new RuleError('MG może za gracza dokończyć tylko oczekujące rozstrzygnięcie.');
  const [label, subjectId] = resolution;
  const id = subjectId(b, body), subject = b.fighters.find(f => f.id === id);
  if (!subject?.characterId) throw new RuleError('Wybierz postać, za którą rozstrzygasz.');
  if (inSession(subject) && body.confirmedTakeover !== true)
    throw new RuleError(`${subject.name}: gracz jest w sesji i może rzucić sam. Potwierdź, że rzucasz za niego.`);
  if (body.kind === 'barb-fanatical' ? body.decline !== true : usesPlayerChoice(body))
    throw new RuleError('O użyciu dodatkowej zdolności decyduje tylko gracz. Rozstrzygnij rzut bez niej.');
  if (body.kind === 'relentless-rage' && body.decline) throw new RuleError('Relentless Rage wymaga rzutu. Zrezygnować może tylko gracz.');
  return { id, note: `MG rozstrzyga za gracza${inSession(subject) ? ' obecnego w sesji' : ''}: ${subject.name} — ${label}.` };
}
