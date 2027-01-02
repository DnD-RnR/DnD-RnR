import { useState, type FormEvent } from 'react';
import type { useBattle } from './LiveBattle';
import type { Combatant, Companion, SpellcastingState } from './battle-types';
import { companionForms, companionSources, spiritTypes } from '../../../shared/companions.mjs';

type Controller = ReturnType<typeof useBattle>;
type Send = (body: Record<string, unknown>) => Promise<boolean>;
const submit = (action: () => void) => (e: FormEvent) => { e.preventDefault(); action(); };
const chainWays = ['pact-of-the-chain', 'pact-of-the-legion'];
// Ways of calling a creature with a Magic action, without casting a spell from the list.
export const callingWays = (c: SpellcastingState) => [...chainWays.filter(via => c.invocations?.includes(via)), ...((c.druid?.max ?? 0) > 0 ? ['wild-companion'] : [])];

// The same form serves the sheet, the battle and the GM who calls a creature for a player.
export function CompanionCallForm({ c, ways, pending, withLevel = false, label, onSubmit }: { c: SpellcastingState; ways: string[]; pending: boolean; withLevel?: boolean; label: string; onSubmit: (body: Record<string, unknown>) => void }) {
  const [way, setWay] = useState(''), [chosenForm, setForm] = useState(''), [spirit, setSpirit] = useState('Fey'), [name, setName] = useState(''), [travel, setTravel] = useState('fly'), [level, setLevel] = useState('4'), [payment, setPayment] = useState('');
  const via = ways.includes(way) ? way : ways[0], source = companionSources[via], forms = companionForms(via, c.invocations), form = forms.some(entry => entry.id === chosenForm) ? chosenForm : forms[0].id;
  const payments = [...(c.druid?.uses ? [['wild-shape:0', `Wild Shape: ${c.druid.uses}/${c.druid.max}`]] : []), ...c.slots.filter(slot => slot.source === 'slot' && slot.remaining > 0).map(slot => [`slot:${slot.level}`, `${slot.level}. krąg · ${slot.remaining}/${slot.total}`])];
  const wild = via === 'wild-companion', paid = payments.some(([key]) => key === payment) ? payment : payments[0]?.[0] ?? '', [paySource, payLevel] = paid.split(':');
  return <form className="stack-form" onSubmit={submit(() => onSubmit({ via, form, name, ...(source.kind === 'familiar' && !wild && { spirit }), ...(c.invocations?.includes('investment-of-the-chain-master') && source.kind === 'familiar' && { travel }),
    ...(withLevel && { level: Number(level) }), ...(wild && !withLevel && { source: paySource, level: Number(payLevel) }) }))}>
    {ways.length > 1 && <label>Sposób przywołania<select value={via} onChange={e => { setWay(e.target.value); setForm(''); }}>{ways.map(id => <option key={id} value={id}>{companionSources[id].label}</option>)}</select></label>}
    {forms.length > 1 && <label>Forma<select value={form} onChange={e => setForm(e.target.value)}>{forms.map(entry => <option key={entry.id} value={entry.id}>{entry.name}{entry.card ? ' (karta z bestiariusza MG)' : ''}</option>)}</select></label>}
    {source.kind === 'familiar' && !wild && <label>Rodzaj ducha<select value={spirit} onChange={e => setSpirit(e.target.value)}>{spiritTypes.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>}
    {source.kind === 'familiar' && c.invocations?.includes('investment-of-the-chain-master') && <label>Szybkość 40 stóp<select value={travel} onChange={e => setTravel(e.target.value)}><option value="fly">Lot</option><option value="swim">Pływanie</option></select></label>}
    {withLevel && source.kind !== 'familiar' && <label>Krąg rzucenia<input required type="number" min={source.minLevel ?? 1} max={9} value={level} onChange={e => setLevel(e.target.value)} /></label>}
    {wild && !withLevel && (payments.length ? <label>Koszt<select value={paid} onChange={e => setPayment(e.target.value)}>{payments.map(([key, text]) => <option key={key} value={key}>{text}</option>)}</select></label> : <p>Brak użyć Wild Shape i miejsc na czary.</p>)}
    <label>Imię (opcjonalnie)<input maxLength={60} value={name} onChange={e => setName(e.target.value)} /></label>
    {source.kind === 'familiar' && c.companions?.some(entry => entry.kind === 'familiar') && <p>Nowy chowaniec zastąpi obecnego.</p>}
    <button className="primary-button" disabled={pending || wild && !withLevel && !paid}>{label}</button>
  </form>;
}

const attackTypes = [['', 'Bez zmiany'], ['normal', 'Zwykłe obrażenia'], ['Necrotic', 'Nekrotyczne'], ['Radiant', 'Promieniste']];
function FamiliarOrders({ owner, familiar, targets, pending, send }: { owner: Combatant; familiar: Combatant; targets: Combatant[]; pending: boolean; send: Send }) {
  const [targetId, setTargetId] = useState(''), [damageType, setDamageType] = useState('');
  const known = owner.spellcasting?.invocations ?? [], { boon } = familiar.summon!;
  const instead = !owner.form && !familiar.reaction && !owner.pactAttackOnly && (!owner.action || owner.action === 'Atak' && owner.attacksLeft > 0) && chainWays.some(id => known.includes(id)), quick = !owner.form && Boolean(boon) && !owner.bonus;
  const attack = (slot?: string) => void send({ kind: 'companion-attack', companionId: familiar.id, targetId, ...(slot && { slot }), ...(damageType && { damageType }) });
  return <>
    <h3>{familiar.name}: {familiar.hp}/{familiar.maxHp} PW</h3>
    {(instead || quick) && <form className="stack-form" onSubmit={submit(() => attack(instead ? undefined : 'bonus'))}>
      <label>Cel ataku chowańca<select required value={targetId} onChange={e => setTargetId(e.target.value)}><option value="">Wybierz</option>{targets.filter(f => f.id !== familiar.id).map(f => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
      {boon === 'chain' && <label>Typ obrażeń zamiast fizycznych<select value={damageType} onChange={e => setDamageType(e.target.value)}>{attackTypes.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>}
      <div className="battle-toolbar">{instead && <button className="primary-button" disabled={pending}>Atak zamiast jednego twojego (reakcja chowańca)</button>}
        {quick && <button type="button" className="text-button" disabled={pending || !targetId} onClick={() => attack('bonus')}>Quick Attack (twoja akcja dodatkowa)</button>}</div>
    </form>}
    <div className="battle-toolbar">
      {!owner.bonus && <button type="button" className="text-button" disabled={pending} onClick={() => void send({ kind: 'companion-senses', companionId: familiar.id })}>Zmysły chowańca (akcja dodatkowa)</button>}
      {!owner.action && <><button type="button" className="text-button" disabled={pending} onClick={() => void send({ kind: 'companion-dismiss', companionId: familiar.id })}>Odeślij do kieszonkowego wymiaru (akcja)</button>
        <button type="button" className="text-button" disabled={pending} onClick={() => { if (window.confirm(`Odesłać na zawsze: ${familiar.name}?`)) void send({ kind: 'companion-release', companionId: familiar.id }); }}>Odeślij na zawsze (akcja)</button></>}
    </div>
  </>;
}

export function CompanionControls({ controller }: { controller: Controller }) {
  const { gm, controlledIds, battle } = controller.response!, b = battle!, { pending } = controller, owner = b.fighters[b.turn];
  if (!b.reactionsEnabled || b.pending) return null;
  const send: Send = body => controller.mutate('act', body), c = owner.spellcasting;
  const mine = !b.scene && c && controlledIds.includes(owner.id) && owner.hp > 0 && !owner.incapacitated, familiar = b.fighters.find(f => f.summon?.ownerId === owner.id && f.summon.kind === 'familiar');
  const away = mine ? c.companions?.filter(entry => entry.kind === 'familiar' && !b.fighters.some(f => f.summon?.companionId === entry.id)) ?? [] : [], ways = mine && !owner.action && !owner.rage && !owner.wildShape && !owner.form ? callingWays(c) : [];
  return <>
    {mine && (familiar || away.length > 0 && !owner.action || ways.length > 0) && <section className="card ability-controls" aria-label={`Przywołane istoty: ${owner.name}`}><h2>Przywołane istoty</h2>
      {familiar && <FamiliarOrders key={familiar.id} owner={owner} familiar={familiar} targets={b.fighters.filter(f => f.id !== owner.id && (f.hidden || f.hp > 0))} pending={pending} send={send} />}
      {!owner.action && away.map(entry => <div className="battle-toolbar" key={entry.id}><button type="button" className="text-button" disabled={pending} onClick={() => void send({ kind: 'companion-recall', companionId: entry.id })}>Przywróć: {entry.name} (akcja)</button></div>)}
      {ways.length > 0 && <details><summary>Przywołaj chowańca (akcja Magia)</summary><CompanionCallForm c={c} ways={ways} pending={pending} label="Przywołaj" onSubmit={body => void send(body.via === 'wild-companion' ? { ...body, kind: 'wild-companion' } : { ...body, kind: 'companion-summon' })} /></details>}
    </section>}
    {gm && <GmCompanions controller={controller} send={send} />}
  </>;
}

// Creatures without a rule of their own in the application (a Primal Companion,
// other summoning spells) are put into the battle by the GM and handed to a player.
function GmCompanions({ controller, send }: { controller: Controller; send: Send }) {
  const b = controller.response!.battle!, characters = b.fighters.filter(f => f.characterId), lent = b.fighters.filter(f => !f.characterId && !f.summon?.companionId);
  const [fighterId, setFighterId] = useState(''), [ownerId, setOwnerId] = useState(''), [follows, setFollows] = useState(true), [callerId, setCallerId] = useState('');
  const caller = characters.find(f => f.id === callerId), given = lent.find(f => f.id === fighterId);
  if (!characters.length) return null;
  return <details><summary>Istoty graczy (MG)</summary>
    {lent.length > 0 && <form className="stack-form" onSubmit={submit(() => void send({ kind: 'companion-give', fighterId, ownerId: ownerId || null, follows }))}>
      <h3>Przekaż istotę graczowi</h3>
      <label>Istota<select required value={fighterId} onChange={e => { setFighterId(e.target.value); setOwnerId(b.fighters.find(f => f.id === e.target.value)?.summon?.ownerId ?? ''); }}><option value="">Wybierz</option>{lent.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
      <label>Kto ją prowadzi<select value={ownerId} onChange={e => setOwnerId(e.target.value)}><option value="">MG</option>{characters.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
      {ownerId && <label className="battle-check"><input type="checkbox" checked={follows} onChange={e => setFollows(e.target.checked)} />Działa zaraz po turze tej postaci</label>}
      <button className="primary-button" disabled={controller.pending || !given || !ownerId && !given.summon}>{ownerId ? 'Przekaż' : 'MG przejmuje istotę'}</button>
    </form>}
    <div className="stack-form"><h3>Przywołaj dla postaci</h3><p>Gdy istota przybyła przed walką albo jej rzucenie rozliczono przy stole. Aplikacja nie pobiera kosztu.</p>
      <label>Postać<select value={callerId} onChange={e => setCallerId(e.target.value)}><option value="">Wybierz</option>{characters.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label></div>
    {caller?.spellcasting && <CompanionCallForm key={caller.id} c={caller.spellcasting} withLevel ways={['find-familiar', 'homunculus-servant', 'summon-construct', 'summon-beast', ...callingWays(caller.spellcasting)]} pending={controller.pending} label="Dodaj istotę" onSubmit={body => void send({ level: 1, ...body, kind: 'companion-call', ownerId: caller.id })} />}
  </details>;
}

const conditionOf = (entry: Companion) => entry.away ? 'odesłany do kieszonkowego wymiaru' : `${entry.hp}/${entry.maxHp} PW`;
export const companionSummary = (entry: Companion) => `${entry.name} (${companionSources[entry.via]?.label ?? 'przywołanie'}): ${conditionOf(entry)}`;
