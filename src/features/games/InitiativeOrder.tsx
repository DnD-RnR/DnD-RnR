import { useState } from 'react';
import { Card } from '../../components/ui/Card';
import { isIncapacitated } from '../../../shared/conditions.mjs';
import type { useBattle } from './LiveBattle';
import type { Combatant, InitiativeSwap } from './battle-types';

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

// The Alert feat: one player offers a swap, the player of the ally agrees or not.
function SwapForm({ offer, controller }: { offer: InitiativeSwap; controller: Controller }) {
  const { response, pending, mutate } = controller;
  const { battle, gm, controlledIds } = response!;
  const actor = battle!.fighters.find(f => f.id === offer.actorId)!, target = battle!.fighters.find(f => f.id === offer.targetId);
  const allies = battle!.fighters.filter(f => f.characterId && f.id !== actor.id && f.initiative !== actor.initiative && f.deathFailures < 3 && !isIncapacitated(f));
  const [chosen, setChosen] = useState('');
  const choice = allies.some(f => f.id === chosen) ? chosen : allies[0]?.id ?? '';
  const mine = gm || controlledIds.includes(actor.id), answers = target && (gm || controlledIds.includes(target.id));
  const decide = (decision: string, targetId?: string) => void mutate('act', { kind: 'initiative-swap', decision, actorId: actor.id, targetId });
  return <Card title={`Alert: ${actor.name}`}>
    {target ? <p role="status">{actor.name} ({actor.initiative}) chce zamienić się inicjatywą z {target.name} ({target.initiative}).{!answers && ` Odpowiada gracz postaci ${target.name}.`}</p>
      : <p>{mine ? `${actor.name} ma inicjatywę ${actor.initiative}. Można ją zamienić z jednym chętnym sojusznikiem.` : `${actor.name} decyduje o zamianie inicjatywy.`}</p>}
    {gm && <p>Decydują gracze. Możesz zapisać ich odpowiedzi.</p>}
    {answers && <div className="battle-toolbar">
      <button type="button" className="primary-button" disabled={pending} onClick={() => decide('accept')}>{gm ? 'Zapisz zgodę' : 'Zgadzam się'}</button>
      <button type="button" className="text-button" disabled={pending} onClick={() => decide('refuse')}>{gm ? 'Zapisz odmowę' : 'Odmawiam'}</button>
    </div>}
    {mine && !target && allies.length > 0 && <div className="stack-form"><label>Sojusznik
      <select value={choice} onChange={event => setChosen(event.target.value)}>{allies.map(f => <option key={f.id} value={f.id}>{f.name} · inicjatywa {f.initiative}</option>)}</select>
    </label></div>}
    {mine && <div className="battle-toolbar initiative-swap">
      {!target && allies.length > 0 && <button type="button" className="primary-button" disabled={pending} onClick={() => decide('propose', choice)}>Zaproponuj zamianę</button>}
      <button type="button" className="text-button" disabled={pending} onClick={() => decide('decline')}>{target ? 'Wycofaj propozycję i zostań przy swojej' : 'Nie zamieniam'}</button>
    </div>}
  </Card>;
}

// Between the initiative rolls and the first turn: swaps, then ties.
export function InitiativeOrder({ controller }: { controller: Controller }) {
  const { response, error, pending, mutate } = controller;
  const { battle, gm, controlledIds } = response!, ties = battle!.initiativeTies ?? [], swaps = battle!.initiativeSwaps ?? [];
  const title = swaps.length ? 'Zamiana inicjatywy' : 'Remis inicjatywy';
  const save = (initiative: number, decision: 'players' | 'gm') => (order: string[]) => void mutate('act', { kind: 'initiative-order', initiative, decision, order });
  const keyOf = (fighters: Combatant[]) => fighters.map(f => f.id).join();
  return <section aria-label={title}>
    <header className="page-heading"><p className="eyebrow">WSPÓLNA WALKA</p><h1>{title}</h1><p>{swaps.length ? 'Kolejność tur poznacie, gdy wszyscy z atutem Alert zdecydują.' : 'Pierwsza tura zacznie się po ustaleniu kolejności. Będzie obowiązywać przez całą walkę.'}</p></header>
    {error && <p role="alert" className="form-error">{error}</p>}
    {gm && <div className="battle-toolbar"><button className="text-button danger-button" disabled={pending} onClick={() => { if (window.confirm('Zakończyć walkę przed pierwszą turą?')) void mutate('end'); }}>Zakończ walkę</button></div>}
    {swaps.map(offer => <SwapForm key={offer.actorId} offer={offer} controller={controller} />)}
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
    {!ties.length && !swaps.length && <p role="status">MG ustala kolejność przy remisie.</p>}
  </section>;
}
