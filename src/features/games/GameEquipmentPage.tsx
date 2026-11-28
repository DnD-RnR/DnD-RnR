import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { api, ApiError, type CatalogItem, type Weapon } from '../../api';
import { Card } from '../../components/ui/Card';
import { formatDice } from '../../lib/dice';
import { watchLive } from '../../lib/live-sync';
import { formatRationUnits, MAX_EQUIPMENT_GRANTS, MAX_ITEM_QUANTITY, splitGold } from '../../../shared/equipment.mjs';

type Member = { characterId: number; name: string; playerName: string; participating: number };
type EquipmentData = {
  game: { name: string };
  members: Member[];
  items: CatalogItem[];
  weapons: Weapon[];
  armors: { id: string; name: string; armorClass: string }[];
};
type CatalogOption = {
  key: string;
  name: string;
  reference: { itemId: number } | { weaponId: string } | { armorId: string };
  details: string;
  description?: string;
  contents?: CatalogItem['contents'];
  quantityUnit?: string;
};
type LootItem = CatalogOption & { quantity: string };
const maxCatalogResults = 40;

function catalogOptions(data: EquipmentData) {
  const fromItem = (item: CatalogItem): CatalogOption => ({
    key: `item:${item.id}`, name: item.name, reference: { itemId: item.id }, description: item.description,
    contents: item.contents, quantityUnit: item.quantityUnit,
    details: [item.quantityUnit === 'kg' ? '1 kg' : item.weight == null ? '' : `${item.weight} lb`, item.cost,
      item.rationUnits > 0 ? `${formatRationUnits(item.rationUnits)} racji/${item.quantityUnit ?? 'szt.'}` : ''].filter(Boolean).join(' · '),
  });
  const items = data.items.filter(item => !item.armorId);
  return [
    { label: 'Przedmioty', options: items.filter(item => !item.weaponId).map(fromItem) },
    { label: 'Broń', options: [
      ...data.weapons.map(weapon => ({
        key: `weapon:${weapon.id}`, name: weapon.name, reference: { weaponId: weapon.id },
        details: `${formatDice(weapon.damage)} · Obrażenia ${weapon.damageType} · Broń ${weapon.type}`,
      })),
      ...items.filter(item => item.weaponId).map(fromItem),
    ] },
    { label: 'Pancerze i tarcze', options: data.armors.map(armor => ({
      key: `armor:${armor.id}`, name: armor.name, reference: { armorId: armor.id }, details: `KP ${armor.armorClass}`,
    })) },
  ];
}

function searchText(value: string) {
  return value.toLocaleLowerCase('pl').normalize('NFD').replace(/\p{M}/gu, '').replaceAll('ł', 'l');
}

function CatalogSearch({ data, loot, onAdd }: { data: EquipmentData; loot: LootItem[]; onAdd: (option: CatalogOption) => void }) {
  const id = useId();
  const listId = `${id}-results`;
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [highlighted, setHighlighted] = useState(-1);
  const catalog = useMemo(() => catalogOptions(data).flatMap(group => group.options.map(option => ({
    option, category: group.label, searchName: searchText(option.name),
  }))).sort((a, b) => a.option.name.localeCompare(b.option.name, 'pl')), [data]);
  const search = searchText(query.trim());
  const terms = search.split(/\s+/);
  const added = new Set(loot.map(item => item.key));
  const matches = search ? catalog.filter(item => !added.has(item.option.key) && terms.every(term => item.searchName.includes(term))) : [];
  const options = matches.slice(0, maxCatalogResults);
  const activeIndex = Math.min(highlighted, options.length - 1);
  const visible = open && options.length > 0;

  function choose(option: CatalogOption) {
    input.current?.focus();
    onAdd(option);
    setQuery('');
    setHighlighted(-1);
    setOpen(false);
  }

  function handleKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      const choice = visible && (options[activeIndex] ?? (options.length === 1 ? options[0] : undefined));
      if (choice) choose(choice.option);
    } else if (event.key === 'Escape' && open) {
      event.preventDefault();
      setOpen(false);
      setHighlighted(-1);
    } else if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && search) {
      event.preventDefault();
      setOpen(true);
      if (!options.length) return;
      const next = event.key === 'ArrowDown' ? Math.min(activeIndex + 1, options.length - 1) : activeIndex < 0 ? options.length - 1 : Math.max(activeIndex - 1, 0);
      setHighlighted(next);
      document.getElementById(`${listId}-${next}`)?.scrollIntoView({ block: 'nearest' });
    }
  }

  return <div className="equipment-catalog-search" onBlur={event => {
    if (event.currentTarget.contains(event.relatedTarget)) return;
    setOpen(false);
    setHighlighted(-1);
  }}>
    <label htmlFor={id}>Szukaj w katalogu</label>
    <input id={id} ref={input} type="search" role="combobox" autoComplete="off" aria-autocomplete="list" aria-expanded={visible}
      aria-controls={visible ? listId : undefined} aria-activedescendant={visible && activeIndex >= 0 ? `${listId}-${activeIndex}` : undefined}
      value={query} placeholder="Wpisz fragment nazwy, np. miecz"
      onChange={event => { setQuery(event.target.value); setHighlighted(-1); setOpen(true); }}
      onFocus={() => setOpen(true)} onKeyDown={handleKey} />
    {open && search && <div className="equipment-catalog-results">
      {visible ? <div id={listId} role="listbox" aria-label="Pasujące pozycje katalogu">
        {options.map(({ option, category }, index) => <button type="button" role="option" aria-selected={index === activeIndex}
          id={`${listId}-${index}`} key={option.key} tabIndex={-1} onMouseDown={event => event.preventDefault()} onClick={() => choose(option)}>
          <strong>{option.name}</strong><small>{category}{option.details && ` · ${option.details}`}</small>
        </button>)}
      </div> : <p role="status">Brak pasujących pozycji.</p>}
      {matches.length > maxCatalogResults && <p role="status">{matches.length} wyników. Dopisz fragment nazwy, aby zawęzić listę.</p>}
    </div>}
  </div>;
}

