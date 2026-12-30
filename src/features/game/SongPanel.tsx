import { useState, type FormEvent } from 'react';
import { api } from '../../api';
import type { SpellcastingState } from '../games/battle-types';

// Musician: shown right after a finished rest.
export function SongPanel({ characterId, state, onState }: { characterId: number; state: SpellcastingState; onState: (state: SpellcastingState) => void }) {
  const [instrument, setInstrument] = useState(''), [targetIds, setTargetIds] = useState<number[]>([]);
  const [pending, setPending] = useState(false), [message, setMessage] = useState(''), [error, setError] = useState('');
  const { song } = state;
  if (!song) return null;
  if (!song.open) return message ? <p role="status" className="inventory-message">{message}</p> : null;
  const { limit, allies, instruments } = song;
  const owned = instruments.filter(entry => entry.owned), selected = owned.some(entry => entry.id === instrument) ? instrument : owned[0]?.id;
  const chosen = targetIds.filter(id => allies.some(ally => ally.id === id && !ally.reason));

  async function play(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const path = `/characters/${characterId}/spell-resources`;
    setPending(true); setError(''); setMessage('');
    try {
      const result = await api<{ spellcasting: SpellcastingState; inspired: string[] }>(path, { kind: 'encouraging-song', version: state.resourceVersion, instrument: selected, targetIds: chosen });
      setTargetIds([]); setMessage(`Heroiczna inspiracja: ${result.inspired.join(', ')}.`); onState(result.spellcasting);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nie udało się zagrać pieśni.');
      await api<{ spellcasting: SpellcastingState }>(path).then(data => onState(data.spellcasting)).catch(() => {});
    } finally { setPending(false); }
  }

  return <section className="card" aria-labelledby="song-heading">
    <h2 id="song-heading">Pieśń po odpoczynku</h2>
    <p>Musician: daj heroiczną inspirację sojusznikom, którzy słyszą pieśń. Najwyżej {limit}, raz po tym odpoczynku.</p>
    {!owned.length ? <p role="status">{instruments.length ? `Potrzebujesz instrumentu w ekwipunku: ${instruments.map(entry => entry.label).join(', ')}. Może go przydzielić MG.` : 'Wybierz trzy instrumenty atutu w Statystykach.'}</p>
      : !allies.length ? <p role="status">W sesji nie ma innych postaci.</p>
        : <form className="stack-form" onSubmit={play}>
          <label>Instrument<select value={selected} onChange={event => setInstrument(event.target.value)}>{owned.map(entry => <option key={entry.id} value={entry.id}>{entry.label}</option>)}</select></label>
          <fieldset><legend>Kto słyszy pieśń ({chosen.length} / {limit})</legend>
            {allies.map(ally => <label className="battle-check" key={ally.id}><input type="checkbox" checked={chosen.includes(ally.id)} disabled={Boolean(ally.reason) || !chosen.includes(ally.id) && chosen.length >= limit}
              onChange={event => setTargetIds(event.target.checked ? [...chosen, ally.id] : chosen.filter(id => id !== ally.id))} />{ally.name}{ally.reason && ` — ${ally.reason}`}</label>)}
          </fieldset>
          <button className="primary-button" disabled={pending || !chosen.length}>{pending ? 'Zapisywanie…' : 'Zagraj pieśń'}</button>
        </form>}
    {error && <p role="alert" className="form-error">{error}</p>}
  </section>;
}

// SRD 5.2.1: inspiration gained by someone who already has it can go to someone who does not.
export function SpareInspirationPanel({ characterId, state, onState }: { characterId: number; state: SpellcastingState; onState: (state: SpellcastingState) => void }) {
  const [targetId, setTargetId] = useState(''), [pending, setPending] = useState(false), [message, setMessage] = useState(''), [error, setError] = useState('');
  const free = state.spareInspiration?.allies.filter(ally => !ally.reason) ?? [], selected = free.find(ally => String(ally.id) === targetId) ?? free[0];
  if (!selected) return message ? <p role="status" className="inventory-message">{message}</p> : null;

  async function pass(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const path = `/characters/${characterId}/spell-resources`;
    setPending(true); setError(''); setMessage('');
    try {
      const result = await api<{ spellcasting: SpellcastingState; inspired: string[] }>(path, { kind: 'pass-inspiration', version: state.resourceVersion, targetId: selected.id });
      setMessage(`Heroiczna inspiracja: ${result.inspired.join(', ')}.`); onState(result.spellcasting);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nie udało się oddać inspiracji.');
      await api<{ spellcasting: SpellcastingState }>(path).then(data => onState(data.spellcasting)).catch(() => {});
    } finally { setPending(false); }
  }

  return <section className="card" aria-labelledby="spare-inspiration-heading">
    <h2 id="spare-inspiration-heading">Nadmiarowa inspiracja</h2>
    <p>Po długim odpoczynku zyskujesz heroiczną inspirację, a jedną już masz. Oddaj ją postaci, która jej nie ma, albo przepadnie.</p>
    <form className="stack-form" onSubmit={pass}>
      <label>Kto ją dostaje<select value={selected.id} onChange={event => setTargetId(event.target.value)}>{free.map(ally => <option key={ally.id} value={ally.id}>{ally.name}</option>)}</select></label>
      <button className="primary-button" disabled={pending}>{pending ? 'Zapisywanie…' : 'Oddaj inspirację'}</button>
    </form>
    {error && <p role="alert" className="form-error">{error}</p>}
  </section>;
}
