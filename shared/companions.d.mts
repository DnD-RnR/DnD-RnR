export type CompanionForm = { id: string; name: string; monster?: string; card?: boolean };
export type CompanionSource = { kind: 'familiar' | 'homunculus' | 'construct'; label: string; spell?: string; action?: boolean };
export const familiarForms: CompanionForm[];
export const chainForms: CompanionForm[];
export const constructForms: CompanionForm[];
export const spiritTypes: [string, string][];
export const companionSources: Record<string, CompanionSource>;
export function companionForms(via: string, invocations?: string[]): CompanionForm[];
export function touchReach(kind?: string): number;
