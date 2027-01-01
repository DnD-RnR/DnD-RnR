import { useState } from 'react';
import type { useBattle } from './LiveBattle';
import type { Combat, Combatant } from './battle-types';
import { CreatureChecks } from './MovementForms';
import definitions from '../../../shared/statistics.json' with { type: 'json' };
import { conditionDefinitions } from '../../../shared/conditions.mjs';
import index from '../../../shared/spell-index.json';

type Controller = ReturnType<typeof useBattle>;
type Report = Record<string, unknown>;
type FormProps = { b: Combat; pending: boolean; send: (event: string, body: Report) => Promise<boolean> };
const present = (b: Combat) => b.fighters.filter(f => f.hidden || !(f.deathFailures >= 3));
const damageTypes = ['obuchowe', 'kłute', 'cięte', 'kwas', 'zimno', 'ogień', 'błyskawice', 'trucizna', 'nekrotyczne', 'promieniste', 'psychiczne', 'moc', 'grom'];

function CreatureSelect({ label, value, onChange, creatures, empty = 'Wybierz', required = true }: { label: string; value: string; onChange: (id: string) => void; creatures: Combatant[]; empty?: string; required?: boolean }) {
  return <label>{label}<select required={required} value={value} onChange={e => onChange(e.target.value)}><option value="">{empty}</option>{creatures.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>;
}
const AbilitySelect = ({ value, onChange }: { value: string; onChange: (id: string) => void }) =>
  <label>Cecha<select value={value} onChange={e => onChange(e.target.value)}>{definitions.abilities.map(a => <option key={a.id} value={a.id}>{a.label}</option>)}</select></label>;
const NumberInput = ({ label, value, onChange, min, max, required = true }: { label: string; value: string; onChange: (value: string) => void; min: number; max: number; required?: boolean }) =>
  <label>{label}<input required={required} type="number" inputMode="numeric" min={min} max={max} value={value} onChange={e => onChange(e.target.value)} /></label>;

const moveNames: Record<string, string> = { 'leave-reach': 'Ktoś opuszcza zasięg', 'enter-reach': 'Ktoś wchodzi w zasięg', guardian: 'Wróg obok trafia kogoś innego albo używa Wycofania (Sentinel)' };
function MoveReport({ b, pending, send, event }: FormProps & { event: string }) {
  const [moverId, setMoverId] = useState(''), [reactorIds, setReactorIds] = useState<string[]>([]), [source, setSource] = useState('own');
  return <form className="stack-form" onSubmit={async e => { e.preventDefault(); if (await send(event, { moverId, reactorIds, source })) setReactorIds([]); }}>
    <CreatureSelect label={event === 'guardian' ? 'Kto to zrobił' : 'Kto się porusza'} value={moverId} onChange={setMoverId} creatures={present(b)} />
    {event !== 'guardian' && <label>Rodzaj ruchu<select value={source} onChange={e => setSource(e.target.value)}><option value="own">Własny ruch</option><option value="forced">Przemieszczenie wbrew woli</option><option value="teleport">Teleportacja</option></select></label>}
    {event === 'leave-reach' && source !== 'own' && <p>Taki ruch nie wywołuje ataków okazyjnych.</p>}
    <CreatureChecks legend="Kto może zareagować" creatures={present(b).filter(f => f.id !== moverId)} chosen={reactorIds} onChange={setReactorIds} />
    <button className="primary-button" disabled={pending || !reactorIds.length || event === 'leave-reach' && source !== 'own'}>Zapytaj o reakcje</button>
  </form>;
}

function MovedReport({ b, pending, send }: FormProps) {
  const [moverIds, setMoverIds] = useState<string[]>([]), [source, setSource] = useState('forced');
  return <form className="stack-form" onSubmit={async e => { e.preventDefault(); if (await send('moved', { moverIds, source })) setMoverIds([]); }}>
    <p>Przesunięcie, teleportacja albo ruch rozliczone przy stole, gdy nikt nie może na nie zareagować. Aplikacja zapomina, gdzie stały te istoty: zapyta o odległość i poprosi o potwierdzenie aury.</p>
    <label>Rodzaj ruchu<select value={source} onChange={e => setSource(e.target.value)}><option value="forced">Przemieszczenie wbrew woli</option><option value="own">Własny ruch albo teleportacja</option></select></label>
    <CreatureChecks legend="Kto zmienił miejsce" creatures={present(b)} chosen={moverIds} onChange={setMoverIds} />
    <button className="primary-button" disabled={pending || !moverIds.length}>Zapisz zmianę miejsca</button>
  </form>;
}

function AttackReport({ b, pending, send }: FormProps) {
  const [actorId, setActorId] = useState(''), [targetId, setTargetId] = useState(''), [reason, setReason] = useState(''), [reaction, setReaction] = useState(false);
  return <form className="stack-form" onSubmit={e => { e.preventDefault(); void send('attack', { actorId, targetId, reason, reaction }); }}>
    <p>Atak, na który pozwala inna zasada, na przykład akcja legendarna albo zdolność z karty.</p>
    <CreatureSelect label="Atakujący" value={actorId} onChange={setActorId} creatures={present(b)} />
    <CreatureSelect label="Cel" value={targetId} onChange={setTargetId} creatures={present(b).filter(f => f.id !== actorId)} />
    <label>Skąd ten atak<input required maxLength={100} value={reason} onChange={e => setReason(e.target.value)} /></label>
    <label className="battle-check"><input type="checkbox" checked={reaction} onChange={e => setReaction(e.target.checked)} />Zużywa reakcję atakującego</label>
    <button className="primary-button" disabled={pending}>Rozpocznij atak</button>
  </form>;
}

function HarmReport({ b, pending, send }: FormProps) {
  const [sourceId, setSourceId] = useState(''), [title, setTitle] = useState(''), [attack, setAttack] = useState('');
  const [types, setTypes] = useState(['']), [targetIds, setTargetIds] = useState<string[]>([]), [amounts, setAmounts] = useState<Record<string, string[]>>({});
  return <form className="stack-form" onSubmit={async e => {
    e.preventDefault();
    if (await send('harm', { sourceId: sourceId || null, title, ...(attack && { attack }), hits: targetIds.map(targetId => ({ targetId, parts: types.map((type, i) => ({ type: type || null, amount: Number(amounts[targetId]?.[i] ?? 0) })) })) })) { setTargetIds([]); setAmounts({}); }
  }}>
    <p>Obrażenia rozliczone przy stole, na przykład pułapka. Wpisz wynik kości przed odpornościami; aplikacja zapyta wszystkich trafionych razem.</p>
    <label>Co zadaje obrażenia<input maxLength={100} value={title} onChange={e => setTitle(e.target.value)} placeholder="np. pułapka" /></label>
    <CreatureSelect label="Sprawca" value={sourceId} onChange={setSourceId} creatures={present(b)} empty="Bez sprawcy" required={false} />
    <label>Czy to trafienie atakiem<select value={attack} onChange={e => setAttack(e.target.value)}><option value="">Nie</option><option value="melee">Tak, wręcz</option><option value="ranged">Tak, dystansowym</option></select></label>
    {types.map((type, i) => <label key={i}>Typ obrażeń{types.length > 1 ? ` ${i + 1}` : ''}<select value={type} onChange={e => setTypes(types.map((old, j) => j === i ? e.target.value : old))}><option value="">Nieokreślony</option>{damageTypes.map(name => <option key={name}>{name}</option>)}</select></label>)}
    <div className="battle-toolbar"><button type="button" className="text-button" disabled={types.length >= 6} onClick={() => setTypes([...types, ''])}>Dodaj typ obrażeń</button>
      {types.length > 1 && <button type="button" className="text-button" onClick={() => setTypes(types.slice(0, -1))}>Usuń ostatni typ</button>}</div>
    <CreatureChecks legend="Kto otrzymuje obrażenia" creatures={present(b)} chosen={targetIds} onChange={setTargetIds} />
    {targetIds.map(id => <fieldset key={id}><legend>{b.fighters.find(f => f.id === id)?.name}</legend><div className="battle-fields">{types.map((type, i) =>
      <NumberInput key={i} label={`Obrażenia${type ? `: ${type}` : ''}`} min={0} max={9999} value={amounts[id]?.[i] ?? ''} onChange={value => setAmounts({ ...amounts, [id]: types.map((_, j) => j === i ? value : amounts[id]?.[j] ?? '') })} />)}</div></fieldset>)}
    <button className="primary-button" disabled={pending || !targetIds.length}>Zgłoś obrażenia</button>
  </form>;
}

function BeforeRollReport({ b, pending, send }: FormProps) {
  const [actorId, setActorId] = useState(''), [roll, setRoll] = useState('attack'), [targetId, setTargetId] = useState(''), [ability, setAbility] = useState('dex');
  const [advantage, setAdvantage] = useState(false), [disadvantage, setDisadvantage] = useState(false), [melee, setMelee] = useState(false);
  return <form className="stack-form" onSubmit={e => { e.preventDefault(); void send('before-roll', { actorId, roll, ...(roll === 'attack' ? { targetId, melee } : { ability }), advantage, disadvantage }); }}>
    <p>Ktoś zaraz rzuci poza aplikacją. Inni mogą zmienić ten rzut, zanim padnie wynik.</p>
    <CreatureSelect label="Kto rzuca" value={actorId} onChange={setActorId} creatures={present(b)} />
    <label>Rodzaj rzutu<select value={roll} onChange={e => setRoll(e.target.value)}><option value="attack">Atak</option><option value="save">Rzut obronny</option><option value="check">Test cechy</option></select></label>
    {roll === 'attack' ? <><CreatureSelect label="Cel ataku" value={targetId} onChange={setTargetId} creatures={present(b).filter(f => f.id !== actorId)} />
      <label className="battle-check"><input type="checkbox" checked={melee} onChange={e => setMelee(e.target.checked)} />Atak wręcz</label></> : <AbilitySelect value={ability} onChange={setAbility} />}
    <label className="battle-check"><input type="checkbox" checked={advantage} onChange={e => setAdvantage(e.target.checked)} />Rzut ma ułatwienie</label>
    <label className="battle-check"><input type="checkbox" checked={disadvantage} onChange={e => setDisadvantage(e.target.checked)} />Rzut ma utrudnienie</label>
    <button className="primary-button" disabled={pending}>Zapytaj przed rzutem</button>
  </form>;
}

function ResultReport({ b, pending, send }: FormProps) {
  const [roll, setRoll] = useState('save'), [ability, setAbility] = useState('dex'), [skill, setSkill] = useState(''), [dc, setDc] = useState(''), [condition, setCondition] = useState('');
  const [targetIds, setTargetIds] = useState<string[]>([]), [results, setResults] = useState<Record<string, { natural: string; total: string; success: boolean }>>({});
  const [casterId, setCasterId] = useState(''), [level, setLevel] = useState('1'), [onlyTarget, setOnlyTarget] = useState(false);
  const save = roll === 'save', of = (id: string) => results[id] ?? { natural: '', total: '', success: false };
  const passed = (id: string) => dc === '' ? of(id).success : of(id).total !== '' && Number(of(id).total) >= Number(dc);
  return <form className="stack-form" onSubmit={async e => {
    e.preventDefault();
    if (await send('result', { roll, ability, ...(!save && skill && { skill }), dc: dc === '' ? null : Number(dc), conditions: save && condition ? [condition] : [],
      results: targetIds.map(targetId => ({ targetId, natural: Number(of(targetId).natural), total: Number(of(targetId).total), success: passed(targetId) })),
      ...(save && casterId && { spell: { casterId, level: Number(level), dc: dc === '' ? null : Number(dc), onlyTarget } }) })) { setTargetIds([]); setResults({}); }
  }}>
    <p>Wynik rzutu wykonanego przy stole. Reakcje mogą go jeszcze zmienić. ST widzi tylko MG.</p>
    <label>Rodzaj rzutu<select value={roll} onChange={e => setRoll(e.target.value)}><option value="save">Rzut obronny</option><option value="check">Test cechy</option></select></label>
    <AbilitySelect value={ability} onChange={setAbility} />
    {!save && <label>Umiejętność<select value={skill} onChange={e => setSkill(e.target.value)}><option value="">Bez umiejętności</option>{definitions.skills.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}</select></label>}
    <NumberInput label="ST (gracze mogą je poznać po szansach; puste pole je ukrywa)" required={false} min={0} max={60} value={dc} onChange={setDc} />
    {save && <><label>Stan, przed którym chroni rzut<select value={condition} onChange={e => setCondition(e.target.value)}><option value="">Żaden</option>{Object.entries(conditionDefinitions).map(([id, { label }]) => <option key={id} value={id}>{label}</option>)}</select></label>
      <CreatureSelect label="Czar rzucił" value={casterId} onChange={setCasterId} creatures={present(b)} empty="To nie jest czar" required={false} />
      {casterId && <><NumberInput label="Krąg czaru" min={0} max={9} value={level} onChange={setLevel} /><label className="battle-check"><input type="checkbox" checked={onlyTarget} onChange={e => setOnlyTarget(e.target.checked)} />Czar ma tylko ten jeden cel i nie tworzy obszaru</label></>}</>}
    <CreatureChecks legend="Kto rzucał" creatures={present(b)} chosen={targetIds} onChange={setTargetIds} />
    {targetIds.map(id => <fieldset key={id}><legend>{b.fighters.find(f => f.id === id)?.name}</legend><div className="battle-fields">
      <NumberInput label="Użyta kość k20" min={1} max={20} value={of(id).natural} onChange={natural => setResults({ ...results, [id]: { ...of(id), natural } })} />
      <NumberInput label="Suma z premiami" min={-99} max={99} value={of(id).total} onChange={total => setResults({ ...results, [id]: { ...of(id), total } })} /></div>
      {dc === '' ? <label className="battle-check"><input type="checkbox" checked={of(id).success} onChange={e => setResults({ ...results, [id]: { ...of(id), success: e.target.checked } })} />Sukces</label> : <p>{passed(id) ? 'Sukces' : 'Porażka'}</p>}</fieldset>)}
    <button className="primary-button" disabled={pending || !targetIds.length}>Zgłoś wynik</button>
  </form>;
}

function SameDiceReport({ b, pending, send }: FormProps) {
  const [actorId, setActorId] = useState(''), [natural, setNatural] = useState('');
  return <form className="stack-form" onSubmit={e => { e.preventDefault(); void send('same-dice', { actorId, natural: Number(natural) }); }}>
    <p>Przy rzucie z ułatwieniem lub utrudnieniem obie kości pokazały to samo (Survivor).</p>
    <CreatureSelect label="Kto rzucił" value={actorId} onChange={setActorId} creatures={present(b)} />
    <NumberInput label="Wynik na obu kościach" min={1} max={20} value={natural} onChange={setNatural} />
    <button className="primary-button" disabled={pending}>Zgłoś</button>
  </form>;
}

function SpellReport({ b, pending, send }: FormProps) {
  const [casterId, setCasterId] = useState(''), [spellId, setSpellId] = useState('fireball'), [level, setLevel] = useState('3'), [targetIds, setTargetIds] = useState<string[]>([]);
  return <form className="stack-form" onSubmit={e => { e.preventDefault(); void send('spell-reaches', { casterId, spellId, level: Number(level), targetIds }); }}>
    <p>Czar rozliczany przy stole. Przed skutkami zapytamy tych, którzy mogą się przed nim ochronić.</p>
    <CreatureSelect label="Kto rzuca" value={casterId} onChange={setCasterId} creatures={present(b)} />
    <label>Czar<select value={spellId} onChange={e => { setSpellId(e.target.value); setLevel(String(index.spells.find(s => s.id === e.target.value)?.level ?? 0)); }}>{index.spells.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
    <NumberInput label="Krąg rzucenia" min={0} max={9} value={level} onChange={setLevel} />
    <CreatureChecks legend="Cele" creatures={present(b)} chosen={targetIds} onChange={setTargetIds} />
    <button className="primary-button" disabled={pending || !targetIds.length}>Zapytaj o ochronę</button>
  </form>;
}

function ReactionControl({ controller }: { controller: Controller }) {
  const b = controller.response!.battle!, [fighterId, setFighterId] = useState(''), f = b.fighters.find(f => f.id === fighterId);
  const blocked = f?.marks?.some(mark => mark.kind === 'no-reactions' && mark.until === 'gm');
  return <div className="stack-form">
    <p>Gdy karta albo sytuacja daje dodatkową reakcję lub ją odbiera, a aplikacja tego nie wie.</p>
    <CreatureSelect label="Istota" value={fighterId} onChange={setFighterId} creatures={present(b)} />
    {f && <div className="battle-toolbar"><button type="button" className="text-button" disabled={controller.pending || !f.reaction} onClick={() => void controller.mutate('act', { kind: 'restore-reaction', fighterId })}>Zwróć reakcję</button>
      <button type="button" className="text-button" disabled={controller.pending} onClick={() => void controller.mutate('act', { kind: 'block-reactions', fighterId, blocked: !blocked })}>{blocked ? 'Przywróć możliwość reakcji' : 'Zabierz możliwość reakcji'}</button></div>}
  </div>;
}

const reports = { ...moveNames, moved: 'Ktoś zmienił miejsce, bez reakcji', attack: 'Atak poza turą', harm: 'Obrażenia rozliczone przy stole', 'before-roll': 'Rzut za chwilę: ułatwienie, utrudnienie, pomoc', result: 'Wynik rzutu wykonanego przy stole', 'same-dice': 'Dwie takie same kości k20', 'spell-reaches': 'Czar rozliczany przy stole', reactions: 'Zwróć albo zabierz reakcję' };
// What the application cannot see by itself. Hidden in one closed menu, so that it
// does not ask the GM about anything during an ordinary turn.
export function EventReports({ controller }: { controller: Controller }) {
  const { gm, controlledIds, battle: b } = controller.response!, [event, setEvent] = useState<string>('leave-reach');
  if (!b!.reactionsEnabled || b!.pending) return null;
  const send = (name: string, body: Report) => controller.mutate('act', { kind: 'event-report', event: name, ...body });
  const own = b!.fighters.filter(f => controlledIds.includes(f.id) && f.hp > 0);
  if (!gm) return own.length ? <PlayerReports controller={controller} own={own} send={send} /> : null;
  const form = { b: b!, pending: controller.pending, send };
  return <details className="event-reports"><summary>Zgłoś zdarzenie (MG)</summary>
    <div className="stack-form"><label>Co się dzieje<select value={event} onChange={e => setEvent(e.target.value)}>{Object.entries(reports).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label></div>
    {event === 'moved' ? <MovedReport {...form} /> : event === 'attack' ? <AttackReport {...form} /> : event === 'harm' ? <HarmReport {...form} /> : event === 'before-roll' ? <BeforeRollReport {...form} /> : event === 'result' ? <ResultReport {...form} />
      : event === 'same-dice' ? <SameDiceReport {...form} /> : event === 'spell-reaches' ? <SpellReport {...form} /> : event === 'reactions' ? <ReactionControl controller={controller} /> : <MoveReport key={event} {...form} event={event} />}
  </details>;
}

// The player proposes, the GM confirms, and only then the reaction is spent.
function PlayerReports({ controller, own, send }: { controller: Controller; own: Combatant[]; send: FormProps['send'] }) {
  const b = controller.response!.battle!, [event, setEvent] = useState('leave-reach');
  const [chosenId, setActorId] = useState(''), [moverId, setMoverId] = useState(''), [description, setDescription] = useState('');
  const actor = own.find(f => f.id === chosenId) ?? own[0];
  return <details className="event-reports"><summary>Zgłoś swoją reakcję</summary>
    <form className="stack-form" onSubmit={async e => {
      e.preventDefault();
      if (await (event === 'other' ? controller.mutate('act', { kind: 'request', slot: 'reaction', actorId: actor.id, description }) : send(event, { actorId: actor.id, moverId }))) setDescription('');
    }}>
      <p>Użyj, gdy aplikacja nie zapytała cię o reakcję. MG najpierw potwierdzi sytuację, dopiero potem zużyjesz reakcję.</p>
      {own.length > 1 && <label>Kto reaguje<select value={actor.id} onChange={e => setActorId(e.target.value)}>{own.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>}
      <label>Co się stało<select value={event} onChange={e => setEvent(e.target.value)}><option value="leave-reach">Ktoś opuszcza mój zasięg</option><option value="enter-reach">Ktoś wchodzi w mój zasięg</option><option value="guardian">Wróg obok mnie trafia kogoś innego albo używa Wycofania (Sentinel)</option>
        {!b.scene && <option value="other">Inna reakcja, opiszę ją</option>}</select></label>
      {event === 'other' ? <label>Jaka reakcja i na co<textarea required maxLength={1000} value={description} onChange={e => setDescription(e.target.value)} /></label>
        : <CreatureSelect label="Kto" value={moverId} onChange={setMoverId} creatures={present(b).filter(f => f.id !== actor.id)} />}
      <button className="primary-button" disabled={controller.pending || Boolean(actor.reaction)}>{actor.reaction ? 'Reakcja jest już zużyta' : 'Zgłoś'}</button>
    </form>
  </details>;
}

const ends: Record<string, string> = { start: 'do początku tury', end: 'do końca tury', gm: 'do decyzji MG' };
const unnamed: Record<string, string> = { 'no-reactions': 'Bez reakcji', 'speed-zero': 'Szybkość 0', 'half-speed': 'Połowa szybkości', 'open-to-attack': 'Następny atak przeciw celowi z ułatwieniem', taunted: 'Utrudnienie ataków na innych', unhindered: 'Ruch bez ataków okazyjnych' };
// Short effects of reactions, a prepared action and orders, for everybody at the table.
export function ReactionNotes({ fighter: f, fighters }: { fighter: Combatant; fighters: Combatant[] }) {
  const notes = [
    ...(f.ready ? [`Ready: ${f.ready.trigger}`] : []), ...(f.order ? [`Rozkaz (Dominate): ${f.order}`] : []),
    ...(f.auraSave ? [`Aura of Protection (${f.auraSave.name}): +${f.auraSave.bonus} do rzutów obronnych`] : []), ...(f.auraCourage ? ['Aura of Courage: Frightened nie działa'] : []),
    ...(f.marks ?? []).filter(mark => mark.name || unnamed[mark.kind]).map(mark => {
      const owner = fighters.find(other => other.id === mark.ownerId);
      return `${mark.name ?? unnamed[mark.kind]}${mark.name && ['half-speed', 'open-to-attack'].includes(mark.kind) ? `: ${unnamed[mark.kind].toLowerCase()}` : ''}${mark.ac ? ` (+${mark.ac} KP)` : ''}${mark.until && ends[mark.until] ? ` · ${ends[mark.until]}${mark.until !== 'gm' && owner ? `: ${owner.name}` : ''}` : ''}`;
    }),
  ];
  return notes.length ? <ul className="reaction-notes" aria-label={`Krótkie efekty: ${f.name}`}>{notes.map((note, index) => <li key={index}>{note}</li>)}</ul> : null;
}

export function ReactionSettings({ controller, fighter: f }: { controller: Controller; fighter: Combatant }) {
  if (!controller.response!.battle!.reactionsEnabled) return null;
  const list = f.reactionList ?? [], pick = (key: 'muted' | 'always') => list.filter(entry => entry[key]).map(entry => entry.id), muted = pick('muted');
  const save = (always: boolean, mutedIds: string[], chosen: string[]) => void controller.mutate('act', { kind: 'reaction-settings', actorId: f.id, always, muted: mutedIds, chosen });
  const set = (id: string, value: string) => save(Boolean(f.askAlways), [...muted.filter(other => other !== id), ...(value === 'never' ? [id] : [])], [...pick('always').filter(other => other !== id), ...(value === 'always' ? [id] : [])]);
  return <details><summary>Pytania o reakcje{muted.length ? ` (wyciszone: ${muted.length})` : ''}</summary><div className="stack-form">
    <p>Aplikacja pyta, gdy reakcja może coś zmienić. Jeśli chcesz użyć jej także bez skutku, ustaw „Zawsze”.</p>
    <label className="battle-check"><input type="checkbox" checked={Boolean(f.askAlways)} disabled={controller.pending} onChange={e => save(e.target.checked, muted, pick('always'))} />Pytaj o każdą dozwoloną reakcję, także gdy nic nie zmieni</label>
    {list.map(entry => <label key={entry.id}>{entry.name}<select value={entry.muted ? 'never' : entry.always ? 'always' : 'useful'} disabled={controller.pending} onChange={e => set(entry.id, e.target.value)}>
      <option value="useful">Pytaj, gdy pomoże</option><option value="always">Zawsze</option><option value="never">Nigdy</option></select></label>)}
    {!list.length && <p>Lista reakcji do ustawienia uzupełnia się w trakcie walki.</p>}
  </div></details>;
}
