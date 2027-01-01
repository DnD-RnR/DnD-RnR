// The party is the characters with the creatures they have summoned.
export const isParty = f => Boolean(f?.characterId || f?.ownerId);
export const sameSide = (a, b) => isParty(a) === isParty(b);
