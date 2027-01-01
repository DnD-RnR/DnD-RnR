import { useState } from 'react';
import type { useBattle } from './LiveBattle';
import type { Combatant } from './battle-types';
import { spellPayments } from './CombatSpellForms';

type Controller = ReturnType<typeof useBattle>;
const triggers = [['enter-reach', 'Przeciwnik wchodzi w mój zasięg'], ['attack-ally', 'Przeciwnik atakuje sojusznika'], ['casting', 'Przeciwnik zaczyna rzucać czar'], ['cast', 'Przeciwnik kończy rzucać czar'], ['appears', 'Pojawia się przeciwnik'], ['opens', 'Otwierają się drzwi']] as const;

// When exactly the reaction comes: right after its trigger has finished.
const moments: Record<string, string> = {
  'enter-reach': 'Reagujesz po tym odcinku ruchu, którym przeciwnik wszedł w zasięg.', 'attack-ally': 'Reagujesz po jednym ataku razem z obrażeniami, przed następnym atakiem z Multiattack.',
  casting: 'Reagujesz, zanim czar zadziała, tak jak przy Counterspell.', cast: 'Reagujesz po rozliczeniu całego czaru. Przerwany czar się nie liczy.',
};
export function ReadyForm({ controller, actor }: { controller: Controller; actor: Combatant }) {
  const [trigger, setTrigger] = useState('enter-reach'), [own, setOwn] = useState(''), [response, setResponse] = useState('attack');
  const [readyAction, setReadyAction] = useState('dodge'), [description, setDescription] = useState(''), [spellId, setSpellId] = useState(''), [payment, setPayment] = useState('');
  const c = actor.spellcasting, spells = !actor.rage && !actor.wildShape && !actor.form ? c?.spells.filter(spell => spell.action === 'action' && !spell.ritualOnly) ?? [] : [];
  const spell = spells.find(entry => entry.id === spellId) ?? spells[0], payments = c ? spellPayments(c, spell) : [];
  const paid = payments.some(entry => entry.key === payment) ? payment : payments[0]?.key ?? '', [source, level] = paid.split(':');
  return <form className="stack-form" onSubmit={e => { e.preventDefault(); void controller.mutate('act', { kind: 'ready', trigger: trigger === 'own' ? own : trigger, response,
    ...(response === 'action' && { readyAction, description }), ...(response === 'spell' && { spellId: spell?.id, source, level: Number(level) }) }); }}>
    <p>Przygotowujesz działanie na wybrany moment. Wykonasz je reakcją, najpóźniej przed początkiem swojej następnej tury. Wyzwalacz musi być czymś, co postać może zauważyć.</p>
    <label>Wyzwalacz<select value={trigger} onChange={e => setTrigger(e.target.value)}>{triggers.map(([id, name]) => <option key={id} value={id}>{name}</option>)}<option value="own">Inny, opiszę go</option></select></label>
    <p>{trigger === 'own' || trigger === 'opens' ? 'O tym wyzwalaczu powie aplikacji MG.' : `Ten wyzwalacz aplikacja rozpozna sama. MG potwierdzi tylko to, czego nie wie.${moments[trigger] ? ` ${moments[trigger]}` : ''}`}</p>
    {trigger === 'own' && <label>Kiedy zareagujesz<input required maxLength={200} value={own} onChange={e => setOwn(e.target.value)} /></label>}
    <label>Reakcja<select value={response} onChange={e => setResponse(e.target.value)}><option value="attack">Jeden atak</option><option value="move">Ruch do pełnej szybkości</option>{spells.length > 0 && <option value="spell">Czar (koncentracja do uwolnienia)</option>}<option value="action">Inna akcja</option></select></label>
    {response === 'spell' && <><p>Czar rzucasz teraz i płacisz za niego od razu. Przepada razem z koncentracją albo gdy nie zareagujesz.</p>
      <label>Czar<select value={spell?.id} onChange={e => { setSpellId(e.target.value); setPayment(''); }}>{spells.map(entry => <option key={entry.id} value={entry.id}>{entry.name}</option>)}</select></label>
      {payments.length ? <label>Zasób<select value={paid} onChange={e => setPayment(e.target.value)}>{payments.map(entry => <option key={entry.key} value={entry.key}>{entry.label}</option>)}</select></label> : <p>Brak wolnego miejsca na ten czar.</p>}</>}
    {response === 'action' && <><label>Akcja<select value={readyAction} onChange={e => setReadyAction(e.target.value)}><option value="dodge">Unik (Dodge)</option><option value="disengage">Wycofanie (Disengage)</option><option value="help">Pomoc (Help)</option><option value="other">Inna, rozstrzyga MG</option></select></label>
      <label>Opis{readyAction === 'other' ? '' : ' (opcjonalnie)'}<input required={readyAction === 'other'} maxLength={300} value={description} onChange={e => setDescription(e.target.value)} /></label></>}
    <button className="primary-button" disabled={controller.pending || response === 'spell' && !paid}>Przygotuj działanie</button>
  </form>;
}

// Shown only while somebody has a prepared action. What the application notices by
// itself needs no report; the button is for what has happened at the table.
export function ReadyTriggers({ controller }: { controller: Controller }) {
  const { battle: b, gm, controlledIds } = controller.response!;
  if (b!.pending) return null;
  return <>{b!.fighters.filter(f => f.ready && !f.reaction && (gm || controlledIds.includes(f.id))).map(f => {
    const noticed = ['enter-reach', 'attack-ally', 'casting', 'cast', 'appears'].includes(f.ready!.triggerId ?? '');
    return <div className="battle-toolbar" key={f.id}>
      <p><strong>{f.name}</strong> czeka (Ready): {f.ready!.trigger}{noticed && <small> Aplikacja sama rozpozna to w walce.</small>}</p>
      <button type="button" className="text-button" disabled={controller.pending} onClick={() => void controller.mutate('act', { kind: 'ready-trigger', actorId: f.id })}>{noticed ? gm ? 'Nastąpił poza aplikacją' : 'Zgłoś MG, że nastąpił poza aplikacją' : gm ? 'Wyzwalacz nastąpił' : 'Zgłoś MG, że nastąpił'}</button>
    </div>;
  })}</>;
}
