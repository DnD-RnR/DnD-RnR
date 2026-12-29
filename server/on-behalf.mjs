// The GM may finish something already waiting for a player who is not there.
// This never starts a new action: the list holds only outstanding resolutions,
// and the handlers still apply every rule to the submitted dice.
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
  'counterspell-save': ['rzut obronny', pendingActor],
};

export function resolveOnBehalf(b, body, gm) {
  if (!gm) throw new Error('Tylko MG może rozstrzygnąć rzut za innego gracza.');
  const resolution = Object.hasOwn(resolutions, body.kind) && resolutions[body.kind];
  if (!resolution) throw new Error('MG może za gracza dokończyć tylko oczekujące rozstrzygnięcie.');
  const [label, subjectId] = resolution;
  const id = subjectId(b, body), subject = b.fighters.find(f => f.id === id);
  if (!subject?.characterId) throw new Error('Wybierz postać, za którą rozstrzygasz.');
  return { id, note: `MG rozstrzyga za gracza: ${subject.name} — ${label}.` };
}
