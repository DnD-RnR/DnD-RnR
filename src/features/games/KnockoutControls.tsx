import { RollDice, rollsLater } from './DeclaredRoll';
import { useState } from 'react';
import { KnowledgeDie } from './InspirationPanels';
import type { useBattle } from './LiveBattle';

export function KnockOutChoice({ value, onChange, meleeOnly }: { value: boolean; meleeOnly?: boolean; onChange: (value: boolean) => void }) {
  return <label className="battle-check"><input type="checkbox" checked={value} onChange={event => onChange(event.target.checked)} />Ogłusz zamiast zabić (jeśli cel spadłby do 0 PW, zostanie nieprzytomny).{meleeOnly && ' Tylko atak wręcz.'}</label>;
}

export function FirstAidForm({ controller }: { controller: ReturnType<typeof useBattle> }) {
  const response = controller.response!, b = response.battle!, actor = b.fighters[b.turn];
  const [targetId, setTargetId] = useState(''), [roll, setRoll] = useState(''), [roll2, setRoll2] = useState('');
  const [knowledge, setKnowledge] = useState('');
  const [advantage, setAdvantage] = useState(false), [disadvantage, setDisadvantage] = useState(false);
  const later = Boolean(actor.characterId) && rollsLater(b, actor, 'check');
  const targets = b.fighters.filter(f => f.id !== actor.id && (f.knockedOut || f.characterId && f.hp === 0 && f.deathFailures < 3 && f.deathSuccesses < 3));
  const selected = targets.some(f => f.id === targetId) ? targetId : targets[0]?.id;
  if (!targets.length || actor.action || !response.controlledIds.includes(actor.id) || actor.hp <= 0 || actor.knockedOut) return null;
  return <details><summary>Pierwsza pomoc</summary>
    <form className="stack-form" onSubmit={event => {
      event.preventDefault();
      void controller.mutate('act', { kind: 'first-aid', targetId: selected, ...(actor.characterId
        ? { rollLater: later, roll: Number(roll), ...(roll2 && { roll2: Number(roll2) }), ...(knowledge && { knowledgeRoll: Number(knowledge) }), advantage, disadvantage } : { total: Number(roll) }) });
    }}>
      <p>Akcja i test Mądrości (Medycyna) o ST 10. Sukces budzi ogłuszonego, a umierającego stabilizuje: nie rzuca już przeciw śmierci. MG potwierdza, że jest w zasięgu.</p>
      <label>Cel<select value={selected} onChange={event => setTargetId(event.target.value)}>{targets.map(f => <option key={f.id} value={f.id}>{f.name}{f.knockedOut ? ' (ogłuszenie)' : ' (0 PW)'}</option>)}</select></label>
      {actor.characterId ? <>
        <RollDice later={later}><label>k20 bez premii<input required type="number" inputMode="numeric" min={1} max={20} value={roll} onChange={event => setRoll(event.target.value)} /></label></RollDice>
        <label className="battle-check"><input type="checkbox" checked={advantage} onChange={event => setAdvantage(event.target.checked)} />Ułatwienie</label>
        <label className="battle-check"><input type="checkbox" checked={disadvantage} onChange={event => setDisadvantage(event.target.checked)} />Utrudnienie</label>
        {!later && <label>Drugi k20 (przy ułatwieniu lub utrudnieniu)<input type="number" inputMode="numeric" min={1} max={20} value={roll2} onChange={event => setRoll2(event.target.value)} /></label>}
        {!later && actor.spellcasting?.knowledgeFromTheDead && <KnowledgeDie value={knowledge} onChange={setKnowledge} />}
      </> : <label>Wynik testu z premią<input required type="number" min={-10} max={50} value={roll} onChange={event => setRoll(event.target.value)} /></label>}
      <button className="primary-button" disabled={controller.pending || Boolean(b.pending)}>Udziel pierwszej pomocy</button>
    </form>
  </details>;
}
