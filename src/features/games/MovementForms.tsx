import { useState } from 'react';
import type { useBattle } from './LiveBattle';
import type { Combat, Combatant, MovementMode, MoveQuestion } from './battle-types';
import { conditionSourcesOf, conditionSpeedZero, hasCondition } from '../../../shared/conditions.mjs';

type Controller = ReturnType<typeof useBattle>;
export const movementNames: Record<MovementMode, string> = { walk: 'Chód', fly: 'Lot', climb: 'Wspinaczka', swim: 'Pływanie' };
const modes = Object.keys(movementNames) as MovementMode[];
// Feet available in this turn in every way of moving, with every Dash.
export function movementBudgets(actor: Combatant): Record<MovementMode, number> {
  return {
    walk: actor.speed + actor.extraMove,
    fly: actor.flySpeed ? actor.flySpeed + (actor.extraFlyMove ?? 0) : 0,
    climb: actor.climbSpeed ? actor.climbSpeed + (actor.extraClimbMove ?? 0) : 0,
    swim: actor.swimSpeed ? actor.swimSpeed + actor.extraMove : 0,
  };
}

type Stretch = { feet: number; terrainFeet: number; movementMode: MovementMode; confirmedGrounded: boolean; draggedIds: string[]; confirmedDragExempt: boolean };
const still = (movementMode: MovementMode): Stretch => ({ feet: 0, terrainFeet: 0, movementMode, confirmedGrounded: false, draggedIds: [], confirmedDragExempt: false });
// Crawling, dragging and Difficult Terrain each add their feet, as on the server.
export const stretchCost = (actor: Combatant, { feet, terrainFeet, draggedIds, confirmedDragExempt }: Stretch) =>
  feet * (1 + (hasCondition(actor, 'prone') ? 1 : 0) + (draggedIds.length && !confirmedDragExempt ? 1 : 0)) + terrainFeet;

export function MovementCounter({ label, used, limits }: { label: string; used: number; limits: Partial<Record<MovementMode, number>> }) {
  const available = modes.filter(mode => (limits[mode] ?? 0) > 0), most = Math.max(0, ...available.map(mode => limits[mode]!));
  return <div className="movement-counter">
    <p><strong>{label}:</strong> wykorzystano {used} stóp</p>
    <progress aria-label={`${label}: wykorzystane stopy`} value={Math.min(used, most)} max={most || 1} />
    <dl className="gm-vitals">{available.map(mode => <div key={mode}><dt>{movementNames[mode]}, zostało</dt><dd>{Math.max(0, limits[mode]! - used)} / {limits[mode]}</dd></div>)}</dl>
    {!available.length && <p>Szybkość wynosi 0.</p>}
  </div>;
}

