// The party is the characters with the creatures they have summoned.
export const isParty = f => Boolean(f?.characterId || f?.ownerId);
