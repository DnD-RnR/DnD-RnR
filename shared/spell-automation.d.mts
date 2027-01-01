export type SpellAutomation = 'auto' | 'partial' | 'described';
export function spellAutomation(id: string): SpellAutomation;
export const automationLabels: Record<SpellAutomation, string>;
export const automationHelp: Record<SpellAutomation, string>;
export function automationLabel(id: string): string;
