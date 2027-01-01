export type GeneralFeat = import('./origin-feats.mjs').OriginFeat & { abilityIncrease: number; abilities: string[] };
export const generalFeats: GeneralFeat[];
export function generalFeatForName(name?: string): GeneralFeat | undefined;
export function eligibleGeneralFeats(character: { class?: string; subclass?: string; level: number }, statistics: { values?: Record<string, number | null> }): GeneralFeat[];
