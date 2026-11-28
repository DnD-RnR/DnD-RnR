type LightWeapon = { id: string; light: boolean };
export function canMakeLightAttack(actor: { lightExtraUsed?: boolean; usedLightWeapons?: string[]; usedWeapons: string[]; attacks: LightWeapon[] }, attack: LightWeapon): boolean;
