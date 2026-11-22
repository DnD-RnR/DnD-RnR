import { randomId } from '../../lib/id';
import { api } from '../../api';
import definitions from '../../../shared/statistics.json' with { type: 'json' };

export type MonsterFeature = {
  name: string;
  label?: string;
  description: string;
  recharge?: string;
  uses_per_day?: { uses: number; uses_lair?: number };
};

export type MonsterStatBlock = {
  source: 'SRD 5.2.1'; rulesVersion: '2024/2025';
  size: string; type: string; tags: string[]; alignment: string; swarm?: string;
  challengeRating: string; xp: number; xpInLair: number | null;
  hpDice: string; initiativeModifier: number; initiativeScore: number; profBonus: number;
  movement: Partial<Record<'walk' | 'climb' | 'fly' | 'swim' | 'burrow', number>> & { hover?: boolean };
  movementNote?: string;
  abilities: Record<string, number>; skills: Record<string, number>; gear?: string;
  senses: Record<string, number>; sensesNote?: string; passivePerception: number; languages: string[];
  damageVulnerabilities: string[]; damageResistances: string[]; damageImmunities: string[]; conditionImmunities: string[];
  traits: MonsterFeature[]; actions: MonsterFeature[]; bonusActions: MonsterFeature[]; reactions: MonsterFeature[];
  legendaryActions: { description: string; actions: MonsterFeature[] }; lairActions: MonsterFeature[];
};

export type SrdMonster = MonsterStatBlock & { id: string; name: string; hp: number; ac: number; savingThrows: Record<string, number> };
export type BestiaryEntry = Pick<SrdMonster, 'id' | 'name' | 'size' | 'type' | 'challengeRating'>;
export type Enemy = { id: string; name: string; hp: number; ac: number; speed: number; notes: string; saves: Record<string, number>; statBlock?: MonsterStatBlock };
export const monsterLibraryKey = (userId: number, gameId: number) => `dnd-enemies:${userId}:${gameId}`;
export const blankEnemy = (): Enemy => ({ id: randomId(), name: '', hp: 1, ac: 10, speed: 30, notes: '', saves: Object.fromEntries(definitions.abilities.map(a => [a.id, 0])) });
const pending = new Map<string, Promise<Enemy[]>>();
export function readMonsters(userId: number, gameId: number): Promise<Enemy[]> {
  const key = monsterLibraryKey(userId, gameId);
  const existing = pending.get(key);
  if (existing) return existing;
  const request = (async () => {
    let result = await api<{ monsters: Enemy[] }>(`/games/${gameId}/monsters`);
    // Retain the local backup; mark migration only after every server write succeeds.
    const marker = key + ':firebase-imported';
    let local: unknown = null;
    try { if (localStorage.getItem(marker) !== '1') local = JSON.parse(localStorage.getItem(key) || 'null'); }
    catch { throw new Error('Nie udało się odczytać lokalnej kopii potworów do importu.'); }
    if (Array.isArray(local)) {
      for (const monster of local) result = await api<{ monsters: Enemy[] }>(`/games/${gameId}/monsters/import`, { monster });
      try { localStorage.setItem(marker, '1'); } catch { /* A retry remains idempotent. */ }
    }
    return result.monsters;
  })();
  pending.set(key, request);
  void request.finally(() => pending.delete(key)).catch(() => {});
  return request;
}
export async function saveMonster(gameId: number, action: 'create' | 'update' | 'delete', monster: Enemy): Promise<Enemy[]> {
  const { statBlock: _statBlock, ...entry } = monster;
  const result = await api<{ monsters: Enemy[] }>(`/games/${gameId}/monsters/${action}`, action === 'delete' ? { id: entry.id } : { monster: entry });
  return result.monsters;
}

export async function copyMonster(gameId: number, id: string): Promise<Enemy[]> {
  return (await api<{ monsters: Enemy[] }>(`/games/${gameId}/monsters/copy`, { id })).monsters;
}
