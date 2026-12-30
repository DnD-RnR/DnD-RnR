import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../../api';
import { watchData } from '../../lib/live-sync';
import { InspirationOffers, SongPanel } from './SongPanel';
import type { SpellcastingState } from '../games/battle-types';

type Response = { spellcasting: SpellcastingState; healed?: number };
const signed = (value: number) => value >= 0 ? `+${value}` : String(value);

// Visible only during a rest and after it.
export function RestPanels({ characterId, name, onOpenChoices }: { characterId: number; name: string; onOpenChoices: () => void }) {
  const [state, setState] = useState<SpellcastingState | null>(null);
  const path = `/characters/${characterId}/spell-resources`;
  useEffect(() => watchData(() => api<Response>(path), data => setState(data.spellcasting), () => {}), [path]);
  return state && <>
    <HitDicePanel path={path} state={state} setState={setState} onOpenChoices={onOpenChoices} />
    <SongPanel characterId={characterId} state={state} onState={setState} />
    <InspirationOffers characterId={characterId} name={name} state={state} onState={setState} />
  </>;
}

function HitDicePanel({ path, state, setState, onOpenChoices }: { path: string; state: SpellcastingState; setState: (state: SpellcastingState) => void; onOpenChoices: () => void }) {
  const [roll, setRoll] = useState('');
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState(''), [error, setError] = useState('');
  const dice = state.hitDice;
  if (state.knockedOut) return <p role="status" className="inventory-message">Postać jest nieprzytomna. Ocknie się po krótkim odpoczynku, odzyskaniu PW albo pierwszej pomocy.</p>;
  if (state.resting && !dice?.open) return <p role="status" className="inventory-message">{state.resting.kind === 'short' ? 'Krótki' : 'Długi'} odpoczynek {state.resting.stopped ? 'przerwany. O wznowieniu decyduje MG.' : 'trwa. Zakończy go MG.'}</p>;
  if (state.fastCraftOpen) return <p role="status" className="inventory-message">Po długim odpoczynku możesz wytworzyć jeden przedmiot. <button type="button" className="text-button" onClick={onOpenChoices}>Szybkie wytwarzanie</button></p>;
  if (!dice?.open) return null;
  const full = dice.hp !== null && dice.maxHp !== null && dice.hp >= dice.maxHp;

  async function spend(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setPending(true); setError(''); setMessage('');
    try {
      const result = await api<Response>(path, { kind: 'spend-hit-die', version: state.resourceVersion, roll: Number(roll) });
      setState(result.spellcasting); setRoll(''); setMessage(`Odzyskano ${result.healed} PW.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nie udało się wydać Kości Wytrzymałości.');
      await api<Response>(path).then(data => setState(data.spellcasting)).catch(() => {});
    } finally { setPending(false); }
  }

  return <section className="card" aria-labelledby="hit-dice-heading">
    <h2 id="hit-dice-heading">Krótki odpoczynek</h2>
    {dice.missing.length ? <p role="status">Aby wydać Kości Wytrzymałości, uzupełnij w Statystykach: {dice.missing.join(', ')}.</p> : <>
      <p>PW: <strong>{dice.hp} / {dice.maxHp}</strong>. Kości Wytrzymałości: <strong>{dice.remaining} / {dice.total}</strong> (k{dice.die}).</p>
      {full ? <p>Masz pełne PW.</p> : !dice.remaining ? <p>Nie masz już Kości Wytrzymałości. Odzyskasz je po długim odpoczynku.</p>
        : <form className="stack-form" onSubmit={spend}>
          <label>Wynik k{dice.die} (do rzutu dodamy Kondycję: {signed(dice.con ?? 0)}, co najmniej 1 PW)
            <input required type="number" inputMode="numeric" min={1} max={dice.die ?? 12} value={roll} onChange={event => setRoll(event.target.value)} /></label>
          <button className="primary-button" disabled={pending}>{pending ? 'Zapisywanie…' : 'Wydaj Kość Wytrzymałości'}</button>
          <p>Po każdym rzucie możesz zdecydować, czy wydajesz następną kość.</p>
        </form>}
    </>}
    {message && <p role="status">{message}</p>}{error && <p role="alert" className="form-error">{error}</p>}
  </section>;
}
