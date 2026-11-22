export const MAX_ITEM_QUANTITY: number;
export const MAX_EQUIPMENT_GRANTS: number;
export const RATION_UNITS_PER_RATION: number;
export function formatRationUnits(units: number): string;
export function formatItemQuantity(item: { quantity: number; quantityUnit?: string }): string;
export function splitGold(gold: number, recipientCount: number): number[];
