type Side = { characterId?: number | null; ownerId?: string | number | null };
export function isParty(fighter: Side | null | undefined): boolean;
export function sameSide(a: Side, b: Side): boolean;
