import { useState } from 'react';
import index from '../../../shared/spell-index.json';
import { spellById } from '../../../shared/spellcasting.mjs';
import type { useBattle } from './LiveBattle';
import { CreatureChecks } from './MovementForms';
type Controller = ReturnType<typeof useBattle>;
const monsterSpells = index.spells.filter(spell => spell.id !== 'counterspell');
const monsterSpellsWithoutReactions = monsterSpells.filter(spell => !spellById.get(spell.id)?.castingTime.startsWith('Reaction'));

// The GM announces a spell of a monster before its effects, so that others can
// answer it. Counterspell of a monster is offered by the reaction window.
function MonsterSpellForm({ controller, actorId }: { controller: Controller; actorId: string }) {
  const [spellId, setSpellId] = useState('fireball'), [level, setLevel] = useState('3'), [slot, setSlot] = useState('action');
  const [usesSlot, setUsesSlot] = useState(false), [confirmed, setConfirmed] = useState(false);
  const [withoutComponents, setWithoutComponents] = useState(false), [targetIds, setTargetIds] = useState<string[]>([]);
  const b = controller.response!.battle!;
  const spells = b.reactionsEnabled ? monsterSpells : monsterSpellsWithoutReactions;
  return <form className="stack-form" onSubmit={e => { e.preventDefault(); void controller.mutate('act', { kind: 'monster-cast', actorId, spellId, slot, level: Number(level), usesSlot, withoutComponents, targetIds, confirmedResources: confirmed }); }}>
    <><label>Czar potwora<select value={spellId} onChange={e => { setSpellId(e.target.value); setLevel(String(spells.find(s => s.id === e.target.value)?.level ?? 0)); }}>{spells.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
      <label>Czas rzucania<select value={slot} onChange={e => setSlot(e.target.value)}><option value="action">Akcja</option><option value="bonus">Akcja bonusowa</option>{b.reactionsEnabled && <option value="reaction">Reakcja — MG potwierdza wyzwalacz</option>}</select></label></>
    <label>Krąg rzucenia<input required type="number" min={0} max={9} value={level} onChange={e => setLevel(e.target.value)} /></label>
    <label><input type="checkbox" checked={usesSlot} onChange={e => setUsesSlot(e.target.checked)} />Potwór wydaje miejsce na czar (MG prowadzi jego pulę); bez zaznaczenia korzysta z użycia zdolności</label>
    {b.reactionsEnabled && <label><input type="checkbox" checked={withoutComponents} onChange={e => setWithoutComponents(e.target.checked)} />Opis zdolności potwora usuwa wszystkie komponenty — MG potwierdza; taki czar nie wyzwala Counterspell</label>}
    <CreatureChecks legend="Cele czaru (dla reakcji, które chronią przed czarem)" creatures={b.fighters.filter(f => f.id !== actorId && !(f.deathFailures >= 3))} chosen={targetIds} onChange={setTargetIds} />
    <label><input required type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />MG potwierdza dostępność czaru i zasobów, komponenty, zasięg oraz widoczność.</label>
    <button disabled={controller.pending}>Zadeklaruj czar przed efektami</button>
  </form>;
}

export function MonsterCastingControls({ controller }: { controller: Controller }) {
  const [dc, setDC] = useState('14'), [actorId, setActorId] = useState('');
  const r = controller.response!, b = r.battle!, current = b.fighters[b.turn];
  if (!r.gm || b.pending) return null;
  const monsters = b.fighters.filter(f => !f.characterId);
  return <>{!current.characterId && <details><summary>Czar potwora</summary><MonsterSpellForm key={current.id} controller={controller} actorId={current.id} /></details>}
    {b.reactionsEnabled && monsters.length > 0 && <details><summary>Counterspell potworów — dostępność ustala MG</summary><form className="stack-form" onSubmit={e => { e.preventDefault(); void controller.mutate('act', { kind: 'monster-counterspell-config', actorId, dc: Number(dc) }); }}>
      <label>Potwór<select required value={actorId} onChange={e => setActorId(e.target.value)}><option value="">Wybierz</option>{monsters.map(f => <option key={f.id} value={f.id}>{f.name}{f.counterspellDC ? ` — ST ${f.counterspellDC}` : ''}</option>)}</select></label>
      <label>ST Counterspell<input required type="number" min={1} max={40} value={dc} onChange={e => setDC(e.target.value)} /></label>
      <button disabled={controller.pending}>Włącz dostępność Counterspell</button><button type="button" disabled={controller.pending || !actorId} onClick={() => void controller.mutate('act', { kind: 'monster-counterspell-config', actorId, dc: null })}>Wyłącz dostępność</button>
    </form></details>}</>;
}
