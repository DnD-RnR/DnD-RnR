export const navigation = [
  { id: 'games', label: 'Gry', symbol: '⚄' },
  { id: 'characters', label: 'Postacie', symbol: '♙' },
] as const;

export const gmNavigation = [
  { id: 'private-monsters', label: 'Prywatne potwory', symbol: '♜' },
  { id: 'bestiary', label: 'Bestiariusz SRD', symbol: '▤' },
  { id: 'items', label: 'Przedmioty', symbol: '▣' },
] as const;

export type PageId = (typeof navigation)[number]['id'] | (typeof gmNavigation)[number]['id'] | 'admin' | 'account' | 'create-character' | 'game';
