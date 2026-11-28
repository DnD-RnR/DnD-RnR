import { useEffect, useMemo, useRef, useState } from 'react';
import { api, type EquipmentCatalog, type Weapon } from '../../api';
import { Card } from '../../components/ui/Card';
import { CatalogBrowser, type CatalogListEntry } from '../../components/ui/CatalogBrowser';
import { formatDice } from '../../lib/dice';
import { formatRationUnits } from '../../../shared/equipment.mjs';
import slots from '../../../shared/equipment-slots.json';

type Fact = [label: string, value: string | undefined];
type Entry = CatalogListEntry & { facts: Fact[]; description?: string };

const catalogCache = new Map<number, { request: Promise<EquipmentCatalog>; expires: number }>();
const armorCategory = { light: 'Pancerz lekki', medium: 'Pancerz średni', heavy: 'Pancerz ciężki', shield: 'Tarcza' };
const slotNames = new Map(slots.map(slot => [slot.id, slot.label]));
const searchText = (value: string) => value.toLocaleLowerCase('pl').normalize('NFD').replace(/\p{M}/gu, '').replaceAll('ł', 'l');
const weight = (value?: number | null) => value == null ? undefined : value + ' lb';

function readCatalog(userId: number) {
  const previous = catalogCache.get(userId);
  if (previous && previous.expires > Date.now()) return previous.request;
  const request = api<EquipmentCatalog>('/equipment-catalog');
  const entry = { request, expires: Infinity };
  catalogCache.set(userId, entry);
  void request.then(() => { entry.expires = Date.now() + 60_000; }, () => { catalogCache.delete(userId); });
  return request;
}

function weaponFacts(weapon: Weapon): Fact[] {
  return [
    ['Kategoria', weapon.category === 'simple' ? 'Broń prosta' : 'Broń wojenna'],
    ['Typ', weapon.type],
    ['Obrażenia', formatDice(weapon.damage) + ' · ' + weapon.damageType],
    ['Zasięg', weapon.range ? weapon.range + ' stóp' : undefined],
    ['Właściwości', formatDice(weapon.properties.join(', '))],
    ['Weapon Mastery', weapon.mastery],
  ];
}

function catalogEntries({ items, weapons, armors }: EquipmentCatalog): Entry[] {
  const weaponsById = new Map(weapons.map(weapon => [weapon.id, weapon]));
  const entries: Entry[] = [
    ...items.filter(item => !item.armorId).map((item): Entry => {
      const weapon = item.weaponId ? weaponsById.get(item.weaponId) : undefined;
      return {
        id: 'item:' + item.id,
        name: item.name,
        category: weapon ? 'Broń' : 'Przedmiot',
        description: formatDice(item.description),
        facts: [
          ['Miejsce noszenia', item.slot === 'backpack' ? 'Plecak' : slotNames.get(item.slot)],
          ['Waga', item.quantityUnit === 'kg' ? '1 kg' : weight(item.weight)],
          ['Koszt', item.cost],
          ['Racje na jednostkę', item.rationUnits > 0 ? formatRationUnits(item.rationUnits) : undefined],
          ...(weapon ? weaponFacts(weapon) : []),
        ],
      };
    }),
    ...weapons.map((weapon): Entry => ({
      id: 'weapon:' + weapon.id, name: weapon.name, category: 'Broń',
      facts: [...weaponFacts(weapon), ['Waga', weight(weapon.weight)], ['Koszt', weapon.cost]],
    })),
    ...armors.map((armor): Entry => ({
      id: 'armor:' + armor.id, name: armor.name, category: armorCategory[armor.category],
      facts: [
        ['Klasa pancerza', armor.armorClass],
        ['Wymagana Siła', armor.strength == null ? undefined : String(armor.strength)],
        ['Skradanie się', armor.stealthDisadvantage ? 'Utrudnienie' : 'Bez utrudnienia'],
        ['Zakładanie', armor.category === 'shield' ? undefined : armor.donTime + ' min'],
        ['Zdejmowanie', armor.category === 'shield' ? undefined : armor.doffTime + ' min'],
        ['Waga', weight(armor.weight)],
        ['Koszt', armor.cost],
      ],
    })),
  ];
  return entries.sort((left, right) => left.name.localeCompare(right.name, 'pl'));
}

export function ItemsCatalogPage({ userId }: { userId: number }) {
  const [catalog, setCatalog] = useState<EquipmentCatalog | null>(null);
  const [error, setError] = useState('');
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const search = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const entries = useMemo(() => catalog ? catalogEntries(catalog) : [], [catalog]);
  const phrase = searchText(query.trim());
  const matches = phrase ? entries.filter(entry => searchText(entry.name).includes(phrase)) : entries;
  const selected = entries.find(entry => entry.id === selectedId);

  useEffect(() => {
    let current = true;
    readCatalog(userId).then(data => { if (current) { setCatalog(data); setError(''); } })
      .catch(() => { if (current) setError('Nie udało się wczytać katalogu przedmiotów.'); });
    return () => { current = false; };
  }, [userId, loadAttempt]);
  useEffect(() => { if (selectedId) panel.current?.focus(); }, [selectedId]);

  return <>
    <header className="page-heading"><h1>Przedmioty</h1></header>
    {error && <><p className="form-error" role="alert">{error}</p>
      <button type="button" className="text-button" onClick={() => { setError(''); setLoadAttempt(previous => previous + 1); }}>Ponów wczytanie</button></>}
    {selected ? <div ref={panel} tabIndex={-1} role="region" aria-label={selected.name} className="item-catalog-detail">
      <button type="button" className="text-button" onClick={() => {
        setSelectedId('');
        requestAnimationFrame(() => search.current?.focus({ preventScroll: true }));
      }}>← Wróć do listy przedmiotów</button>
      <Card title={selected.name} eyebrow={selected.category}>
        {selected.description && <p className="item-description">{selected.description}</p>}
        <dl className="item-catalog-facts">
          {selected.facts.filter(([, value]) => value).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
        </dl>
      </Card>
    </div> : <CatalogBrowser label="Katalog przedmiotów" searchLabel="Wyszukaj przedmiot" searchRef={search}
      query={query} onQuery={setQuery} entries={matches} onOpen={entry => setSelectedId(entry.id)}
      status={error ? undefined : !catalog ? 'Wczytywanie katalogu…' : !matches.length ? 'Brak pasujących przedmiotów.' : undefined} />}
  </>;
}
