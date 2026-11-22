import { formatDice } from '../../lib/dice';
import { useEffect, useState, type FormEvent } from 'react';
import { api, type CatalogItem } from '../../api';
import slots from '../../../shared/equipment-slots.json';
import { formatRationUnits, MAX_ITEM_QUANTITY, RATION_UNITS_PER_RATION } from '../../../shared/equipment.mjs';
import { Card } from '../../components/ui/Card';

function RationField({ units = 0, quantityUnit }: { units?: number; quantityUnit?: string }) {
  return <label>Racje na {quantityUnit ?? 'sztukę'}<input name="rations" type="number" required min={0} max={MAX_ITEM_QUANTITY}
    step={1 / RATION_UNITS_PER_RATION} defaultValue={units / RATION_UNITS_PER_RATION} /></label>;
}

export function ItemCatalog() {
  const [items, setItems] = useState<CatalogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  async function load() { setItems((await api<{ items: CatalogItem[] }>('/items')).items); }
  useEffect(() => { load().catch(e => setError(e.message)).finally(() => setLoading(false)); }, []);
  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    const { weight, rations, ...fields } = Object.fromEntries(new FormData(form));
    const body = { ...fields, weight: weight ? Number(weight) : null, rationUnits: Math.round(Number(rations) * RATION_UNITS_PER_RATION) };
    setPending(true); setError(''); setMessage('');
    try {
      await api('/items', body); form.reset();
      setMessage('Przedmiot dodany do katalogu. GM może go przydzielać bohaterom.');
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : 'Błąd połączenia.'); }
    finally { setPending(false); }
  }
  async function saveRations(event: FormEvent<HTMLFormElement>, item: CatalogItem) {
    event.preventDefault();
    if (pending) return;
    const rations = new FormData(event.currentTarget).get('rations');
    const rationUnits = Math.round(Number(rations) * RATION_UNITS_PER_RATION);
    setPending(true); setError(''); setMessage('');
    try {
      await api(`/items/${item.id}/rations`, { rationUnits });
      setItems(current => current.map(entry => entry.id === item.id ? { ...entry, rationUnits } : entry));
      setMessage(`Zapisano wartość racji dla „${item.name}”.`);
    } catch (e) { setError(e instanceof Error ? e.message : 'Błąd połączenia.'); }
    finally { setPending(false); }
  }
  return <section className="player-list"><h2>Katalog przedmiotów</h2><p>Dodawaj przedmioty ręcznie. GM wybiera z tego katalogu ekwipunek dla bohaterów swojej gry.</p>
    {error && <p role="alert" className="form-error">{error}</p>}{message && <p role="status">{message}</p>}
    <Card title="Nowy przedmiot"><form className="stack-form" onSubmit={create}><fieldset disabled={pending || loading}>
      <label>Nazwa<input name="name" required maxLength={80} /></label>
      <label>Opis<textarea name="description" rows={3} maxLength={2000} /></label>
      <label>Waga (lb)<input name="weight" type="number" min={0} step="any" /></label>
      <label>Wartość<input name="cost" maxLength={40} placeholder="np. 25 GP" /></label>
      <RationField />
      <small>Przykładowo 0,5 oznacza pół racji. Wartość 0 pomija przedmiot przy odpoczynku.</small>
      <label>Miejsce noszenia<select name="slot" defaultValue="backpack"><option value="backpack">Tylko plecak</option>{slots.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}</select></label>
      <button className="primary-button">Dodaj do katalogu</button>
    </fieldset></form></Card>
    {loading ? <p role="status">Wczytywanie katalogu…</p> : items.length ? <ul>{items.map(i => <li key={i.id}>
      <strong>{i.name}</strong><p>Waga: {i.quantityUnit === 'kg' ? '1 kg' : i.weight == null ? '—' : `${i.weight} lb`} · Wartość: {i.cost || '—'}</p>
      <p>{slots.find(s => s.id === i.slot)?.label ?? 'Tylko plecak'}</p><p className="item-description">{formatDice(i.description)}</p>
      <details><summary>Racje na {i.quantityUnit ?? 'sztukę'} ({formatRationUnits(i.rationUnits)})</summary>
        <form className="stack-form" onSubmit={event => void saveRations(event, i)}><fieldset disabled={pending}>
          <RationField key={i.rationUnits} units={i.rationUnits} quantityUnit={i.quantityUnit} />
          <button className="text-button">Zapisz wartość racji</button>
        </fieldset></form>
      </details>
    </li>)}</ul> : <p>Katalog jest pusty. Dodaj pierwszy przedmiot.</p>}
  </section>;
}
