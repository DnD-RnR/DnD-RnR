import { RemoveEquipmentForm } from './RemoveEquipmentForm';
import { MemberStatistics } from './MemberStatistics';
import type { Character, InventoryItem, StatisticsSummary } from '../../api';
import { formatDice } from '../../lib/dice';
import { api } from '../../api';
import { useState } from 'react';
import { InspirationControl } from './InspirationPanels';
import type { SpareInspiration } from './battle-types';
import { ReductionControls, type Reduction } from './ReductionControls';
import { Card } from '../../components/ui/Card';
import { formatItemQuantity } from '../../../shared/equipment.mjs';

export type GameMember = { initiativeMode?: 'advantage' | 'disadvantage' | null; id: number; name: string; playerName: string; status: 'pending' | 'accepted' | 'declined'; participating?: boolean; knockedOut?: boolean; heroicInspiration?: boolean; companions?: { id: string; name: string; kind: string }[]; ambushDie?: number; spareInspiration?: SpareInspiration | null; reductions?: Reduction[]; resourceVersion?: number; statistics?: StatisticsSummary; character?: Character; items?: InventoryItem[] };

export function GameMemberCard({ member: m, gameId, pending, onRemoved, onKick }: {
  member: GameMember; gameId: number; pending: boolean; onRemoved: () => Promise<void>; onKick?: () => void;
}) {
  const [firstAid, setFirstAid] = useState('');
  const [saving, setSaving] = useState(false), [error, setError] = useState('');
  async function changeValues(body: object) {
    setSaving(true); setError('');
    try { await api(`/games/${gameId}/vitals`, { characterId: m.character!.id, version: m.resourceVersion, ...body }); }
    catch (e) { setError(e instanceof Error ? e.message : 'Nie udało się zapisać zmiany.'); }
    finally { await onRemoved().catch(() => {}); setSaving(false); }
  }
  return <Card title={m.name} eyebrow={`WŁAŚCICIEL: ${m.playerName}`} actions={m.participating && onKick ? <button className="text-button danger-button" disabled={pending} onClick={onKick} aria-label={`Wyrzuć ${m.name} z sesji`}>Wyrzuć</button> : undefined}>
    {!m.participating && <p>Poza sesją</p>}
    {m.character && <>
      <p className="gm-member-meta">{m.character.class.replace(/\s*\([^)]*\)/g, '')} · Poziom <strong>{m.character.level}</strong></p>
      {m.statistics && <MemberStatistics stats={m.statistics} />}
      <InspirationControl name={m.name} available={Boolean(m.heroicInspiration)} spare={m.spareInspiration} disabled={pending || saving} onAward={inspiration => changeValues({ inspiration })} onPass={passInspirationTo => changeValues({ passInspirationTo })} />
      {m.knockedOut && <form className="stack-form" onSubmit={event => { event.preventDefault(); void changeValues({ firstAidTotal: Number(firstAid) }); }}>
        <p role="status"><strong>Nieprzytomność po ogłuszeniu.</strong> Mija po krótkim odpoczynku, odzyskaniu PW albo udanej pierwszej pomocy (akcja, Medycyna ST 10).</p>
        <label>Wynik testu Medycyny z premią<input required type="number" min={-10} max={50} value={firstAid} onChange={event => setFirstAid(event.target.value)} /></label>
        <button className="primary-button" disabled={pending || saving}>Rozstrzygnij pierwszą pomoc</button>
      </form>}
      <ReductionControls name={m.name} reductions={m.reductions ?? []} disabled={pending || saving} onSubmit={changeValues} />
      {error && <p role="alert" className="form-error">{error}</p>}
      <details className="session-inventory"><summary>Postać i ekwipunek ({m.items?.length ?? 0})</summary>
        <p>{[m.character.species, m.character.subclass].filter(Boolean).join(' · ')}</p><p>Pochodzenie: {m.character.background || 'Do uzupełnienia'}</p>
        {m.items?.length ? <ul>{m.items.map(item => <li key={item.id}>
          <strong>{item.name}</strong> {formatItemQuantity(item)} · {item.equipped ? 'Założony' : 'Plecak'}
          <p>{item.quantityUnit !== 'kg' && `Waga: ${item.weight == null ? '—' : `${item.weight} lb`} · `}Wartość: {item.cost || '—'}</p>
          <p className="item-description">{formatDice(item.description)}</p>
          <RemoveEquipmentForm gameId={gameId} characterId={m.character!.id} characterName={m.name} item={item} disabled={pending} onRemoved={onRemoved} />
        </li>)}</ul> : <p>Brak przedmiotów.</p>}
      </details>
    </>}
  </Card>;
}
