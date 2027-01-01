import { addMark } from './marks.mjs';
import { ask, context } from './flow.mjs';
import { gmDecides, movedAway } from './facts.mjs';

// Changes of place made by reactions. They never use the ordinary movement.
const say = text => { const { b, log } = context(); log(b, text); };

// The one who moves chooses the place and the GM confirms it.
export function teleport(f, feet, name, { into = 'wolne miejsce, które widzi', willing = true } = {}) {
  const { b } = context();
  // The GM, who moves the monsters, has already found a place for them.
  const { yes } = gmDecides(f) ? { yes: true } : ask({ kind: 'facts', about: f.id, title: `${name}: teleportacja`, facts: [`${f.name} teleportuje się do ${feet} stóp na ${into}.`] });
  if (!yes) { say(`${name}: brak miejsca do teleportacji (${f.name}).`); return false; }
  movedAway(b, f, { willing });
  say(`${f.name}: ${name} — teleportacja do ${feet} stóp, bez ruchu i ataków okazyjnych.`);
  return true;
}
// Speed 0 until the end of the present turn.
export function stop(target, name) {
  const { b } = context();
  addMark(b, target, { kind: 'speed-zero', ownerId: b.fighters[b.turn].id, until: 'end', name });
  say(`${target.name}: szybkość 0 do końca tej tury (${name}).`);
}
