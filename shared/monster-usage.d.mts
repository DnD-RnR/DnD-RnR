type Feature = { name: string; description: string; recharge?: string; uses_per_day?: { uses: number; uses_lair?: number } };
type Block = { actions?: Feature[]; bonusActions?: Feature[]; reactions?: Feature[]; traits?: Feature[]; legendaryActions?: { description: string; actions: Feature[] } };
export type MonsterUse = Feature & { slot: 'action' | 'bonus' | 'reaction' | 'legendary' | 'trait'; id: string };
export const draconicOriginDamageTypes: readonly string[];
export function hasDraconicOrigin(block: { damageResistances?: string[] } | null | undefined): boolean;
export function monsterFeatures(block: Block): MonsterUse[];
export function legendaryMaximum(block: Block, inLair?: boolean): number;
export function monsterFeatureRemaining(feature: MonsterUse, actor: { monsterFeatureUses?: Record<string, number>; monsterLegendarySpent?: number; monsterInLair?: boolean }, block: Block): { remaining: number | null; legendary: number | null; needsRecharge: boolean };
