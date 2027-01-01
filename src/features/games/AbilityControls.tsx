import { fighterClassLevel } from '../../../shared/class-levels.mjs';
import { useState, type FormEvent, type ReactElement, type ReactNode } from 'react';
import type { useBattle } from './LiveBattle';
import type { Combat, Combatant } from './battle-types';
import { CreatureChecks } from './MovementForms';
import { hasTimedModifier, strongestEffects } from '../../../shared/timed-effects.mjs';
import { InterventionSpells } from '../game/InterventionSpells';
import { SpellCastForm } from './CombatSpellForms';
import { maneuverById } from '../../../shared/maneuvers.mjs';

type Controller = ReturnType<typeof useBattle>;
type Send = (body: Record<string, unknown>) => Promise<boolean>;
type Props = { actor: Combatant; others: Combatant[]; pending: boolean; send: Send };
const submit = (action: () => void) => (e: FormEvent) => { e.preventDefault(); action(); };
const TargetSelect = ({ label = 'Cel', value, onChange, creatures }: { label?: string; value: string; onChange: (id: string) => void; creatures: Combatant[] }) =>
  <label>{label}<select required value={value} onChange={e => onChange(e.target.value)}><option value="">Wybierz</option>{creatures.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>;

const several = ['battle-shout', 'demoralizing-shout'], alone = ['evasive-footwork', 'lunging-attack', 'heroic-leap'];
function ManeuverForm({ actor, others, pending, send }: Props) {
  const c = actor.spellcasting!, known = (c.maneuvers ?? []).flatMap(id => maneuverById.get(id) ?? []);
  const usable = known.filter(entry => entry.when === 'bonus' && !actor.bonus || entry.when === 'turn' || entry.when === 'attack' && (!actor.action || actor.action === 'Atak' && actor.attacksLeft > 0));
  const [chosen, setChosen] = useState(''), [targetId, setTargetId] = useState(''), [targetIds, setTargetIds] = useState<string[]>([]), [shield, setShield] = useState('self'), [die, setDie] = useState('die');
  const maneuver = usable.find(entry => entry.id === chosen) ?? usable[0], pool = c.pools?.find(entry => entry.id === 'superiority'), relentless = fighterClassLevel(actor, 'Fighter') >= 15;
  if (!known.length || !pool) return null;
  return <details><summary>Manewry: {pool.remaining}/{pool.max} × k{pool.die}</summary>
    <p>Manewry używane po trafieniu, pudle, w teście i jako reakcje aplikacja zaproponuje sama w odpowiednim momencie.</p>
    {maneuver && (pool.remaining > 0 || relentless) ? <form className="stack-form" onSubmit={submit(async () => { if (await send({ kind: 'maneuver', maneuver: maneuver.id, targetId, targetIds, shield, superiority: pool.remaining ? die : 'relentless' })) { setTargetId(''); setTargetIds([]); } })}>
      <label>Manewr<select value={maneuver.id} onChange={e => setChosen(e.target.value)}>{usable.map(entry => <option key={entry.id} value={entry.id}>{entry.name}</option>)}</select></label>
      <p>{maneuver.text}</p>
      {several.includes(maneuver.id) ? <CreatureChecks legend="Kogo dotyczy" creatures={others} chosen={targetIds} onChange={setTargetIds} /> : !alone.includes(maneuver.id) && <TargetSelect label={maneuver.id === 'feinting-attack' ? 'Cel' : 'Sojusznik'} value={targetId} onChange={setTargetId} creatures={others} />}
      {maneuver.id === 'bait-and-switch' && <label>Kto dostaje premię do KP<select value={shield} onChange={e => setShield(e.target.value)}><option value="self">{actor.name}</option><option value="other">Druga istota</option></select></label>}
      {relentless && pool.remaining > 0 && <label>Kość<select value={die} onChange={e => setDie(e.target.value)}><option value="die">Kość przewagi k{pool.die}</option><option value="relentless">k8 bez kosztu (Relentless, raz na turę)</option></select></label>}
      <button className="primary-button" disabled={pending || several.includes(maneuver.id) && !targetIds.length}>Użyj manewru</button>
    </form> : <p>Teraz nie ma manewru do użycia w turze.</p>}
  </details>;
}

function BardForm({ actor, others, pending, send }: Props) {
  const c = actor.spellcasting!, bard = c.bard, [targetId, setTargetId] = useState(''), [targetIds, setTargetIds] = useState<string[]>([]), [confirmed, setConfirmed] = useState(false), [chosenLevel, setLevel] = useState('');
  if (!bard) return null;
  const slots = c.slots.filter(slot => slot.source === 'slot' && slot.remaining > 0), level = slots.some(slot => String(slot.level) === chosenLevel) ? chosenLevel : String(slots[0]?.level ?? '');
  return <details><summary>Bardic Inspiration: {bard.remaining}/{bard.max} × k{bard.die}</summary>
    {actor.bonus ? <p>Akcja dodatkowa została wykorzystana.</p> : bard.remaining > 0 && <><form className="stack-form" onSubmit={submit(async () => { if (await send({ kind: 'bard-inspire', actorId: actor.id, targetId, confirmed })) { setTargetId(''); setConfirmed(false); } })}>
      <TargetSelect label="Komu dajesz kość" value={targetId} onChange={setTargetId} creatures={others} />
      <label className="battle-check"><input type="checkbox" required checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />MG potwierdza: cel jest do 60 stóp i widzi albo słyszy Barda.</label>
      <button className="primary-button" disabled={pending}>Daj Bardic Inspiration</button>
    </form>
    {bard.mantle && <form className="stack-form" onSubmit={submit(async () => { if (await send({ kind: 'bard-mantle', targetIds })) setTargetIds([]); })}>
      <h4>Mantle of Inspiration</h4><p>Wybrane istoty dostają tymczasowe PW równe dwukrotności kości, a każda może reakcją przejść do swojej szybkości bez ataków okazyjnych. Najwyżej tyle istot, ile wynosi modyfikator CHA (co najmniej jedna).</p>
      <CreatureChecks legend="Kogo wybierasz (do 60 stóp)" creatures={others} chosen={targetIds} onChange={setTargetIds} />
      <button className="primary-button" disabled={pending || !targetIds.length}>Użyj Mantle of Inspiration</button>
    </form>}</>}
    <FontForm show={Boolean(level) && bard.remaining < bard.max && bard.font === true} slots={slots} level={level} onLevel={setLevel} pending={pending} onSubmit={() => void send({ kind: 'bard-font', actorId: actor.id, level: Number(level) })} />
  </details>;
}
function FontForm({ show, slots, level, onLevel, pending, onSubmit }: { show: boolean; slots: { level: number; remaining: number; total: number }[]; level: string; onLevel: (level: string) => void; pending: boolean; onSubmit: () => void }) {
  return show ? <form className="stack-form" onSubmit={submit(onSubmit)}><label>Font of Inspiration: miejsce na czar za jedno użycie<select value={level} onChange={e => onLevel(e.target.value)}>{slots.map(slot => <option key={slot.level} value={slot.level}>{slot.level}. krąg · {slot.remaining}/{slot.total}</option>)}</select></label>
    <button className="text-button" disabled={pending}>Odzyskaj użycie (bez akcji)</button></form> : null;
}

function StrikeForm({ title, note, types, action, ...props }: Props & { title: string; note: string; types: [string, string][]; action: string }) {
  const [targetId, setTargetId] = useState(''), [damageType, setDamageType] = useState(types[0][0]);
  return <details><summary>{title}</summary><form className="stack-form" onSubmit={submit(() => void props.send({ kind: action, targetId, damageType }))}><p>{note}</p>
    <TargetSelect value={targetId} onChange={setTargetId} creatures={props.others} />
    <label>Typ obrażeń<select value={damageType} onChange={e => setDamageType(e.target.value)}>{types.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
    <button className="primary-button" disabled={props.pending}>Wykonaj atak czarem</button></form></details>;
}
function RespiteForm({ others, actor, pending, send }: Props) {
  const [targetId, setTargetId] = useState('');
  return <details><summary>Respite (Alustriel’s Mooncloak)</summary><form className="stack-form" onSubmit={submit(() => void send({ kind: 'respite', targetId }))}><p>Akcja Magia: 4k10 + modyfikator czarowania PW dla jednej istoty w aurze. Czar kończy się dla wszystkich.</p>
    <TargetSelect value={targetId} onChange={setTargetId} creatures={[actor, ...others]} /><button className="primary-button" disabled={pending}>Użyj Respite</button></form></details>;
}
function OrderForm({ target, pending, send }: { target: Combatant; pending: boolean; send: Send }) {
  const [order, setOrder] = useState(target.order ?? '');
  return <details><summary>Rozkaz: {target.name}</summary><form className="stack-form" onSubmit={submit(() => void send({ kind: 'dominate-order', targetId: target.id, order }))}><p>Rozkaz nie zużywa akcji. MG prowadzi istotę zgodnie z nim.</p>
    <label>Co ma zrobić<input required maxLength={300} value={order} onChange={e => setOrder(e.target.value)} /></label><button className="primary-button" disabled={pending}>Wydaj rozkaz</button></form></details>;
}

// The vow moves for free when its target drops, also outside the paladin's turn.
export function VowControls({ controller }: { controller: Controller }) {
  const { response, pending } = controller, b = response!.battle!;
  return b.fighters.filter(f => f.vowOfEnmity && response!.controlledIds.includes(f.id)).map(f => <VowForm key={f.id} actor={f} b={b} pending={pending} send={body => controller.mutate('act', body)} />);
}
function VowForm({ actor, b, pending, send }: { actor: Combatant; b: Combat; pending: boolean; send: Send }) {
  const [targetId, setTargetId] = useState('');
  const vow = actor.vowOfEnmity!, old = [...b.fighters, ...(b.defeatedMonsters ?? [])].find(f => f.id === vow.targetId)?.name ?? 'Cel przysięgi';
  if (!vow.transferAvailable) return <p role="status">Vow of Enmity ({actor.name}): ułatwienie ataków przeciw: <strong>{old}</strong>, do rundy {vow.expiresRound}.</p>;
  return <form className="stack-form" aria-label={`Vow of Enmity: ${actor.name}`} onSubmit={submit(() => void send({ kind: 'vow-of-enmity-transfer', actorId: actor.id, targetId }))}>
    <p>Vow of Enmity: {old} nie ma już PW. Możesz bez akcji przenieść przysięgę na istotę do 30 stóp.</p>
    <TargetSelect label="Nowy cel przysięgi" value={targetId} onChange={setTargetId} creatures={b.fighters.filter(f => f.id !== actor.id && f.id !== vow.targetId && (f.hidden || f.hp > 0))} />
    <button className="primary-button" disabled={pending}>Przenieś przysięgę</button></form>;
}

// What a spell cast earlier still gives in the shape of a beast.
const lasting = ['blast', 'star', 'respite'];

// What a character can do on its own turn besides the ordinary options: maneuvers,
// abilities with their own resource and spells that last.
export function AbilityControls({ controller, actor }: { controller: Controller; actor: Combatant }) {
  const b = controller.response!.battle!, { pending } = controller, c = actor.spellcasting;
  if (!actor.characterId || !b.reactionsEnabled || !c) return null;
  const send: Send = body => controller.mutate('act', body);
  const others = b.fighters.filter(f => f.id !== actor.id && (f.hidden || f.hp > 0)), props = { actor, others, pending, send };
  const effects = strongestEffects(actor.timedEffects), effect = (id: string) => effects.find(entry => entry.spellId === id);
  const spheres = effect('elminster-s-effulgent-spheres')?.remaining ?? 0, star = effect('holy-star-of-mystra'), cloak = effect('alustriel-s-mooncloak');
  const freeStar = star && !star.struck && star.castTurn === `${b.round}:${b.fighters[b.turn].id}`;
  const slots = c.slots.filter(slot => slot.source === 'slot' && slot.remaining > 0), ward = c.arcaneWard, legend = c.pools?.find(pool => pool.id === 'living-legend');
  const dominated = b.fighters.filter(f => f.masterId === actor.id);
  const sections = ([
    c.maneuvers?.length ? <ManeuverForm key="maneuver" {...props} /> : null,
    c.bard ? <BardForm key="bard" {...props} /> : null,
    spheres > 0 && !actor.bonus ? <StrikeForm key="blast" {...props} action="energy-blast" title={`Energy Blast: ${spheres} kul`} note="Akcja dodatkowa i jedna kula: atak czarem do 120 stóp, 3k6." types={[['Acid', 'Kwas'], ['Cold', 'Zimno'], ['Fire', 'Ogień'], ['Lightning', 'Błyskawice'], ['Thunder', 'Grom']]} /> : null,
    star && (freeStar || !actor.bonus) ? <StrikeForm key="star" {...props} action="holy-star" title="Pocisk Holy Star of Mystra" note={freeStar ? 'Atak należy do rzucenia czaru, bez dodatkowej akcji: 4k10 + modyfikator czarowania.' : 'Akcja dodatkowa: atak czarem do 120 stóp, 4k10 + modyfikator czarowania.'} types={[['Force', 'Moc'], ['Radiant', 'Promieniste']]} /> : null,
    cloak?.sourceFighterId === actor.id && !actor.action ? <RespiteForm key="respite" {...props} /> : null,
    ...dominated.map(target => <OrderForm key={target.id} target={target} pending={pending} send={send} />),
    ward && ward.hp < ward.max && !actor.bonus && slots.length ? <div className="battle-toolbar" key="ward"><p>Arcane Ward: {ward.hp}/{ward.max} PW</p>{slots.map(slot => <button type="button" className="text-button" key={slot.level} disabled={pending} onClick={() => void send({ kind: 'arcane-ward', level: slot.level })}>+{2 * slot.level} PW za miejsce {slot.level}. kręgu (akcja dodatkowa)</button>)}</div> : null,
    legend && !hasTimedModifier(actor, 'livingLegend') && !actor.bonus && (legend.remaining > 0 || slots.some(slot => slot.level === 5)) ? <div className="battle-toolbar" key="legend"><button type="button" className="text-button" disabled={pending} onClick={() => void send({ kind: 'living-legend', renew: legend.remaining === 0 })}>Living Legend: akcja dodatkowa{legend.remaining ? '' : ', miejsce 5. kręgu'}</button></div> : null,
    ...(c.pools ?? []).filter(pool => pool.manual).map(pool => <div className="battle-toolbar" key={pool.id}><p>{pool.label}: {pool.remaining}/{pool.max}</p>
      <button type="button" className="text-button" disabled={pending || !pool.remaining} onClick={() => void send({ kind: 'pool-change', actorId: actor.id, pool: pool.id, spent: 1 })}>Zużyj 1</button>
      <button type="button" className="text-button" disabled={pending || pool.remaining >= pool.max} onClick={() => void send({ kind: 'pool-change', actorId: actor.id, pool: pool.id, spent: -1 })}>Zwróć 1</button></div>),
    c.cleric?.interventionAvailable && !actor.action ? <InterventionSpells key="intervention" characterId={actor.characterId} state={c}>{spells => <SpellCastForm controller={controller} actor={actor} slot="action" intervention={spells} />}</InterventionSpells> : null,
  ] as ReactNode[]).filter((section): section is ReactElement => Boolean(section)).filter(section => !actor.form || lasting.includes(String(section.key)) || dominated.some(f => f.id === section.key));
  return sections.length ? <div className="ability-controls">{sections}</div> : null;
}
