import { useState } from 'react';
import { api } from '../../api';
import { formatRationUnits, RATION_UNITS_PER_RATION } from '../../../shared/equipment.mjs';

type Recovery = {
  characterId: number;
  name: string;
  kind: 'arcaneRecovery' | 'naturalRecovery';
  limit: number;
  slots: { level: number; spent: number }[];
};

export type LongRestPlan = {
  rationsRequired: boolean;
  food: { id: number; name: string; characterName: string; quantity: number; quantityUnit?: string; rationUnits: number }[];
  requiredUnits: number;
  availableUnits: number;
  version: string;
  shortRestRecovery?: Recovery[];
  incomplete?: { characterId: number; name: string; missing: string[] }[];
};

type Participant = { characterId: number; name: string; stopped: boolean; rested: number; since: number; interruptions: number; required: number };
export type RestInProgress = { id: string; kind: 'short' | 'long'; step: number; participants: Participant[] };

const kindNames = { short: 'krótki odpoczynek', long: 'długi odpoczynek' };
const causes = {
  initiative: 'rzut na inicjatywę',
  spell: 'rzucenie czaru innego niż sztuczka',
  damage: 'otrzymanie obrażeń',
  exertion: 'godzina marszu lub innego wysiłku',
};
const duration = (minutes: number) => [Math.floor(minutes / 60) && `${Math.floor(minutes / 60)} godz.`, minutes % 60 && `${minutes % 60} min`].filter(Boolean).join(' ') || '0 min';

