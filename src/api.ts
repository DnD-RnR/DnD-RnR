export type User = { id: number; username: string; name: string; role: 'admin' | 'player' | 'gm'; mustChangePassword?: boolean };
import type { ClassEntry } from '../shared/class-levels.mjs';
// "level" is the total; "classes" only for a character with more than one class.
export type Character = { id: number; name: string; class: string; level: number; classes?: ClassEntry[]; species: string; background: string; subclass: string; gameName?: string | null; activeSessionId?: number | null; participating?: number; weaponMastery?: string[]; pendingAdvancement?: number };
export type CharacterSession = { game: { id: number; name: string } | null; activeSession: { id: number; startedAt: number; participating: boolean } | null };
export type InventoryItem = { id: number; name: string; description: string; quantity: number; quantityUnit?: string; slot: string; equipped: number; weight?: number | null; cost?: string; grip: 'one' | 'two' | 'none'; weapon?: Weapon | null; armor?: { id: string; category: 'light' | 'medium' | 'heavy' | 'shield' } | null };
export type CatalogItem = { id: number; name: string; description: string; slot: string; quantityUnit?: string; weight?: number | null; cost?: string; armorId?: string | null; armorCategory?: 'light' | 'medium' | 'heavy' | 'shield' | null; weaponId?: string | null; rationUnits: number; contents?: { sourceId: string; quantity: number }[] };
export type Weapon = {
  id: string; name: string; category: 'simple' | 'martial'; type: 'wręczna' | 'dystansowa';
  damage: string; damageType: string; range: string; weight: number | null; cost: string;
  properties: string[]; mastery: string;
  extraDamage?: { dice: number; sides: number; type: string };
};
export type Armor = {
  id: string; name: string; category: 'light' | 'medium' | 'heavy' | 'shield'; armorClass: string;
  strength: number | null; stealthDisadvantage: boolean; weight: number | null; cost: string; donTime: number; doffTime: number;
};
export type EquipmentCatalog = { items: CatalogItem[]; weapons: Weapon[]; armors: Armor[] };
export type StatisticsSummary = {
  hp: number | null; maxHp: number | null; tempHp: number | null; ac: number | null;
  speed: number | null; proficiency: number; initiative: number | null; passivePerception: number | null;
  stealthDisadvantage?: boolean;
  untrainedArmor?: boolean; untrainedShield?: boolean; d20StrengthDexDisadvantage?: boolean; spellcastingBlocked?: boolean;
  deathSuccesses: number | null; deathFailures: number | null; exhaustion: number | null; inspiration: number | null;
  spellAttack: number | null; spellDc: number | null;
  abilities: Record<string, { score: number | null; modifier: number | null }>;
  savingThrows: Record<string, number | null>; skills: Record<string, number | null>;
};
export type CharacterStatistics = {
  levelFeats?: { name: string; level: number }[];
  armorClassBase?: 'standard' | 'class';
  tempHpSource?: { name: string };
  proficiency: number;
  traits: import('../shared/character-traits.mjs').TraitSelection;
  spells: import('../shared/spellcasting.mjs').SpellSelection;
  values: Record<string, number | null>;
  savingThrows: string[];
  skills: Record<string, number>;
  spellAbility: string;
  stealthDisadvantage?: boolean;
  untrainedArmor?: boolean; untrainedShield?: boolean; d20StrengthDexDisadvantage?: boolean; spellcastingBlocked?: boolean;
  notes: Record<string, string>;
  choices: { weaponMastery: string[]; fightingStyle: string; additionalFightingStyle?: string; arcaneWarrior?: { cantrips: string[]; ability: string }; fastCrafting?: string };
  hasCrafter?: boolean;
};

export class ApiError extends Error {
  constructor(message: string, public readonly status: number, public readonly unresolved = false) { super(message); }
}

const discardQuestion = 'Zakończyć mimo to? Oczekujące rzuty i obrażenia zostaną pominięte. Zapisane już zmiany pozostaną na kartach postaci.';

// Ending a battle is refused while rolls are outstanding. The GM may then
// decide to end it anyway. Returns null when they choose not to.
export async function endWithConfirmation<T>(path: string, body: Record<string, unknown>): Promise<T | null> {
  try { return await api<T>(path, body); }
  catch (e) {
    if (!(e instanceof ApiError) || !e.unresolved) throw e;
    if (!window.confirm(`${e.message}\n\n${discardQuestion}`)) return null;
    return api<T>(path, { ...body, discardUnresolved: true });
  }
}

const readFailed = 'Brak połączenia z serwerem. Spróbuj ponownie za chwilę.';
const writeFailed = 'Brak połączenia z serwerem. Nie wiadomo, czy zmiana została zapisana. Sprawdź to, zanim spróbujesz ponownie.';

// Views refresh themselves, so the server learns how long ago the person last
// used this page. Opening it counts; events made by scripts do not.
let lastUsed = Date.now();
for (const type of ['pointerdown', 'keydown', 'wheel', 'touchmove'])
  window.addEventListener(type, event => { if (event.isTrusted) lastUsed = Date.now(); }, { capture: true, passive: true });
const idleSeconds = () => String(Math.max(0, Math.floor((Date.now() - lastUsed) / 1000)));

export async function api<T>(path: string, body?: unknown): Promise<T> {
  const failed = body === undefined ? readFailed : writeFailed;
  const response = await fetch(`/api${path}`, {
    credentials: 'same-origin',
    // Reading again is safe; a write must not be abandoned halfway.
    ...(body === undefined ? { headers: { 'X-Idle-Seconds': idleSeconds() }, signal: AbortSignal.timeout?.(30000) } : { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Idle-Seconds': idleSeconds() }, body: JSON.stringify(body) }),
  }).catch(() => { throw new ApiError(failed, 0); });
  // The hosting platform answers with a page, not JSON, when the server is down.
  const data = await response.json().catch(() => { throw new ApiError(failed, response.ok ? 0 : response.status); });
  if (!response.ok) {
    if (response.status === 401 && path !== '/login' && path !== '/preview-login' && path !== '/me') window.dispatchEvent(new Event('session-expired'));
    throw new ApiError(data.error || 'Nie udało się wykonać operacji.', response.status, data.unresolved === true);
  }
  return data;
}