export function GameEquipmentPage({ gameId, characterId }: { gameId: number; characterId: number | null }) {
  const [data, setData] = useState<EquipmentData | null>(null);
  const [loadError, setLoadError] = useState('');
  const [selection, setSelection] = useState<number[]>(characterId === null ? [] : [characterId]);
  const [loot, setLoot] = useState<LootItem[]>([]);
  const [goldInput, setGoldInput] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    let active = true;
    const stop = watchLive(async () => {
      try {
        const next = await api<EquipmentData>(`/games/${gameId}/equipment`);
        if (active) { setData(next); setLoadError(''); }
      } catch (e) {
        if (!active) return;
        if (e instanceof ApiError && e.status === 404) setData(null);
        setLoadError(e instanceof Error ? e.message : 'Błąd połączenia.');
      }
    });
    return () => { active = false; stop(); };
  }, [gameId]);

  useEffect(() => {
    const previousTitle = document.title;
    document.title = data ? `Przydziel ekwipunek · ${data.game.name} | DnD RnR` : 'Przydziel ekwipunek | DnD RnR';
    return () => { document.title = previousTitle; };
  }, [data?.game.name]);

  const members = data?.members ?? [];
  const recipients = members.filter(member => selection.includes(member.characterId));
  const participants = members.filter(member => member.participating);
  const allSelected = recipients.length === members.length;
  const maxGold = MAX_ITEM_QUANTITY * recipients.length;
  const gold = Number(goldInput);
  const goldValid = Number.isSafeInteger(gold) && gold >= 0 && gold <= maxGold;
  const shares = goldValid && gold > 0 ? splitGold(gold, recipients.length) : [];
  const goldRecipients = shares.filter(Boolean).length;
  const lootValid = loot.every(item => {
    const quantity = Number(item.quantity);
    return Number.isInteger(quantity) && quantity >= 1 && quantity <= MAX_ITEM_QUANTITY;
  });
  const positionsPerRecipient = lootValid ? loot.reduce((total, item) => {
    if (!item.contents) return total + 1;
    const quantity = Number(item.quantity);
    return item.contents.reduce((count, component) => count + Math.ceil(component.quantity * quantity / MAX_ITEM_QUANTITY), total);
  }, 0) : 0;
  const grantCount = positionsPerRecipient * recipients.length + goldRecipients;
  const canAward = !pending && grantCount > 0 && grantCount <= MAX_EQUIPMENT_GRANTS && goldValid && lootValid;

  async function award(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canAward) return;
    setPending(true);
    setError('');
    setMessage('');
    try {
      await api(`/games/${gameId}/equipment/batch`, {
        characterIds: recipients.map(member => member.characterId),
        items: loot.map(item => ({ ...item.reference, quantity: Number(item.quantity) })),
        gold,
      });
      const recipientCount = loot.length ? recipients.length : goldRecipients;
      setMessage(`Dodano łup do plecaków (${recipientCount} postaci).`);
      setLoot([]);
      setGoldInput('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Błąd połączenia.');
    } finally {
      setPending(false);
    }
  }

  return <div className="game-equipment-page">
    <header className="page-heading">
      <a className="text-button" href={`?gmGame=${gameId}`}>← Wróć do gry</a>
      {data && <p className="eyebrow">{data.game.name}</p>}
      <h1>Przydziel ekwipunek</h1>
    </header>
    {loadError && <p role="alert" className="form-error">{loadError}</p>}
    {!data && !loadError && <p role="status">Wczytywanie drużyny i katalogu…</p>}
    {data && !members.length && <Card title="Brak odbiorców"><p>Przydział ekwipunku jest dostępny, gdy przynajmniej jedna postać zaakceptuje zaproszenie do gry.</p></Card>}
    {data && members.length > 0 && <form className="stack-form game-equipment-form" onSubmit={award}>
      <Card title="Odbiorcy">
        <fieldset disabled={pending} aria-label="Odbiorcy łupu">
          <div className="equipment-recipient-actions">
            <span>Wybrano {recipients.length} z {members.length}</span>
            <button type="button" className="text-button" onClick={() => setSelection(allSelected ? [] : members.map(member => member.characterId))}>
              {allSelected ? 'Wyczyść wybór' : 'Zaznacz wszystkich'}
            </button>
            {participants.length > 0 && participants.length < members.length && <button type="button" className="text-button"
              onClick={() => setSelection(participants.map(member => member.characterId))}>Zaznacz uczestników sesji</button>}
          </div>
          <div className="equipment-recipient-list">
            {members.map(member => <label key={member.characterId}>
              <input type="checkbox" checked={selection.includes(member.characterId)} onChange={event => {
                const checked = event.target.checked;
                setSelection(ids => checked ? [...ids, member.characterId] : ids.filter(id => id !== member.characterId));
              }} />
              <span><strong>{member.name}</strong><small>{member.playerName}{Boolean(member.participating) && ' · W sesji'}</small></span>
            </label>)}
          </div>
        </fieldset>
      </Card>
      <div className="equipment-award">
        <Card title="Przedmioty i broń">
          <fieldset disabled={pending} aria-label="Przedmioty do rozdania">
            <CatalogSearch data={data} loot={loot} onAdd={option => setLoot(items => [...items, { ...option, quantity: '1' }])} />
            {!!loot.length && <ul className="equipment-loot-list">
              {loot.map(item => {
                const label = item.quantityUnit ? `Ilość na postać (${item.quantityUnit})` : item.contents ? 'Zestawów na postać' : 'Sztuk na postać';
                return <li key={item.key}>
                  <div className="equipment-loot-name">
                    <strong>{item.name}</strong>
                    {item.details && <small>{item.details}</small>}
                    {item.description && <details><summary>Opis</summary><p className="item-description">{formatDice(item.description)}</p></details>}
                  </div>
                  <label>{label}
                    <input type="number" min={1} max={MAX_ITEM_QUANTITY} step={1} required value={item.quantity}
                      aria-label={`${label}: ${item.name}`} onChange={event => setLoot(loot.map(entry => entry.key === item.key ? { ...entry, quantity: event.target.value } : entry))} />
                  </label>
                  <button type="button" className="text-button danger-button" aria-label={`Usuń z przydziału: ${item.name}`} onClick={() => setLoot(loot.filter(entry => entry.key !== item.key))}>Usuń</button>
                </li>;
              })}
            </ul>}
          </fieldset>
        </Card>
        <Card title="Podział złota">
          <fieldset disabled={pending} aria-label="Złoto do rozdania">
            <label>Pula złota (GP)
              <input className="equipment-gold-input" type="number" min={0} max={maxGold} step={1} value={goldInput} placeholder="0" onChange={event => setGoldInput(event.target.value)} />
            </label>
            {!!shares.length && <ul className="equipment-gold-shares" aria-label="Podział złota między postacie">
              {recipients.map((member, index) => <li key={member.characterId}><span>{member.name}</span><strong>{shares[index]} GP</strong></li>)}
            </ul>}
          </fieldset>
        </Card>
        <div className="equipment-award-actions">
          {error && <p role="alert" className="form-error">{error}</p>}
          {message && <p role="status" className="equipment-award-success">{message}</p>}
          {grantCount > MAX_EQUIPMENT_GRANTS && <p className="form-error">W jednym przydziale możesz dodać do {MAX_EQUIPMENT_GRANTS} pozycji we wszystkich plecakach łącznie.</p>}
          {gold > maxGold && recipients.length > 0 && <p className="form-error">Dla wybranych postaci pula może wynosić do {maxGold} GP.</p>}
          <button className="primary-button" disabled={!canAward}>
            {pending ? 'Przydzielanie…' : 'Przydziel łup'}
          </button>
        </div>
      </div>
    </form>}
  </div>;
}
