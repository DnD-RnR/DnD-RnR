import { useState } from 'react';
import { Card } from '../../components/ui/Card';
import type { useBattle } from './LiveBattle';
import type { Combatant } from './battle-types';

type Controller = ReturnType<typeof useBattle>;
type Entry = Combatant & { label: string };

// Creatures with the same name are told apart by a number.
const labelled = (fighters: Combatant[]): Entry[] => fighters.map((f, index) => {
  const same = fighters.filter(other => other.name === f.name);
  return { ...f, label: same.length > 1 ? `${f.name} (${fighters.slice(0, index + 1).filter(other => other.name === f.name).length})` : f.name };
});

function OrderForm({ entries, disabled, submit, onSubmit }: { entries: Entry[]; disabled: boolean; submit: string; onSubmit: (order: string[]) => void }) {
  const [order, setOrder] = useState(entries);
  const [moved, setMoved] = useState('');
  // Side by side with monsters, characters keep the order chosen by the players.
  const mixed = order.some(f => !f.characterId);
  const fixed = (a?: Entry, b?: Entry) => !a || !b || mixed && Boolean(a.characterId && b.characterId);
  function swap(index: number) {
    const next = [...order];
    [next[index], next[index + 1]] = [next[index + 1], next[index]];
    setOrder(next);
    setMoved(`Kolejność: ${next.map(f => f.label).join(', ')}`);
  }
  return <>
    <ol className="initiative-order">{order.map((f, index) => <li key={f.id}>
      <span>{f.label}</span>
      <button type="button" className="text-button" aria-label={`${f.label}: wcześniej`} disabled={disabled || fixed(order[index - 1], f)} onClick={() => swap(index - 1)}>↑</button>
      <button type="button" className="text-button" aria-label={`${f.label}: później`} disabled={disabled || fixed(f, order[index + 1])} onClick={() => swap(index)}>↓</button>
    </li>)}</ol>
    <p className="visually-hidden" role="status">{moved}</p>
    <button type="button" className="primary-button" disabled={disabled} onClick={() => onSubmit(order.map(f => f.id))}>{submit}</button>
  </>;
}

// Between the initiative rolls and the first turn, only when someone is tied.
export function InitiativeOrder({ controller }: { controller: Controller }) {
  const { response, error, pending, mutate } = controller;
  const { battle, gm, controlledIds } = response!, ties = battle!.initiativeTies ?? [];
  const save = (initiative: number, decision: 'players' | 'gm') => (order: string[]) => void mutate('act', { kind: 'initiative-order', initiative, decision, order });
  const keyOf = (fighters: Combatant[]) => fighters.map(f => f.id).join();
  return <section aria-label="Remis inicjatywy">
    <header className="page-heading"><p className="eyebrow">WSPÓLNA WALKA</p><h1>Remis inicjatywy</h1><p>Pierwsza tura zacznie się po ustaleniu kolejności. Będzie obowiązywać przez całą walkę.</p></header>
    {error && <p role="alert" className="form-error">{error}</p>}
    {gm && <div className="battle-toolbar"><button className="text-button danger-button" disabled={pending} onClick={() => { if (window.confirm('Zakończyć walkę przed pierwszą turą?')) void mutate('end'); }}>Zakończ walkę</button></div>}
    {ties.map(tie => {
      const tied = labelled(battle!.fighters.filter(f => f.initiative === tie.initiative));
      const characters = tied.filter(f => f.characterId);
      const mine = characters.some(f => controlledIds.includes(f.id));
      return <div key={tie.initiative} className="initiative-tie">
        {tie.players && <Card title={`Postacie z inicjatywą ${tie.initiative}`}>
          {gm || mine ? <>
            <p>{gm ? 'Kolejność tych postaci ustalają gracze. Możesz ją zapisać w ich imieniu.' : 'Ustalcie wspólnie, kto działa wcześniej. Kolejność zapisuje jedna osoba.'}</p>
            <OrderForm key={keyOf(characters)} entries={characters} disabled={pending} submit={gm ? 'Zapisz kolejność graczy' : 'Zapisz naszą kolejność'} onSubmit={save(tie.initiative, 'players')} />
          </> : <p role="status">Gracze ustalają kolejność: {characters.map(f => f.label).join(', ')}.</p>}
        </Card>}
        {tie.gm && <Card title={`Potwory z inicjatywą ${tie.initiative}`}>
          <p>{characters.length ? 'Ustal, kiedy działają potwory względem siebie i postaci. Kolejność samych postaci należy do graczy.' : 'Ustal kolejność potworów.'}</p>
          <OrderForm key={keyOf(tied)} entries={tied} disabled={pending} submit="Zapisz kolejność potworów" onSubmit={save(tie.initiative, 'gm')} />
        </Card>}
      </div>;
    })}
    {!ties.length && <p role="status">MG ustala kolejność przy remisie.</p>}
  </section>;
}
