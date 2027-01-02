import { useState } from 'react';
import { api } from '../../api';
import type { Companion, SpellcastingState } from '../games/battle-types';
import { callingWays, CompanionCallForm, companionSummary } from '../games/CompanionControls';
import { AbilityList } from '../games/AbilityList';
import { maneuverById } from '../../../shared/maneuvers.mjs';

type Send = (body: Record<string, unknown>) => Promise<boolean>;
const time = (seconds: number) => seconds >= 3600 ? `${Math.ceil(seconds / 3600)} godz.` : `${Math.ceil(seconds / 60)} min`;

function CompanionCard({ entry, pending, send }: { entry: Companion; pending: boolean; send: Send }) {
  const [hp, setHp] = useState(String(entry.hp)), [name, setName] = useState(entry.name);
  return <details><summary>{companionSummary(entry)}</summary>
    <p>KP {entry.ac} · ruch {Object.entries(entry.movement).map(([mode, feet]) => `${mode} ${feet}`).join(', ')} stóp{entry.spirit ? ` · ${entry.spirit}` : ''}</p>
    {entry.kind === 'familiar' && <div className="battle-toolbar">
      <button type="button" className="text-button" disabled={pending} onClick={() => void send({ kind: entry.away ? 'companion-recall' : 'companion-dismiss', companionId: entry.id })}>{entry.away ? 'Przywróć (akcja)' : 'Odeślij do kieszonkowego wymiaru (akcja)'}</button></div>}
    <form className="stack-form" onSubmit={e => { e.preventDefault(); void send({ kind: 'companion-edit', companionId: entry.id, hp: Number(hp), name }); }}>
      <label>Imię<input required maxLength={60} value={name} onChange={e => setName(e.target.value)} /></label>
      <label>PW (z {entry.maxHp}, ustalone z MG)<input required type="number" min={1} max={entry.maxHp} value={hp} onChange={e => setHp(e.target.value)} /></label>
      <div className="battle-toolbar"><button disabled={pending}>Zapisz</button>
        <button type="button" className="text-button danger-button" disabled={pending} onClick={() => { if (window.confirm(`Odesłać na zawsze: ${entry.name}?`)) void send({ kind: 'companion-release', companionId: entry.id }); }}>Odeślij na zawsze</button></div>
    </form>
  </details>;
}

// Whether there is anything to show, so that other sheets do not get an empty card.
export const hasClassResources = (state: SpellcastingState) => Boolean(state.abilities?.length || state.pools?.length || state.bard || state.maneuvers?.length || state.companions?.length || state.stolenSpells?.length || state.lostSpells?.length || state.hpDebts?.length || callingWays(state).length);

