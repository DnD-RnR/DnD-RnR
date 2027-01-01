export type Maneuver = { id: string; name: string; when: string; text: string };
export const maneuvers: Maneuver[];
export const maneuverById: Map<string, Maneuver>;
export function isBattleMaster(character: { class?: string; subclass?: string; level: number }): boolean;
export function maneuverCount(character: { class?: string; subclass?: string; level: number }): number;
