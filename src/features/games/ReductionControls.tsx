import { useState } from 'react';
import definitions from '../../../shared/statistics.json';

export type Reduction = { stat: string; label: string; amount: number };
const stats = [{ id: 'maxHp', label: 'Maksimum PW' }, ...definitions.abilities];

// For the GM: effects of monsters and curses that last until a Long Rest.
export function ReductionControls({ name, reductions, disabled, onSubmit }: {
  name: string; reductions: Reduction[]; disabled: boolean;
  onSubmit: (body: { stat: string; amount: number } | { restore: true }) => Promise<unknown> | void;
}) {
  const [stat, setStat] = useState('maxHp'), [amount, setAmount] = useState('');
  return <details className="trait-details"><summary>Obniżone maksimum PW i cechy{reductions.length ? ` (${reductions.length})` : ''}</summary>
    {reductions.length > 0 && <>
      <ul>{reductions.map(entry => <li key={entry.stat}>{entry.label}: −{entry.amount}. Wróci po długim odpoczynku.</li>)}</ul>
      <button type="button" className="text-button" disabled={disabled} aria-label={`Przywróć obniżone wartości: ${name}`} onClick={() => void onSubmit({ restore: true })}>Przywróć teraz</button>
    </>}
    <form className="stack-form" onSubmit={event => { event.preventDefault(); setAmount(''); void onSubmit({ stat, amount: Number(amount) }); }}>
      <label>Co obniżyć<select value={stat} onChange={event => setStat(event.target.value)}>{stats.map(entry => <option key={entry.id} value={entry.id}>{entry.label}</option>)}</select></label>
      <label>O ile<input required type="number" inputMode="numeric" min={1} max={999} value={amount} onChange={event => setAmount(event.target.value)} /></label>
      <button className="primary-button" disabled={disabled}>Obniż</button>
    </form>
  </details>;
}