// Uses of class abilities and called creatures. In a battle the same things are
// in its own panels; the server refuses to change them here at that time.
export function ClassResources({ characterId, state, onChange }: { characterId: number; state: SpellcastingState; onChange: (state: SpellcastingState) => void }) {
  const [pending, setPending] = useState(false), [error, setError] = useState(''), [message, setMessage] = useState(''), [omen, setOmen] = useState(''), [chosenLevel, setLevel] = useState('');
  if (!hasClassResources(state)) return null;
  const send: Send = async body => {
    setPending(true); setError(''); setMessage('');
    try {
      const data = await api<{ spellcasting: SpellcastingState; message?: string }>(`/characters/${characterId}/spell-resources`, { ...body, version: state.resourceVersion });
      onChange(data.spellcasting); setMessage(data.message ?? 'Zapisano.'); return true;
    } catch (e) { setError(e instanceof Error ? e.message : 'Nie udało się zapisać.'); return false; }
    finally { setPending(false); }
  };
  const { companions = [] } = state, cards = companions.map(entry => <CompanionCard key={`${entry.id}-${entry.hp}-${entry.name}`} entry={entry} pending={pending} send={send} />);
  // In the shape of a beast only creatures called before the change still listen.
  if (state.shape) return companions.length ? <section className="card class-resources" aria-label="Przywołane istoty"><h3>Przywołane istoty</h3>{error && <p role="alert" className="form-error">{error}</p>}{message && <p role="status">{message}</p>}{cards}</section> : null;
  const { bard, arcaneWard: ward, pools = [], abilities = [] } = state, slots = state.slots.filter(slot => slot.source === 'slot' && slot.remaining > 0), ways = callingWays(state);
  const level = slots.some(slot => String(slot.level) === chosenLevel) ? chosenLevel : String(slots[0]?.level ?? ''), legend = pools.find(pool => pool.id === 'living-legend');
  const slotChoice = <label>Miejsce na czar<select value={level} onChange={e => setLevel(e.target.value)}>{slots.map(slot => <option key={slot.level} value={slot.level}>{slot.level}. krąg · {slot.remaining}/{slot.total}</option>)}</select></label>;
  return <section className="card class-resources" aria-label="Zdolności i przywołane istoty"><h3>Zdolności i przywołane istoty</h3>
    {error && <p role="alert" className="form-error">{error}</p>}{message && <p role="status">{message}</p>}
    {abilities.length > 0 && <><h4>Do użycia teraz</h4><AbilityList abilities={abilities} pending={pending} onSend={send} /></>}
    {pools.length > 0 && <ul>
      {pools.map(pool => <li key={pool.id}>{pool.label}: {pool.remaining}/{pool.max}{pool.die ? ` × k${pool.die}` : ''}, wraca po {pool.rest === 'short' ? 'krótkim lub długim' : 'długim'} odpoczynku
        {pool.manual && <span className="battle-toolbar"><button type="button" className="text-button" aria-label={`Zużyj 1: ${pool.label}`} disabled={pending || !pool.remaining} onClick={() => void send({ kind: 'pool-change', pool: pool.id, spent: 1 })}>Zużyj 1</button>
          <button type="button" className="text-button" aria-label={`Zwróć 1: ${pool.label}`} disabled={pending || pool.remaining >= pool.max} onClick={() => void send({ kind: 'pool-change', pool: pool.id, spent: -1 })}>Zwróć 1</button></span>}</li>)}
    </ul>}
    {bard?.font && bard.remaining < bard.max && slots.length > 0 && <form className="stack-form" onSubmit={e => { e.preventDefault(); void send({ kind: 'bard-font', level: Number(level) }); }}>{slotChoice}<button disabled={pending}>Font of Inspiration: odzyskaj użycie</button></form>}
    {state.maneuvers?.length ? <details><summary>Znane manewry</summary><ul>{state.maneuvers.map(id => { const entry = maneuverById.get(id); return entry && <li key={id}><strong>{entry.name}</strong>: {entry.text}</li>; })}</ul></details> : null}
    {ward && <><p>Arcane Ward: {ward.hp}/{ward.max} PW</p>{ward.hp < ward.max && slots.length > 0 && <form className="stack-form" onSubmit={e => { e.preventDefault(); void send({ kind: 'arcane-ward', level: Number(level) }); }}>{slotChoice}<button disabled={pending}>Odnów Arcane Ward (+{2 * Number(level)} PW)</button></form>}</>}
    {pools.some(pool => pool.id === 'cosmic-omen') && (state.cosmicOmen ? <p>Omen do długiego odpoczynku: <strong>{state.cosmicOmen === 'weal' ? 'Weal (dodaje k6)' : 'Woe (odejmuje k6)'}</strong></p>
      : <form className="stack-form" onSubmit={async e => { e.preventDefault(); if (await send({ kind: 'cosmic-omen', roll: Number(omen) })) setOmen(''); }}><label>Star Map po długim odpoczynku: wynik kości<input required type="number" min={1} max={20} value={omen} onChange={e => setOmen(e.target.value)} /></label><button disabled={pending}>Zapisz omen (parzysta: Weal, nieparzysta: Woe)</button></form>)}
    {legend && (legend.remaining > 0 || slots.some(slot => slot.level === 5)) && <button type="button" className="text-button" disabled={pending} onClick={() => void send({ kind: 'living-legend', renew: legend.remaining === 0 })}>Living Legend na 10 minut{legend.remaining ? '' : ' (miejsce 5. kręgu)'}</button>}
    {state.hpDebts?.map((rolls, index) => <p key={index}>Time Dilation: utrata PW w kolejnych turach: {rolls.join(', ')}</p>)}
    {state.stolenSpells?.map(spell => <p key={spell.spellId}>Skradziony czar (Spell Thief): {spell.name ?? spell.spellId}, jeszcze {time(spell.seconds)}</p>)}
    {state.lostSpells?.map(spell => <p key={spell.spellId}>Utracony przez Spell Thief: {spell.name ?? spell.spellId}, jeszcze {time(spell.seconds)}</p>)}
    {cards}
    {ways.length > 0 && <details><summary>Przywołaj chowańca (akcja Magia)</summary><CompanionCallForm c={state} ways={ways} pending={pending} label="Przywołaj" onSubmit={body => void send({ ...body, kind: 'companion-summon' })} /></details>}
  </section>;
}