export function SpellRestControls({ gameId, plan, rest, hasCharacters, onChanged }: { gameId: number; plan: LongRestPlan; rest: RestInProgress | null; hasCharacters: boolean; onChanged?: () => Promise<void> }) {
  const [open, setOpen] = useState(Boolean(rest));
  const [minutes, setMinutes] = useState('1');
  const [draft, setDraft] = useState<{ version: string; amounts: Record<number, string> } | null>(null);
  const [recoveryDraft, setRecoveryDraft] = useState<Record<string, string>>({});
  const [interval, setInterval] = useState(false);
  const [restedMinutes, setRestedMinutes] = useState(''), [cause, setCause] = useState<keyof typeof causes>('initiative');
  const [staying, setStaying] = useState<number[]>([]);
  const [spared, setSpared] = useState<number[]>([]), [resting, setResting] = useState<number[]>([]);
  const [pending, setPending] = useState(false), [message, setMessage] = useState(''), [error, setError] = useState('');

  const active = rest?.participants.filter(entry => !entry.stopped) ?? [], stopped = rest?.participants.filter(entry => entry.stopped) ?? [];
  const interrupted = active.filter(entry => !spared.includes(entry.characterId));
  const resumed = stopped.filter(entry => !resting.includes(entry.characterId));
  const finishing = active.filter(entry => !staying.includes(entry.characterId));
  const elapsed = Number(restedMinutes || 0);
  // Who gets the benefits of a Short Rest from the decision being prepared.
  const rewarded = rest?.kind === 'long' ? interrupted.filter(entry => restedMinutes !== '' && entry.since + elapsed >= 60) : finishing;
  const remaining = Math.max(0, ...finishing.map(entry => entry.required - entry.rested));
  const longest = Math.max(0, ...active.map(entry => entry.required - entry.rested));
  // Who does not finish now does not eat now.
  const requiredUnits = plan.rationsRequired ? plan.requiredUnits - staying.filter(id => active.some(entry => entry.characterId === id)).length * RATION_UNITS_PER_RATION : 0;

  const amounts = draft?.version === plan.version ? draft.amounts : undefined;
  const selection = plan.food.map(item => ({ ...item, selected: Number(amounts?.[item.id] ?? 0) })).filter(item => item.selected !== 0);
  const validSelection = selection.every(item => Number.isInteger(item.selected) && item.selected > 0 && item.selected <= item.quantity);
  const selectedUnits = selection.reduce((total, item) => total + item.selected * item.rationUnits, 0);
  const fed = validSelection && selectedUnits >= requiredUnits;
  const recoveryChoices = (plan.shortRestRecovery ?? []).filter(recovery => rewarded.some(entry => entry.characterId === recovery.characterId)).map(recovery => {
    const slots = recovery.slots.map(slot => ({ ...slot, quantity: Number(recoveryDraft[`${recovery.characterId}-${slot.level}`] ?? 0) }));
    return { ...recovery, slots, cost: slots.reduce((sum, slot) => sum + slot.level * slot.quantity, 0) };
  });
  const validRecovery = recoveryChoices.every(choice => choice.cost <= choice.limit &&
    choice.slots.every(slot => Number.isInteger(slot.quantity) && slot.quantity >= 0 && slot.quantity <= slot.spent));
  const recovery = () => {
    const chosen = { arcaneRecovery: {} as Record<number, number[]>, naturalRecovery: {} as Record<number, number[]> };
    for (const choice of recoveryChoices) {
      const levels = choice.slots.flatMap(slot => Array<number>(slot.quantity).fill(slot.level));
      if (levels.length) chosen[choice.kind][choice.characterId] = levels;
    }
    return chosen;
  };

  async function send<T>(body: object, describe: (data: T) => string) {
    if (pending) return;
    setPending(true); setError(''); setMessage('');
    try {
      setMessage(describe(await api<T>(`/games/${gameId}/spell-rest`, body)));
      setRecoveryDraft({}); setDraft(null); setInterval(false); setRestedMinutes(''); setSpared([]); setResting([]); setStaying([]);
    } catch (e) { setError(e instanceof Error ? e.message : 'Nie udało się zapisać odpoczynku.'); }
    finally {
      await onChanged?.().catch(() => {});
      setPending(false);
    }
  }
  const decide = { restId: rest?.id, step: rest?.step };
  const start = (kind: 'short' | 'long') => send<{ started: number }>({ rest: 'start', kind, ...(kind === 'long' && { intervalConfirmed: interval }) },
    ({ started }) => `Rozpoczęto ${kindNames[kind]}. Odpoczywa ${started} postaci.`);
  const interrupt = () => send<{ interrupted: number; restored: number }>({ rest: 'interrupt', ...decide, minutes: elapsed, cause, characterIds: interrupted.map(entry => entry.characterId), ...(rewarded.length && rest?.kind === 'long' && recovery()) },
    data => `Przerwano odpoczynek: ${data.interrupted} postaci. ${rest?.kind === 'short' ? 'Przerwany krótki odpoczynek nic nie daje.' : data.restored ? `Korzyści krótkiego odpoczynku: ${data.restored} postaci.` : 'Odpoczynek trwał krócej niż godzinę, więc nic nie daje.'}`);
  const resume = () => send<{ resumed: number }>({ rest: 'resume', ...decide, characterIds: resumed.map(entry => entry.characterId) }, data => `Wznowiono długi odpoczynek: ${data.resumed} postaci.`);
  function abandon() {
    if (window.confirm('Porzucić odpoczynek? Nikt nie dostanie za niego dalszych korzyści.')) void send({ rest: 'abandon', ...decide }, () => 'Porzucono odpoczynek.');
  }
  function finish() {
    if (!rest) return;
    const long = rest.kind === 'long';
    const question = `Potwierdzasz ukończenie: ${kindNames[rest.kind]}? W świecie gry minie jeszcze ${duration(remaining)}. ${long
      ? `Postacie odzyskają PW i Kości Wytrzymałości oraz stracą tymczasowe PW.${plan.rationsRequired ? ` Wybrane jedzenie o wartości ${formatRationUnits(selectedUnits)} racji zostanie zużyte.` : ''}`
      : 'Gracze będą mogli wydać Kości Wytrzymałości na swoich kartach.'}${stopped.length && remaining ? ` Bez wznowienia nie skorzystają: ${stopped.map(entry => entry.name).join(', ')}.` : ''}`;
    if (!window.confirm(question)) return;
    void send<{ restored: number; consumedUnits?: number }>({ rest: 'finish', ...decide, characterIds: finishing.map(entry => entry.characterId), ...(long ? { version: plan.version, food: selection.map(item => ({ itemId: item.id, quantity: item.selected })) } : recovery()) },
      data => long ? `Zapisano długi odpoczynek dla ${data.restored} postaci.${data.consumedUnits !== undefined ? ` Zużyto ${formatRationUnits(data.consumedUnits)} racji.` : ''}`
        : `Zapisano krótki odpoczynek dla ${data.restored} postaci. Gracze mogą teraz wydać Kości Wytrzymałości na swoich kartach, do następnej walki lub przesunięcia czasu.`);
  }
  const toggle = (list: number[], id: number) => list.includes(id) ? list.filter(entry => entry !== id) : [...list, id];

  const recoveryFields = recoveryChoices.map(choice => <div key={choice.characterId}>
    <h3>{choice.name} · {choice.kind === 'arcaneRecovery' ? 'Arcane Recovery' : 'Natural Recovery'}</h3>
    <div className="battle-fields">{choice.slots.map(slot => {
      const key = `${choice.characterId}-${slot.level}`;
      return <label key={key}>Miejsca {slot.level}. kręgu
        <input type="number" aria-label={`${choice.name} · miejsca ${slot.level}. kręgu`} min={0} max={slot.spent} placeholder="0"
          value={recoveryDraft[key] ?? ''} onChange={e => setRecoveryDraft({ ...recoveryDraft, [key]: e.target.value })} />
      </label>;
    })}</div>
    <p>Suma kręgów {choice.cost} / {choice.limit}</p>
  </div>);
  const foodFields = <>
    {!plan.rationsRequired ? <p>Ta kampania nie wymaga racji. Zmienisz to w edycji gry.</p> : requiredUnits > 0 && <div>
      <p>Koszt {formatRationUnits(requiredUnits)} racji (po jednej na postać, która kończy odpoczynek). W plecakach jest {formatRationUnits(plan.availableUnits)} racji.</p>
      {plan.availableUnits < requiredUnits && <p role="status">Drużynie brakuje {formatRationUnits(requiredUnits - plan.availableUnits)} racji.</p>}
    </div>}
    {rest && plan.food.length > 0 && <>
      <ul className="rest-food-list">{plan.food.map(item => {
        const unit = item.quantityUnit ?? 'szt.';
        return <li key={item.id}>
          <label><span><strong>{item.name}</strong><small>{item.characterName} · {item.quantity} {unit} · {formatRationUnits(item.rationUnits)} racji/{unit}</small></span>
            <input type="number" min={0} max={item.quantity} step={1} placeholder="0"
              aria-label={`Ilość (${unit}) przedmiotu ${item.name} z plecaka postaci ${item.characterName}`}
              value={amounts?.[item.id] ?? ''}
              onChange={e => setDraft({ version: plan.version, amounts: { ...amounts, [item.id]: e.target.value } })} />
          </label>
        </li>;
      })}</ul>
      {draft && !amounts && <p role="status">Skład drużyny lub zapasy się zmieniły. Wybierz jedzenie ponownie.</p>}
      <p role="status">{validSelection ? `Wybrano ${formatRationUnits(selectedUnits)} z ${formatRationUnits(requiredUnits)} wymaganych racji.` : 'Podaj całkowite ilości w granicach zapasów.'}
        {validSelection && selectedUnits > requiredUnits && ' Cała wybrana ilość jedzenia zostanie zużyta.'}</p>
    </>}
  </>;

  return <details open={open || Boolean(rest)} onToggle={e => setOpen(e.currentTarget.open)}>
    <summary>Odpoczynek i upływ czasu</summary>
    {!!plan.incomplete?.length && <div role="note"><p>Niepełne karty. Odpoczynek odnowi zasoby tych postaci, ale brakujących wartości nie uzupełni:</p>
      <ul>{plan.incomplete.map(entry => <li key={entry.characterId}><strong>{entry.name}</strong>: {entry.missing.join(', ')}</li>)}</ul></div>}
    {!rest ? <>
      <form className="stack-form" onSubmit={e => { e.preventDefault(); void start('short'); }}>
        <fieldset disabled={pending}>
          <legend>Krótki odpoczynek</legend>
          <p>Trwa godzinę czasu gry. Po niej wybierz jego zakończenie.</p>
          <button className="primary-button" disabled={!hasCharacters}>Rozpocznij krótki odpoczynek</button>
        </fieldset>
      </form>
      <form className="stack-form" onSubmit={e => { e.preventDefault(); void start('long'); }}>
        <fieldset disabled={pending}>
          <legend>Długi odpoczynek</legend>
          <p>Trwa co najmniej 8 godzin czasu gry.</p>
          {foodFields}
          <label className="battle-check"><input type="checkbox" required checked={interval} onChange={e => setInterval(e.target.checked)} />Od zakończenia poprzedniego długiego odpoczynku minęło co najmniej 16 godzin.</label>
          <button className="primary-button" disabled={!hasCharacters}>Rozpocznij długi odpoczynek</button>
        </fieldset>
      </form>
    </> : <section aria-label="Trwający odpoczynek">
      <h3>Trwa {kindNames[rest.kind]}</h3>
      <ul>{rest.participants.map(entry => <li key={entry.characterId}><strong>{entry.name}</strong>: {entry.stopped ? 'przerwany' : 'odpoczywa'}, zaliczono {duration(entry.rested)} z {duration(entry.required)}
        {entry.interruptions > 0 && ` (przerwania: ${entry.interruptions}, każde wydłuża odpoczynek o godzinę)`}</li>)}</ul>
      {stopped.length > 0 && <form className="stack-form" onSubmit={e => { e.preventDefault(); void resume(); }}>
        <fieldset disabled={pending}>
          <legend>Wznowienie</legend>
          <p>Długi odpoczynek można wznowić od razu po przerwaniu, na przykład zaraz po walce.</p>
          {stopped.map(entry => <label className="battle-check" key={entry.characterId}><input type="checkbox" checked={!resting.includes(entry.characterId)} onChange={() => setResting(toggle(resting, entry.characterId))} />{entry.name}</label>)}
          <button className="primary-button" disabled={!resumed.length}>Wznów długi odpoczynek</button>
        </fieldset>
      </form>}
      {active.length > 0 && <>
        <form className="stack-form" onSubmit={e => { e.preventDefault(); finish(); }}>
          <fieldset disabled={pending}>
            <legend>Zakończenie</legend>
            {active.length > 1 && active.map(entry => <label className="battle-check" key={entry.characterId}><input type="checkbox" checked={!staying.includes(entry.characterId)} onChange={() => setStaying(toggle(staying, entry.characterId))} />{entry.name}</label>)}
            {rest.kind === 'long' ? foodFields : recoveryFields}
            <p>Do końca brakuje {duration(remaining)} czasu gry.</p>
            <button className="primary-button" disabled={!finishing.length || (rest.kind === 'long' ? !fed : !validRecovery)}>Zakończ {kindNames[rest.kind]}</button>
          </fieldset>
        </form>
        <details><summary>Przerwij odpoczynek</summary>
          <form className="stack-form" onSubmit={e => { e.preventDefault(); void interrupt(); }}>
            <fieldset disabled={pending}>
              <legend>Przerwanie</legend>
              <label>Przyczyna<select value={rest.kind === 'short' && cause === 'exertion' ? 'initiative' : cause} onChange={e => setCause(e.target.value as keyof typeof causes)}>
                {Object.entries(causes).filter(([id]) => rest.kind === 'long' || id !== 'exertion').map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
              <label>Minuty odpoczynku od {active.some(entry => entry.rested) ? 'ostatniej zmiany' : 'rozpoczęcia'} do przerwania{cause === 'exertion' && rest.kind === 'long' ? ', bez godziny wysiłku' : ''}
                <input required type="number" inputMode="numeric" min={0} max={longest} value={restedMinutes} onChange={e => setRestedMinutes(e.target.value)} /></label>
              {active.map(entry => <label className="battle-check" key={entry.characterId}><input type="checkbox" checked={!spared.includes(entry.characterId)} onChange={() => setSpared(toggle(spared, entry.characterId))} />{entry.name}</label>)}
              {restedMinutes !== '' && <p role="status">{rest.kind === 'short' ? 'Przerwany krótki odpoczynek nic nie daje i nie można go wznowić.'
                : rewarded.length ? `Korzyści krótkiego odpoczynku: ${rewarded.map(entry => entry.name).join(', ')}.` : 'Mniej niż godzina odpoczynku: bez korzyści.'}</p>}
              {rest.kind === 'long' && recoveryFields}
              <button className="primary-button" disabled={!interrupted.length || rest.kind === 'long' && !validRecovery}>Przerwij odpoczynek</button>
            </fieldset>
          </form>
        </details>
      </>}
      <button type="button" className="text-button" disabled={pending} onClick={abandon}>Porzuć odpoczynek</button>
    </section>}
    {message && <p role="status">{message}</p>}{error && <p role="alert" className="form-error">{error}</p>}
    {!rest && <form className="stack-form" onSubmit={e => { e.preventDefault(); void send({ rest: 'time', seconds: Number(minutes) * 60 }, () => `Upłynęło ${minutes} minut czasu gry. Zaktualizowano czas efektów.`); }}>
      <label>Upływ czasu gry poza walką (minuty)<input required type="number" min={1} max={525600} value={minutes} onChange={e => setMinutes(e.target.value)} /></label>
      <button disabled={pending}>Przesuń czas efektów</button>
    </form>}
  </details>;
}
