import { isParty } from '../shared/sides.mjs';
import { place } from './reactions/facts.mjs';

// Who stands in an area, as the GM has said. There is no map, so the word of the GM
// describes one moment: it holds for a creature until that creature or the area
// changes its place, in any way. "at" is the place of the area: that of the creature
// it moves with, or its own when it stays where it was made.
const spot = (b, at, f) => `${at}|${place(b, f.id)}`;
export const standing = (b, at, others, insideIds) => Object.fromEntries(others.map(f => [f.id, { at: spot(b, at, f), inside: insideIds.includes(f.id) }]));
// true or false as the GM has said, null when nobody knows now.
export function standsInside(b, at, stands, f) {
  const entry = stands?.[f.id];
  return entry?.at === spot(b, at, f) ? entry.inside : null;
}
// Whom the GM has placed once and who has to be placed again.
export const displaced = (b, at, stands, others) => others.filter(f => stands?.[f.id] && standsInside(b, at, stands, f) === null);

// An area with a list of those inside, which the rules read. Kept next to it: where
// everybody stood then.
export function placeIn(b, holder, list, at, others, insideIds) {
  holder[list] = [...new Set(insideIds)];
  holder.standing = { ...holder.standing, [list]: standing(b, at, others, insideIds) };
}
export const displacedFrom = (b, holder, list, at, others) => displaced(b, at, holder.standing?.[list], others);
// Who has moved is not inside until the GM says so. A list without places comes from
// an earlier version of the application: it counts from now on.
export function keepPlaces(b, holder, list, at) {
  if (!holder?.[list]?.length) return;
  const stands = { ...holder.standing?.[list] }, listed = b.fighters.filter(f => holder[list].includes(f.id));
  for (const f of listed) if (!stands[f.id]?.inside) Object.assign(stands, standing(b, at, [f], [f.id]));
  holder[list] = listed.filter(f => standsInside(b, at, stands, f)).map(f => f.id);
  // Kept with the old place, so the GM is asked again.
  for (const f of listed) if (!holder[list].includes(f.id)) stands[f.id] = { ...stands[f.id], inside: false };
  holder.standing = { ...holder.standing, [list]: stands };
}

// The enemies within 5 feet of a raging Barbarian: the Wolf and the Lion. Both go
// with the Barbarian.
const foesOf = (b, f) => b.fighters.filter(other => isParty(other) !== isParty(f) && other.hp > 0);
export const nameNearRage = (b, f, list, ids) => placeIn(b, f.rage, list, place(b, f.id), foesOf(b, f), ids);
export const keepNearRage = (b, f) => { for (const list of ['wolfTargets', 'lionTargets']) keepPlaces(b, f.rage, list, place(b, f.id)); };
export const rageToConfirm = (b, f, list) => displacedFrom(b, f.rage, list, place(b, f.id), foesOf(b, f));
// Nature's Sanctuary stays where it was made until the Druid moves it.
export const sanctuaryToConfirm = (b, zone) => displacedFrom(b, zone, 'members', zone.place ?? 0, b.fighters.filter(f => isParty(f) && f.deathFailures < 3));
