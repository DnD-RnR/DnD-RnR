import { useState } from 'react';
import { api } from '../../api';
import { formatRationUnits } from '../../../shared/equipment.mjs';

type Recovery = {
  characterId: number;
  name: string;
  kind: 'arcaneRecovery' | 'naturalRecovery';
  limit: number;
  slots: { level: number; spent: number }[];
};

export type LongRestPlan = {
  rationsRequired: boolean;
  food: { id: number; name: string; characterName: string; quantity: number; quantityUnit?: string; rationUnits: number }[];
  requiredUnits: number;
  availableUnits: number;
  version: string;
  shortRestRecovery?: Recovery[];
  incomplete?: { characterId: number; name: string; missing: string[] }[];
};

export function SpellRestControls({ gameId, plan, hasCharacters, onChanged }: { gameId: number; plan: LongRestPlan; hasCharacters: boolean; onChanged?: () => Promise<void> }) {
  const [minutes, setMinutes] = useState('1');
  const [draft, setDraft] = useState<{ version: string; amounts: Record<number, string> } | null>(null);
  const [recoveryDraft, setRecoveryDraft] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false), [message, setMessage] = useState(''), [error, setError] = useState('');
  const amounts = draft?.version === plan.version ? draft.amounts : undefined;
  const selection = plan.food.map(item => ({ ...item, selected: Number(amounts?.[item.id] ?? 0) })).filter(item => item.selected !== 0);
  const validSelection = selection.every(item => Number.isInteger(item.selected) && item.selected > 0 && item.selected <= item.quantity);
  const selectedUnits = selection.reduce((total, item) => total + item.selected * item.rationUnits, 0);
  const canRest = validSelection && selectedUnits >= plan.requiredUnits;
  const recoveryChoices = (plan.shortRestRecovery ?? []).map(recovery => {
    const slots = recovery.slots.map(slot => ({ ...slot, quantity: Number(recoveryDraft[`${recovery.characterId}-${slot.level}`] ?? 0) }));
    return { ...recovery, slots, cost: slots.reduce((sum, slot) => sum + slot.level * slot.quantity, 0) };
  });
  const validRecovery = recoveryChoices.every(choice => choice.cost <= choice.limit &&
    choice.slots.every(slot => Number.isInteger(slot.quantity) && slot.quantity >= 0 && slot.quantity <= slot.spent));

  async function rest(kind: 'long' | 'short') {
    if (pending || !hasCharacters || (kind === 'long' ? !canRest : !validRecovery)) return;
    const confirmation = kind === 'long'
      ? `Potwierdzasz ukończenie prawidłowego długiego odpoczynku (co najmniej 8 godzin, rozpoczętego nie wcześniej niż 16 godzin po zakończeniu poprzedniego)? Postacie odzyskają PW i Kości Wytrzymałości oraz stracą tymczasowe PW.${plan.rationsRequired ? ` Wybrane jedzenie o wartości ${formatRationUnits(selectedUnits)} racji zostanie zużyte.` : ''}`
      : 'Potwierdzasz ukończenie krótkiego odpoczynku (co najmniej godzina czasu gry) i odnowienie zasobów postaci? Gracze będą mogli wydać Kości Wytrzymałości na swoich kartach.';
    if (!window.confirm(confirmation)) return;
    setPending(true); setError(''); setMessage('');
    try {
      const recovery = { arcaneRecovery: {} as Record<number, number[]>, naturalRecovery: {} as Record<number, number[]> };
      if (kind === 'short') for (const choice of recoveryChoices) {
        const levels = choice.slots.flatMap(slot => Array<number>(slot.quantity).fill(slot.level));
        if (levels.length) recovery[choice.kind][choice.characterId] = levels;
      }
      const body = kind === 'long'
        ? { rest: kind, intervalConfirmed: true, version: plan.version, food: selection.map(item => ({ itemId: item.id, quantity: item.selected })) }
        : { rest: kind, ...recovery };
      const data = await api<{ restored: number; consumedUnits?: number }>(`/games/${gameId}/spell-rest`, body);
      setRecoveryDraft({});
      if (data.consumedUnits !== undefined) {
        setDraft(null);
        setMessage(`Zapisano długi odpoczynek dla ${data.restored} postaci. Zużyto ${formatRationUnits(data.consumedUnits)} racji.`);
      } else if (kind === 'long') setMessage(`Zapisano długi odpoczynek dla ${data.restored} postaci.`);
      else setMessage(`Zapisano krótki odpoczynek dla ${data.restored} postaci. Gracze mogą teraz wydać Kości Wytrzymałości na swoich kartach, do następnej walki lub przesunięcia czasu.`);
    } catch (e) { setError(e instanceof Error ? e.message : 'Nie udało się zapisać odpoczynku.'); }
    finally {
      await onChanged?.().catch(() => {});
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
    {!!plan.incomplete?.length && <div role="note"><p>Niepełne karty. Odpoczynek odnowi zasoby tych postaci, ale brakujących wartości nie uzupełni:</p>
      <ul>{plan.incomplete.map(entry => <li key={entry.characterId}><strong>{entry.name}</strong>: {entry.missing.join(', ')}</li>)}</ul></div>}
    <form className="stack-form" onSubmit={e => { e.preventDefault(); void rest('short'); }}>
      <fieldset disabled={pending}>
        <legend>Krótki odpoczynek</legend>
        {recoveryChoices.map(choice => <div key={choice.characterId}>
          <h3>{choice.name} · {choice.kind === 'arcaneRecovery' ? 'Arcane Recovery' : 'Natural Recovery'}</h3>
          <div className="battle-fields">{choice.slots.map(slot => {
            const key = `${choice.characterId}-${slot.level}`;
            return <label key={key}>Miejsca {slot.level}. kręgu
              <input type="number" aria-label={`${choice.name} · miejsca ${slot.level}. kręgu`} min={0} max={slot.spent} placeholder="0"
                value={recoveryDraft[key] ?? ''} onChange={e => setRecoveryDraft({ ...recoveryDraft, [key]: e.target.value })} />
            </label>;
          })}</div>
          <p>Suma kręgów {choice.cost} / {choice.limit}</p>
        </div>)}
        <button className="primary-button" disabled={!hasCharacters || !validRecovery}>Zatwierdź krótki odpoczynek</button>
      </fieldset>
    </form>
    <form className="stack-form" onSubmit={e => { e.preventDefault(); void rest('long'); }}>
      <fieldset disabled={pending}>
        <legend>Długi odpoczynek</legend>
        <p>Następny długi odpoczynek można zacząć po 16 godzinach od zakończenia poprzedniego. Przy zatwierdzaniu potwierdzasz, że tak było.</p>
        {!plan.rationsRequired ? <p>Ta kampania nie wymaga racji. Zmienisz to w edycji gry.</p> : plan.requiredUnits > 0 ? <div>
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
        <button className="primary-button" disabled={!hasCharacters || !canRest}>Zatwierdź długi odpoczynek</button>
      </fieldset>
    </form>
    {message && <p role="status">{message}</p>}{error && <p role="alert" className="form-error">{error}</p>}
    <form className="stack-form" onSubmit={e => { e.preventDefault(); void advance(); }}>
      <label>Upływ czasu gry poza walką (minuty)<input required type="number" min={1} max={525600} value={minutes} onChange={e => setMinutes(e.target.value)} /></label>
      <button disabled={pending}>Przesuń czas efektów</button>
    </form>
  </details>;
}