function StretchFields({ b, actor, limits, used, value, onChange }: { b: Combat; actor: Combatant; limits: Partial<Record<MovementMode, number>>; used: number; value: Stretch; onChange: (value: Stretch) => void }) {
  const set = (change: Partial<Stretch>) => onChange({ ...value, ...change });
  const held = b.fighters.filter(f => conditionSourcesOf(f, 'grappled').some(entry => entry.sourceId === actor.id));
  const left = (limits[value.movementMode] ?? 0) - used, cost = stretchCost(actor, value), after = left - cost;
  const available = modes.filter(mode => (limits[mode] ?? 0) > 0);
  return <>
    {available.length > 1 && <label>Sposób poruszania się<select value={value.movementMode} onChange={e => set({ movementMode: e.target.value as MovementMode })}>{available.map(mode => <option key={mode} value={mode}>{movementNames[mode]} ({limits[mode]} stóp)</option>)}</select></label>}
    <label>Długość ruchu w stopach<input required type="number" inputMode="numeric" min={1} max={999} value={value.feet || ''} onChange={e => set({ feet: Number(e.target.value), terrainFeet: Math.min(value.terrainFeet, Number(e.target.value)) })} /></label>
    <div className="battle-toolbar movement-steps" role="group" aria-label="Dodaj do długości ruchu">
      {[5, 10, 15].map(feet => <button type="button" className="text-button" key={feet} disabled={stretchCost(actor, { ...value, feet: value.feet + feet }) > left} onClick={() => set({ feet: value.feet + feet })}>+{feet} stóp</button>)}
      <button type="button" className="text-button" disabled={!value.feet} onClick={() => onChange(still(value.movementMode))}>Wyczyść</button>
    </div>
    <label>W tym trudny teren (stopy, ustala MG)<input type="number" inputMode="numeric" min={0} max={value.feet} value={value.terrainFeet || ''} placeholder="0" onChange={e => set({ terrainFeet: Number(e.target.value) })} /></label>
    {held.map(f => <label className="battle-check" key={f.id}><input type="checkbox" checked={value.draggedIds.includes(f.id)} onChange={e => set({ draggedIds: e.target.checked ? [...value.draggedIds, f.id] : value.draggedIds.filter(id => id !== f.id) })} />Przeciągnij: {f.name} (każda stopa kosztuje dodatkową)</label>)}
    {value.draggedIds.length > 0 && <label className="battle-check"><input type="checkbox" checked={value.confirmedDragExempt} onChange={e => set({ confirmedDragExempt: e.target.checked })} />MG potwierdza: przeciągany jest Tiny albo co najmniej dwa rozmiary mniejszy, bez dodatkowego kosztu.</label>}
    {actor.aloft && value.movementMode !== 'fly' && <label className="battle-check"><input type="checkbox" required checked={value.confirmedGrounded} onChange={e => set({ confirmedGrounded: e.target.checked })} />MG potwierdza lądowanie przed ruchem po ziemi.</label>}
    {hasCondition(actor, 'prone') && <p>Prone: czołganie, każda stopa kosztuje dodatkową. Możesz też najpierw wstać.</p>}
    <p role="status">{value.feet > 0 ? after >= 0 ? `Koszt ${cost} stóp, zostanie ${after}.` : `Za mało ruchu: koszt ${cost} stóp, dostępne ${Math.max(0, left)}.` : 'Podaj długość ruchu.'}</p>
  </>;
}
const fits = (actor: Combatant, limits: Partial<Record<MovementMode, number>>, used: number, value: Stretch) =>
  value.feet > 0 && stretchCost(actor, value) <= (limits[value.movementMode] ?? 0) - used;
const bestMode = (actor: Combatant, limits: Partial<Record<MovementMode, number>>): MovementMode => actor.aloft && limits.fly ? 'fly' : limits.walk ? 'walk' : modes.find(mode => limits[mode]) ?? 'walk';

