import { randomId } from '../../lib/id';
import { api, ApiError } from '../../api';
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
export type Enemy = { id: string; name: string; hp: number; ac: number; speed: number; notes: string; saves: Record<string, number>; statBlock?: MonsterStatBlock };
export const monsterSearchName = (value: string) => value.toLocaleLowerCase('pl').normalize('NFD').replace(/\p{M}/gu, '').replaceAll('ł', 'l');
export const blankEnemy = (): Enemy => ({ id: randomId(), name: '', hp: 1, ac: 10, speed: 30, notes: '', saves: Object.fromEntries(definitions.abilities.map(a => [a.id, 0])) });

export const readBestiary = () => import('../../../shared/monsters_extended_srd521.json').then(({ default: cards }) => cards as unknown as SrdMonster[]);

export function bestiaryEnemy(card: SrdMonster): Enemy {
  const { id, name, hp, ac, savingThrows, ...statBlock } = card;
  return { id, name, hp, ac, speed: statBlock.movement.walk ?? 0, saves: savingThrows, notes: '', statBlock };
}

const catalogPath = '/monsters/private';
const cacheLifetime = 60000;
const cache = new Map<number, { monsters: Enemy[]; until: number }>();
const pending = new Map<number, Promise<Enemy[]>>();
export const monsterCatalogEvent = 'dnd-private-monster-catalog';
export const monsterCatalogKey = (userId: number) => monsterCatalogEvent + ':' + userId;

export function readMonsters(userId: number): Promise<Enemy[]> {
  const cached = cache.get(userId);
  if (cached && cached.until > Date.now()) return Promise.resolve(cached.monsters);
  const existing = pending.get(userId);
  if (existing) return existing;
  const request = (async () => {
    const prefix = 'dnd-enemies:' + userId + ':';
    const keys = Object.keys(localStorage).filter(key => key.startsWith(prefix) && /^[1-9]\d*$/.test(key.slice(prefix.length)));
    for (const key of keys) {
      const marker = key + ':firebase-imported';
      if (localStorage.getItem(marker) === '1') continue;
      const monsters: unknown = JSON.parse(localStorage.getItem(key) || 'null');
      if (!Array.isArray(monsters)) continue;
      const gameId = Number(key.slice(prefix.length));
      for (const monster of monsters) {
        try { await api(catalogPath + '/import', { gameId, monster }); }
        catch (error) {
          if (error instanceof ApiError && error.status === 404) break;
          throw error;
        }
      }
      try { localStorage.setItem(marker, '1'); } catch { /* Imports are idempotent. */ }
    }
    const { monsters } = await api<{ monsters: Enemy[] }>(catalogPath);
    // A mutation that completed during this fetch already supplied newer data.
    const latest = cache.get(userId);
    if (latest && latest !== cached) return latest.monsters;
    cache.set(userId, { monsters, until: Date.now() + cacheLifetime });
    return monsters;
  })();
  pending.set(userId, request);
  void request.finally(() => pending.delete(userId)).catch(() => {});
  return request;
}

export function watchMonsterCatalog(userId: number, load: () => void) {
  const storage = (event: StorageEvent) => {
    if (event.key !== monsterCatalogKey(userId)) return;
    cache.delete(userId);
    if (document.hidden) return;
    // If a fetch started before the write, revalidate after it settles.
    const request = pending.get(userId);
    if (request) void request.finally(() => { cache.delete(userId); load(); }).catch(() => {});
    else load();
  };
  const updated = (event: Event) => { if ((event as CustomEvent<number>).detail === userId) load(); };
  window.addEventListener('focus', load);
  window.addEventListener('storage', storage);
  window.addEventListener(monsterCatalogEvent, updated);
  return () => {
    window.removeEventListener('focus', load);
    window.removeEventListener('storage', storage);
    window.removeEventListener(monsterCatalogEvent, updated);
  };
}

async function changeCatalog(userId: number, action: string, body: unknown) {
  const { monsters } = await api<{ monsters: Enemy[] }>(catalogPath + '/' + action, body);
  cache.set(userId, { monsters, until: Date.now() + cacheLifetime });
  try { localStorage.setItem(monsterCatalogKey(userId), randomId()); } catch { /* The current tab already has the response. */ }
  window.dispatchEvent(new CustomEvent(monsterCatalogEvent, { detail: userId }));
  return monsters;
}

export function saveMonster(userId: number, action: 'create' | 'update' | 'delete', monster: Enemy) {
  const { statBlock: _statBlock, ...entry } = monster;
  return changeCatalog(userId, action, action === 'delete' ? { id: entry.id } : { monster: entry });
}

export function copyMonster(userId: number, id: string) {
  return changeCatalog(userId, 'copy', { id });
}
