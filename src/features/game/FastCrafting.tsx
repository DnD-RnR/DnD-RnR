import { useState } from 'react';
import { api } from '../../api';

export type Crafting = {
  open: boolean;
  version: number;
  crafted: string | null;
  options: { value: string; name: string; toolLabel: string; proficient: boolean; owned: boolean }[];
};

export function FastCrafting({ characterId, crafting, onCrafted }: { characterId: number; crafting: Crafting; onCrafted: () => void }) {
  const [option, setOption] = useState('');
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState(''), [error, setError] = useState('');
  const available = crafting.options.filter(entry => entry.proficient && entry.owned);
  const selected = available.some(entry => entry.value === option) ? option : '';
  const missingTools = [...new Set(crafting.options.filter(entry => entry.proficient && !entry.owned).map(entry => entry.toolLabel))];
  const proficient = crafting.options.some(entry => entry.proficient);

  async function craft() {
    if (pending || !selected) return;
    setPending(true); setError(''); setMessage('');
    try {
      const { crafted } = await api<{ crafted: string }>(`/characters/${characterId}/spell-resources`, { kind: 'fast-craft', option: selected, version: crafting.version });
      setMessage(`Wytworzono: ${crafted}. Przedmiot jest w plecaku.`); setOption('');
    } catch (e) { setError(e instanceof Error ? e.message : 'Nie udało się wytworzyć przedmiotu.'); }
    finally { setPending(false); onCrafted(); }
  }

  return <section className="card choices-card" aria-labelledby="choices-crafting-heading">
    <div className="choices-card-heading"><h3 id="choices-crafting-heading">Szybkie wytwarzanie</h3><span>Długi odpoczynek</span></div>
    <p className="choices-help">Po długim odpoczynku możesz wytworzyć jeden przedmiot. Potrzebujesz biegłości w narzędziach i samych narzędzi w ekwipunku. Przedmiot rozpada się po następnym długim odpoczynku.</p>
    {crafting.crafted && <p className="choices-help">Wytworzony przedmiot: <strong>{crafting.crafted}</strong>.</p>}
    {!proficient && <p className="choices-help">Wybierz narzędzia atutu Crafter w Statystykach.</p>}
    {missingTools.length > 0 && <p className="choices-help">Masz biegłość, ale nie masz w ekwipunku: {missingTools.join(', ')}. Narzędzia może przydzielić MG.</p>}
    {crafting.open ? available.length > 0 && <>
      <label>Przedmiot do wytworzenia<select value={selected} onChange={event => setOption(event.target.value)}>
        <option value="">Wybierz przedmiot…</option>
        {available.map(entry => <option key={entry.value} value={entry.value}>{entry.name} · {entry.toolLabel}</option>)}
      </select></label>
      <button type="button" className="primary-button" disabled={pending || !selected} onClick={() => void craft()}>{pending ? 'Wytwarzanie…' : 'Wytwórz przedmiot'}</button>
    </> : <p className="choices-help">Wytwarzanie będzie dostępne po długim odpoczynku zatwierdzonym przez MG.</p>}
    {message && <p role="status">{message}</p>}{error && <p className="form-error" role="alert">{error}</p>}
  </section>;
}
