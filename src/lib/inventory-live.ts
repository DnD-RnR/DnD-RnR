import { api, type InventoryItem } from '../api';
import { createLiveResource } from './live-sync';

export const liveInventory = createLiveResource((characterId: number) =>
  api<{ items: InventoryItem[]; inCombat?: boolean }>(`/characters/${characterId}/inventory`));