// The ordinary move of a turn.
export function MoveForm({ controller }: { controller: Controller }) {
  const b = controller.response!.battle!, actor = b.fighters[b.turn], limits = movementBudgets(actor);
  const [value, setValue] = useState(() => still(bestMode(actor, limits)));
  const [confirmedFearSafe, setConfirmedFearSafe] = useState(false);
  const [leaves, setLeaves] = useState<string[]>([]), [enters, setEnters] = useState<string[]>([]);
  const frightened = conditionSourcesOf(actor, 'frightened').length > 0;
  const others = b.fighters.filter(f => f.id !== actor.id && (f.hidden || f.hp > 0));
  const ready = others.filter(f => f.ready?.triggerId === 'enter-reach' && !f.reaction).map(f => f.name);
  return <>
    <MovementCounter label="Ruch w tej turze" used={actor.moved} limits={limits} />
    <div className="battle-toolbar">
      {!actor.action && <button type="button" className="text-button" disabled={controller.pending || conditionSpeedZero(actor)} onClick={() => void controller.mutate('act', { kind: 'dash' })}>Zryw (Dash): akcja, +{actor.speed} stóp</button>}
      {hasCondition(actor, 'prone') && <button type="button" className="text-button" disabled={controller.pending || conditionSpeedZero(actor) || actor.speed === 0 || actor.moved + Math.floor(actor.speed / 2) > limits.walk} onClick={() => void controller.mutate('act', { kind: 'stand-up' })}>Wstań: {Math.floor(actor.speed / 2)} stóp</button>}
    </div>
    <form className="stack-form" onSubmit={async e => {
      e.preventDefault();
      if (await controller.mutate('act', { kind: 'move', ...value, confirmedFearSafe, ...(b.reactionsEnabled && { leaves, enters }) })) {
        setValue(still(value.movementMode)); setLeaves([]); setEnters([]); setConfirmedFearSafe(false);
      }
    }}>
      <StretchFields b={b} actor={actor} limits={limits} used={actor.moved} value={value} onChange={setValue} />
      {frightened && <label className="battle-check"><input type="checkbox" required checked={confirmedFearSafe} onChange={e => setConfirmedFearSafe(e.target.checked)} />MG potwierdza: ruch nie zbliża do żadnego źródła Frightened.</label>}
      {b.reactionsEnabled && others.length > 0 && <details open={controller.response!.gm && ready.length > 0 || undefined}><summary>Czyj zasięg opuszczasz albo w czyj wchodzisz?</summary>
        <p>Zaznacz tylko istoty, które mogą na to zareagować. Atak okazyjny następuje, zanim opuścisz zasięg.{actor.disengaged && ' Po Wycofaniu opuszczenie zasięgu nie wywołuje ataków okazyjnych.'}</p>
        <CreatureChecks legend="Opuszczany zasięg" creatures={others} chosen={leaves} onChange={setLeaves} />
        <p>Gdy wchodzisz w zasięg w połowie drogi, podziel ruch na dwa odcinki. Reakcja następuje zaraz po odcinku, który kończy się w zasięgu.</p>
        {controller.response!.gm && ready.length > 0 && <p>Na wejście w zasięg czeka (Ready): {ready.join(', ')}.</p>}
        <CreatureChecks legend="Wejście w zasięg" creatures={others} chosen={enters} onChange={setEnters} />
      </details>}
      <button className="primary-button" disabled={controller.pending || !fits(actor, limits, actor.moved, value)}>Wykonaj ruch</button>
    </form>
  </>;
}

// A move that a reaction or another effect gives, in one or several stretches.
export function SpecialMoveForm({ b, actor, question, pending, onAnswer }: { b: Combat; actor: Combatant; question: MoveQuestion & { title: string; detail?: string; pass?: boolean }; pending: boolean; onAnswer: (answer: Record<string, unknown>) => void }) {
  const [value, setValue] = useState(() => still(bestMode(actor, question.limits)));
  return <>
    <MovementCounter label="Ruch specjalny" used={question.used} limits={question.limits} />
    <p>Ten ruch nie zużywa zwykłego ruchu w turze. Możesz iść etapami.{question.required && ' Trwa, dopóki MG nie uzna drogi za zamkniętą.'}</p>
    <form className="stack-form" onSubmit={e => { e.preventDefault(); onAnswer({ action: value }); }}>
      <StretchFields b={b} actor={actor} limits={question.limits} used={question.used} value={value} onChange={setValue} />
      <div className="battle-toolbar"><button className="primary-button" disabled={pending || !fits(actor, question.limits, question.used, value)}>Wykonaj ruch</button>
        {question.pass && <button type="button" className="text-button" disabled={pending} onClick={() => onAnswer({ pass: true })}>{question.used ? 'Zakończ ruch' : 'Zostań na miejscu'}</button>}</div>
    </form>
  </>;
}

export function CreatureChecks({ legend, creatures, chosen, onChange }: { legend: string; creatures: Combatant[]; chosen: string[]; onChange: (ids: string[]) => void }) {
  return <fieldset><legend>{legend}</legend>{creatures.map(f => <label className="battle-check" key={f.id}><input type="checkbox" checked={chosen.includes(f.id)} onChange={e => onChange(e.target.checked ? [...chosen, f.id] : chosen.filter(id => id !== f.id))} />{f.name}</label>)}</fieldset>;
}
