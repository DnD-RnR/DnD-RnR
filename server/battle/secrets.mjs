import { isParty } from '../../shared/sides.mjs';

// Whose DC the players may see. Only one that certainly comes from the party: the
// source has to be known. A source that has left the battle, or was never written
// down, could have been a monster, so its DC stays with the GM.
export const openSource = (b, { sourceId, sourceCharacterId } = {}) => Boolean(sourceCharacterId) || isParty(b.fighters.find(f => f.id === sourceId));
