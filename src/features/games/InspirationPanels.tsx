import { useState } from 'react';
import type { InspiringMagic, SpareInspiration } from './battle-types';

const sources: Record<string, string> = {
  gm: 'od MG', musician: 'z pieśni', 'long-rest': 'po długim odpoczynku', 'inspiring-magic': 'z Inspiring Magic', 'understanding-of-death': 'z Understanding of Death',
};

// SRD 5.2.1: inspiration gained by someone who already has it goes to someone who
// lacks it, or is lost. Shown to the player, and to the GM for one who is away.
export function SpareInspiration({ name, spare, disabled, onDecide }: { name: string; spare: SpareInspiration; disabled: boolean; onDecide: (targetId: number | null) => Promise<unknown> | void }) {
  const [targetId, setTargetId] = useState('');
  const selected = spare.allies.find(ally => String(ally.id) === targetId) ?? spare.allies[0];
  return <form className="stack-form" aria-label={`Nadmiarowa inspiracja: ${name}`} onSubmit={event => { event.preventDefault(); void onDecide(selected.id); }}>
    <p role="status"><strong>Nadmiarowa inspiracja.</strong> {name} dostaje heroiczną inspirację {sources[spare.source] ?? ''}, a jedną już ma. Można ją oddać postaci, która jej nie ma. Inaczej przepadnie.</p>
    <label>Kto ją dostaje<select value={selected.id} onChange={event => setTargetId(event.target.value)}>{spare.allies.map(ally => <option key={ally.id} value={ally.id}>{ally.name}</option>)}</select></label>
    <button className="primary-button" disabled={disabled}>Oddaj inspirację</button>
    <button type="button" className="text-button" disabled={disabled} onClick={() => void onDecide(null)}>Zrezygnuj</button>
  </form>;
}

// Arcane Artist, right after casting an Illusion spell.
export function InspiringMagicForm({ magic, disabled, onChoose }: { magic: InspiringMagic; disabled: boolean; onChoose: (targetId: number) => Promise<unknown> | void }) {
  const [targetId, setTargetId] = useState(''), [confirmed, setConfirmed] = useState(false);
  const free = magic.allies.filter(ally => !ally.reason), selected = free.find(ally => String(ally.id) === targetId) ?? free[0];
  if (!selected) return null;
  return <form className="stack-form" aria-label="Inspiring Magic" onSubmit={event => { event.preventDefault(); void onChoose(selected.id); }}>
    <p role="status"><strong>Inspiring Magic.</strong> Po czarze Iluzji możesz dać heroiczną inspirację jednemu sojusznikowi. Raz na długi odpoczynek, teraz albo po następnym czarze Iluzji.</p>
    <label>Sojusznik<select value={selected.id} onChange={event => setTargetId(event.target.value)}>{free.map(ally => <option key={ally.id} value={ally.id}>{ally.name}{ally.inspired ? ' (ma już inspirację, odda nową)' : ''}</option>)}</select></label>
    <label className="battle-check"><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />Potwierdzono z MG: jest do 30 stóp i widzi rzucającego.</label>
    <button className="primary-button" disabled={disabled || !confirmed}>Daj inspirację</button>
  </form>;
}

// For the GM: a reward for the player, or a correction of a mistake.
export function InspirationControl({ name, available, spare, disabled, onAward, onPass }: { name: string; available: boolean; spare?: SpareInspiration | null; disabled: boolean;
  onAward: (available: boolean) => Promise<unknown> | void; onPass: (targetId: number | null) => Promise<unknown> | void }) {
  return <><p>Heroiczna inspiracja: {available ? 'dostępna' : 'brak'}. {!spare && <button type="button" className="text-button" disabled={disabled} aria-label={`Przyznaj heroiczną inspirację: ${name}`} onClick={() => void onAward(true)}>Przyznaj</button>}
    {available && <button type="button" className="text-button" disabled={disabled} aria-label={`Cofnij heroiczną inspirację: ${name}`} onClick={() => void onAward(false)}>Cofnij</button>}</p>
    {spare && <SpareInspiration name={name} spare={spare} disabled={disabled} onDecide={onPass} />}</>;
}

// Arcane Undertaker: an optional 1d4 added to a History or Medicine check.
export function KnowledgeDie({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return <label>Knowledge from the Dead: wynik 1k4 (opcjonalnie)<input type="number" inputMode="numeric" min={1} max={4} value={value} onChange={event => onChange(event.target.value)} /></label>;
}
