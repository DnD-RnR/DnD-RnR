import { useState, type ReactNode } from 'react';
import { api } from '../../api';
import type { SpellcastingState, SpellChoice } from '../games/battle-types';

// Divine Intervention: any Cleric spell of level 1–5 without a slot and without
// material components. The list is long, so it is read only after opening.
export function InterventionSpells({ characterId, state, children }: { characterId: number; state: SpellcastingState; children: (spells: SpellChoice[]) => ReactNode }) {
  const [spells, setSpells] = useState<SpellChoice[] | null>(null), [error, setError] = useState('');
  const cleric = state.cleric;
  if (!cleric?.interventionAvailable) return null;
  const load = async () => {
    setError('');
    try { setSpells((await api<{ spells: SpellChoice[] }>(`/characters/${characterId}/intervention-spells`)).spells); }
    catch (e) { setError(e instanceof Error ? e.message : 'Nie udało się wczytać listy czarów.'); }
  };
  return <details onToggle={e => { if (e.currentTarget.open && !spells) void load(); }}><summary><strong>Divine Intervention</strong></summary>
    <p>Akcją Magia rzucasz dowolny czar kleryka od 1. do 5. kręgu, którego rzucenie nie jest reakcją: bez miejsca na czar i bez komponentów materialnych. Zdolność wraca po długim odpoczynku.{cleric.greaterIntervention ? ' Możesz wybrać Wish; wtedy wraca po 2k4 długich odpoczynkach.' : ''}</p>
    {error && <p role="alert" className="form-error">{error}</p>}
    {spells ? children(spells) : !error && <p role="status">Wczytywanie listy czarów…</p>}
  </details>;
}
export const interventionPayment = (spell: SpellChoice | undefined) => spell ? [{ key: `divine-intervention:${spell.level}`, label: 'Divine Intervention: bez miejsca na czar' }] : [];
export function WishRests({ values, onChange }: { values: string[]; onChange: (values: string[]) => void }) {
  return <fieldset><legend>Wish: po ilu długich odpoczynkach wróci Divine Intervention (2k4)</legend>{[0, 1].map(i => <label key={i}>Kość {i + 1} (k4)
    <input required type="number" min={1} max={4} value={values[i] ?? ''} onChange={e => onChange([0, 1].map(n => n === i ? e.target.value : values[n] ?? ''))} /></label>)}</fieldset>;
}
