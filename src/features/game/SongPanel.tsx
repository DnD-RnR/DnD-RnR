import { useState, type FormEvent } from 'react';
import { api } from '../../api';
import { InspiringMagicForm, SpareInspiration } from '../games/InspirationPanels';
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
      const result = await api<{ spellcasting: SpellcastingState; message: string }>(path, { kind: 'encouraging-song', version: state.resourceVersion, instrument: selected, targetIds: chosen });
      setTargetIds([]); setMessage(result.message); onState(result.spellcasting);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nie udało się zagrać pieśni.');
      await api<{ spellcasting: SpellcastingState }>(path).then(data => onState(data.spellcasting)).catch(() => {});
    } finally { setPending(false); }
  }

  return <section className="card" aria-labelledby="song-heading">
    <h2 id="song-heading">Pieśń po odpoczynku</h2>
    <p>Musician: daj heroiczną inspirację sojusznikom, którzy słyszą pieśń. Najwyżej {limit}, raz po tym odpoczynku. Kto ma już inspirację, może oddać nową komuś, kto jej nie ma.</p>
    {!owned.length ? <p role="status">{instruments.length ? `Potrzebujesz instrumentu w ekwipunku: ${instruments.map(entry => entry.label).join(', ')}. Może go przydzielić MG.` : 'Wybierz trzy instrumenty atutu w Statystykach.'}</p>
      : !allies.length ? <p role="status">W sesji nie ma innych postaci.</p>
        : <form className="stack-form" onSubmit={play}>
          <label>Instrument<select value={selected} onChange={event => setInstrument(event.target.value)}>{owned.map(entry => <option key={entry.id} value={entry.id}>{entry.label}</option>)}</select></label>
          <fieldset><legend>Kto słyszy pieśń ({chosen.length} / {limit})</legend>
            {allies.map(ally => <label className="battle-check" key={ally.id}><input type="checkbox" checked={chosen.includes(ally.id)} disabled={Boolean(ally.reason) || !chosen.includes(ally.id) && chosen.length >= limit}
              onChange={event => setTargetIds(event.target.checked ? [...chosen, ally.id] : chosen.filter(id => id !== ally.id))} />{ally.name}{ally.reason ? ` — ${ally.reason}` : ally.inspired ? ' — ma już inspirację, odda nową' : ''}</label>)}
          </fieldset>
          <button className="primary-button" disabled={pending || !chosen.length}>{pending ? 'Zapisywanie…' : 'Zagraj pieśń'}</button>
        </form>}
    {error && <p role="alert" className="form-error">{error}</p>}
  </section>;
}

// What a character can do with inspiration right now, outside a battle.
export function InspirationOffers({ characterId, name, state, onState }: { characterId: number; name: string; state: SpellcastingState; onState: (state: SpellcastingState) => void }) {
  const [pending, setPending] = useState(false), [message, setMessage] = useState(''), [error, setError] = useState('');
  const { spareInspiration: spare, inspiringMagic: magic } = state;
  async function decide(body: object) {
    if (pending) return;
    const path = `/characters/${characterId}/spell-resources`;
    setPending(true); setError(''); setMessage('');
    try {
      const result = await api<{ spellcasting: SpellcastingState; message: string }>(path, { version: state.resourceVersion, ...body });
      setMessage(result.message); onState(result.spellcasting);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nie udało się zapisać decyzji.');
      await api<{ spellcasting: SpellcastingState }>(path).then(data => onState(data.spellcasting)).catch(() => {});
    } finally { setPending(false); }
  }
  if (!spare && !magic?.allies.some(ally => !ally.reason) && !error) return message ? <p role="status" className="inventory-message">{message}</p> : null;
  return <section className="card" aria-labelledby="inspiration-heading">
    <h2 id="inspiration-heading">Heroiczna inspiracja</h2>
    {spare && <SpareInspiration name={name} spare={spare} disabled={pending} onDecide={targetId => decide({ kind: 'pass-inspiration', targetId })} />}
    {magic && <InspiringMagicForm magic={magic} disabled={pending} onChoose={targetId => decide({ kind: 'inspiring-magic', targetId, confirmed: true })} />}
    {message && <p role="status">{message}</p>}{error && <p role="alert" className="form-error">{error}</p>}
  </section>;
}
