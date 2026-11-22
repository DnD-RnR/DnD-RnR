import { useState } from 'react';
import { api } from '../../api';
import { formatRationUnits } from '../../../shared/equipment.mjs';

export type LongRestPlan = {
  food: { id: number; name: string; characterName: string; quantity: number; quantityUnit?: string; rationUnits: number }[];
  requiredUnits: number;
  availableUnits: number;
  version: string;
};

export function SpellRestControls({ gameId, plan, onChanged }: { gameId: number; plan: LongRestPlan; onChanged: () => Promise<void> }) {
  const [minutes, setMinutes] = useState('1');
  const [draft, setDraft] = useState<{ version: string; amounts: Record<number, string> } | null>(null);
  const [pending, setPending] = useState(false), [message, setMessage] = useState(''), [error, setError] = useState('');
  const amounts = draft?.version === plan.version ? draft.amounts : undefined;
  const selection = plan.food.map(item => ({ ...item, selected: Number(amounts?.[item.id] ?? 0) })).filter(item => item.selected !== 0);
  const validSelection = selection.every(item => Number.isInteger(item.selected) && item.selected > 0 && item.selected <= item.quantity);
  const selectedUnits = selection.reduce((total, item) => total + item.selected * item.rationUnits, 0);
  const canRest = plan.requiredUnits > 0 && validSelection && selectedUnits >= plan.requiredUnits;

  async function rest(kind: 'long' | 'short') {
    if (pending || (kind === 'long' && !canRest)) return;
    const confirmation = kind === 'long'
      ? `Potwierdzasz ukończenie prawidłowego długiego odpoczynku (co najmniej 8 godzin, nie częściej niż raz na 24 godziny czasu gry)? Wybrane jedzenie o wartości ${formatRationUnits(selectedUnits)} racji zostanie zużyte.`
      : 'Potwierdzasz ukończenie prawidłowego krótkiego odpoczynku (co najmniej godzina czasu gry)? Odnowić Pact Magic postaci w sesji?';
    if (!window.confirm(confirmation)) return;
    setPending(true); setError(''); setMessage('');
    try {
      const body = kind === 'long'
        ? { rest: kind, version: plan.version, food: selection.map(item => ({ itemId: item.id, quantity: item.selected })) }
        : { rest: kind };
      const data = await api<{ restored: number; consumedUnits?: number }>(`/games/${gameId}/spell-rest`, body);
      if (data.consumedUnits !== undefined) {
        setDraft(null);
        setMessage(`Zapisano długi odpoczynek dla ${data.restored} postaci. Zużyto ${formatRationUnits(data.consumedUnits)} racji.`);
      } else setMessage(`Odnowiono zasoby magiczne ${data.restored} postaci.`);
    } catch (e) { setError(e instanceof Error ? e.message : 'Nie udało się zapisać odpoczynku.'); }
    finally {
      if (kind === 'long') await onChanged().catch(() => {});
      setPending(false);
    }
  }
  async function advance() {
    setPending(true); setError(''); setMessage('');
    try { await api(`/games/${gameId}/spell-rest`, { rest: 'time', seconds: Number(minutes) * 60 }); setMessage(`Upłynęło ${minutes} minut czasu gry. Zaktualizowano czas efektów.`); }
    catch (e) { setError(e instanceof Error ? e.message : 'Nie udało się przesunąć czasu gry.'); }
    finally { setPending(false); }
  }
  return <details>
    <summary>Odpoczynek i upływ czasu</summary>
    <button className="text-button" disabled={pending} onClick={() => void rest('short')}>Krótki odpoczynek</button>
    <form className="stack-form" onSubmit={e => { e.preventDefault(); void rest('long'); }}>
      <fieldset disabled={pending}>
        <legend>Długi odpoczynek</legend>
        {plan.requiredUnits > 0 ? <div>
          <p>Koszt {formatRationUnits(plan.requiredUnits)} racji (po jednej na postać w sesji). W plecakach jest {formatRationUnits(plan.availableUnits)} racji.</p>
          {plan.availableUnits < plan.requiredUnits && <p role="status">Drużynie brakuje {formatRationUnits(plan.requiredUnits - plan.availableUnits)} racji.</p>}
        </div> : <p>Brak postaci w bieżącej sesji.</p>}
        {plan.food.length > 0 && <>
          <ul className="rest-food-list">{plan.food.map(item => {
            const unit = item.quantityUnit ?? 'szt.';
            return <li key={item.id}>
              <label><span><strong>{item.name}</strong><small>{item.characterName} · {item.quantity} {unit} · {formatRationUnits(item.rationUnits)} racji/{unit}</small></span>
                <input type="number" min={0} max={item.quantity} step={1} placeholder="0"
                  aria-label={`Ilość (${unit}) przedmiotu ${item.name} z plecaka postaci ${item.characterName}`}
                  value={amounts?.[item.id] ?? ''}
                  onChange={e => setDraft({ version: plan.version, amounts: { ...amounts, [item.id]: e.target.value } })} />
              </label>
            </li>;
          })}</ul>
          {draft && !amounts && <p role="status">Skład drużyny lub zapasy się zmieniły. Wybierz jedzenie ponownie.</p>}
          <p role="status">{validSelection ? `Wybrano ${formatRationUnits(selectedUnits)} z ${formatRationUnits(plan.requiredUnits)} wymaganych racji.` : 'Podaj całkowite ilości w granicach zapasów.'}
            {validSelection && selectedUnits > plan.requiredUnits && ' Cała wybrana ilość jedzenia zostanie zużyta.'}</p>
        </>}
        <button className="primary-button" disabled={!canRest}>Zatwierdź długi odpoczynek</button>
      </fieldset>
    </form>
    {message && <p role="status">{message}</p>}{error && <p role="alert" className="form-error">{error}</p>}
    <form className="stack-form" onSubmit={e => { e.preventDefault(); void advance(); }}>
      <label>Upływ czasu gry poza walką (minuty)<input required type="number" min={1} max={525600} value={minutes} onChange={e => setMinutes(e.target.value)} /></label>
      <button disabled={pending}>Przesuń czas efektów</button>
    </form>
  </details>;
}
