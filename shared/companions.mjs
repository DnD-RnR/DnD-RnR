// Creatures that a character has called: who they can be and how they fight.
// Their numbers are counted on the server, see server/companions.mjs.
const beast = (id, name) => ({ id, name, monster: `srd521-${id}` });
// Find Familiar: the named animals and other Beasts of Challenge Rating 0.
export const familiarForms = [
  ['bat', 'Bat'], ['cat', 'Cat'], ['frog', 'Frog'], ['hawk', 'Hawk'], ['lizard', 'Lizard'], ['octopus', 'Octopus'], ['owl', 'Owl'], ['rat', 'Rat'], ['raven', 'Raven'],
  ['spider', 'Spider'], ['weasel', 'Weasel'], ['baboon', 'Baboon'], ['badger', 'Badger'], ['crab', 'Crab'], ['deer', 'Deer'], ['eagle', 'Eagle'],
  ['giant-fire-beetle', 'Giant Fire Beetle'], ['goat', 'Goat'], ['hyena', 'Hyena'], ['jackal', 'Jackal'], ['piranha', 'Piranha'], ['scorpion', 'Scorpion'], ['seahorse', 'Seahorse'], ['vulture', 'Vulture'],
].map(([id, name]) => beast(id, name));
// A form without "monster" has no card in SRD 5.2.1. The application does not
// invent its numbers: they come from the bestiary of the GM, found by the name.
export const chainForms = [...[['imp', 'Imp'], ['pseudodragon', 'Pseudodragon'], ['quasit', 'Quasit'], ['skeleton', 'Skeleton'], ['sphinx-of-wonder', 'Sphinx of Wonder'],
  ['sprite', 'Sprite'], ['venomous-snake', 'Venomous Snake']].map(([id, name]) => beast(id, name)), { id: 'slaad-tadpole', name: 'Slaad Tadpole', card: true }];
const felImp = { id: 'fel-imp', name: 'Fel Imp', card: true }, voidwalker = { id: 'voidwalker', name: 'Voidwalker', card: true };
export const spiritTypes = [['Celestial', 'Celestial'], ['Fey', 'Fey'], ['Fiend', 'Fiend']];
export const beastSpirits = [{ id: 'air', name: 'Powietrze (Air)' }, { id: 'land', name: 'Ląd (Land)' }, { id: 'water', name: 'Woda (Water)' }];
export const constructForms = [{ id: 'clay', name: 'Clay' }, { id: 'metal', name: 'Metal' }, { id: 'stone', name: 'Stone' }];

// How a creature can be called, and with what. "action" is a Magic action
// without a slot; the others come from casting the spell itself.
export const companionSources = {
  'find-familiar': { kind: 'familiar', label: 'Find Familiar', spell: 'find-familiar' },
  'wild-companion': { kind: 'familiar', label: 'Wild Companion' },
  'pact-of-the-chain': { kind: 'familiar', label: 'Pact of the Chain', action: true },
  'pact-of-the-legion': { kind: 'familiar', label: 'Pact of the Legion', action: true },
  'homunculus-servant': { kind: 'homunculus', label: 'Homunculus Servant', spell: 'homunculus-servant' },
  'summon-construct': { kind: 'construct', label: 'Summon Construct', spell: 'summon-construct', concentration: true, minLevel: 4 },
  'summon-beast': { kind: 'spirit', label: 'Summon Beast', spell: 'summon-beast', concentration: true, minLevel: 2 },
};
export function companionForms(via, invocations = []) {
  if (via === 'summon-construct') return constructForms;
  if (via === 'summon-beast') return beastSpirits;
  if (via === 'homunculus-servant') return [{ id: 'homunculus', name: 'Homunculus Servant' }];
  if (via === 'pact-of-the-legion') return invocations.includes('call-of-the-void') ? [felImp, voidwalker] : [felImp];
  if (via === 'pact-of-the-chain') return [...chainForms, ...familiarForms];
  return familiarForms;
}
// The distance at which it can deliver a spell with a range of Touch.
export const touchReach = kind => kind === 'familiar' ? 100 : kind === 'homunculus' ? 120 : 0;
