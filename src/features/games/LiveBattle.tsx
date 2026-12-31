import { InitiativeOrder } from './InitiativeOrder';
import { BarbarianFeatures, BarbarianDamageInputs, type BarbarianDamage } from './BarbarianFeatures';
import { HalflingLuck, halflingFields } from './HalflingLuck';
import { SpeciesControls, SpeciesDamageInputs, type SpeciesDamageChoice } from './SpeciesControls';
import { CastingControls, MonsterCastingControls } from './CastingControls';
import { FallingControls } from './FallingControls';
import { SanctuaryForm } from './SanctuaryForm';
import { DispelMagicForm } from './DispelMagicForm';
import { hasTimedModifier, weaponSizeModifier } from '../../../shared/timed-effects.mjs';
import { HasteActionForm } from './HasteActionForm';
import { RepeatSpellControls, HeatMetalSaveForm } from './RepeatSpellControls';
import { SpellZoneControls } from './SpellZoneControls';
import { InspirationControl, InspiringMagicForm, SpareInspiration } from './InspirationPanels';
import { ReductionControls } from './ReductionControls';
import { ActiveConditions, ConditionControls } from './ConditionControls';
import { canSeeConditionTarget, conditionAttackModifiers } from '../../../shared/conditions.mjs';
import { canMakeLightAttack } from '../../../shared/light-attack.mjs';
import { TimedEffectControls, TimedRollInputs } from './TimedEffectControls';
import { DelayedSpellControls, SpellConditionControls } from './CombatSpellForms';
import { LuckInput } from './LuckInput';
import { watchData } from '../../lib/live-sync';
import { WarlockControls } from './WarlockControls';
import { bondAdvantage, hexActive } from '../../../shared/warlock.mjs';
import { PsiWarriorControls } from './PsiWarriorControls';
import { BarbarianControls } from './BarbarianControls';
import { barbarianAttackAdvantage } from '../../../shared/barbarian.mjs';
import { AbsentPlayerRolls } from './AbsentPlayerRolls';
import { useCallback, useEffect, useState } from 'react';
import { api, endWithConfirmation } from '../../api';
import { Card } from '../../components/ui/Card';
import { MonsterStatBlock } from './MonsterStatBlock';
import { MonsterUsageControls } from './MonsterUsageControls';
import { draconicOriginDamageTypes, hasDraconicOrigin } from '../../../shared/monster-usage.mjs';
import { CombatEquipmentFields, CombatEquipmentForm, equipmentActions, type EquipmentChange } from './CombatEquipment';
import type { Attack, Combatant, CombatResponse } from './battle-types';
import { canKnockOut } from '../../../shared/knockout.mjs';
import { FirstAidForm, KnockOutChoice } from './KnockoutControls';
import { GrazeForm, MasteryChoice, MasteryResultInputs, MasteryStatus, masteryBody, noMasteryResult } from './MasteryControls';
import definitions from '../../../shared/statistics.json' with { type: 'json' };
import { SpellCastForm, SpellResolution, ConcentrationForm, SpellDefenses, canReplaceAttackWithSpell } from './CombatSpellForms';

function acceptResponse(previous: CombatResponse | null, data: CombatResponse) {
  if ((data.battle?.version ?? 0) < (previous?.battle?.version ?? 0)) return previous;
  return previous && JSON.stringify(previous) === JSON.stringify(data) ? previous : data;
}

export function useBattle(gameId: number, sessionId: number) {
  const [response, setResponse] = useState<CombatResponse | null>(null);
  const [error, setError] = useState('');
  const [connectionError, setConnectionError] = useState('');
  const [pending, setPending] = useState(false);
  const refresh = useCallback(async () => {
    const data = await api<CombatResponse>(`/games/${gameId}/battle`);
    setResponse(previous => acceptResponse(previous, data));
  }, [gameId]);
  const previewEquipment = useCallback((change: EquipmentChange) =>
    api<{ attacks: Attack[] }>(`/games/${gameId}/battle/equipment-preview`, change), [gameId]);
  useEffect(() => watchData(() => api<CombatResponse>(`/games/${gameId}/battle`), data => {
    setResponse(previous => acceptResponse(previous, data)); setConnectionError('');
  }, e => setConnectionError(e instanceof Error ? e.message : 'Nie udało się wczytać walki.')), [gameId, sessionId]);
  async function mutate(action: 'start' | 'act' | 'next' | 'end', body: Record<string, unknown> = {}) {
    if (pending || !response) return false;
    setPending(true); setError('');
    try {
      const path = `/games/${gameId}/battle/${action}`, payload = { ...body, sessionId, version: response.battle?.version ?? 0 };
      const data = action === 'end' ? await endWithConfirmation<CombatResponse>(path, payload) : await api<CombatResponse>(path, payload);
      if (!data) return false;
      setResponse(previous => acceptResponse(previous, data)); return true;
    } catch (e) {
      try { await refresh(); } catch { /* Preserve the mutation failure. */ }
      setError(e instanceof Error ? e.message : 'Nie udało się zapisać działania.'); return false;
    } finally { setPending(false); }
  }
  async function retry() {
    try { await refresh(); setError(''); setConnectionError(''); }
    catch (e) { setConnectionError(e instanceof Error ? e.message : 'Nie udało się wczytać walki.'); }
  }
  return { response, error: error || connectionError, pending, mutate, retry, previewEquipment };
}
type Controller = ReturnType<typeof useBattle>;
const signed = (n: number) => n >= 0 ? `+${n}` : String(n);
const attackDamageLabel = (dice: number, sides: number, modifier: number) =>
  dice ? `${dice}k${sides}${modifier ? ` ${signed(modifier)}` : ''}` : String(modifier);
const combatDamageTypes = ['obuchowe', 'kłute', 'cięte', 'kwas', 'zimno', 'ogień', 'błyskawice', 'trucizna', 'nekrotyczne', 'promieniste', 'psychiczne', 'moc', 'grom'];

export function LiveBattle({ controller, onReturnToExploration }: { controller: Controller; onReturnToExploration?: () => void }) {
  const { response, error, pending, mutate } = controller;
  const battle = response?.battle;
  if (!battle || !response) return error ? <p role="alert" className="form-error">{error}</p> : null;
  if (!battle.active) return <BattleSummary controller={controller} onReturnToExploration={onReturnToExploration} />;
  if (battle.initiativeSwaps || battle.initiativeTies) return <InitiativeOrder controller={controller} />;
  const actor = battle.fighters[battle.turn];
  const controls = response.controlledIds.includes(actor.id);
  const canShowTurn = controls && !actor.incapacitated && !actor.unconscious && !actor.knockedOut;
  const giftNote = (gift?: { sourceId: string } | null) => gift ? ` (do końca Szału: ${battle.fighters.find(f => f.id === gift.sourceId)?.name ?? 'dawca'})` : ' (bez tego warunku)';
  const turnBlocked = Boolean(battle.pending || battle.legendaryWindow || battle.fighters.some(f => f.relentlessRagePending));
  return <section aria-label="Aktywna walka">
    <header className="page-heading"><p className="eyebrow">WSPÓLNA WALKA</p><h1>Runda {battle.round}</h1><p role="status">Tura: <strong>{actor.name}</strong> · {controls ? 'Wybierz działanie lub zakończ turę.' : 'Czekasz na działanie uczestnika.'}</p></header>
    {error && <p role="alert" className="form-error">{error}</p>}
    {battle.fighters.filter(f => f.concentrationDC && response.controlledIds.includes(f.id)).map(f => <Card key={`${f.id}-${f.concentrationChecks?.length}`} title="Sprawdzenie koncentracji"><ConcentrationForm actor={f} controller={controller} /></Card>)}
    {response.gm && !battle.delayedSpellDamage?.length && !battle.fighters.some(f => !f.characterId && !f.knockedOut) && <EndBattlePrompt key={`${battle.sessionId}-${battle.startedAt ?? 0}`} controller={controller} />}
    <div className="battle-toolbar">
      {(response.gm || controls && !battle.legendaryWindow) && <button className="primary-button" disabled={pending || Boolean(battle.pending && (battle.legendaryWindow || !response.gm || battle.pending.kind === 'spell' && (battle.pending.delayedDamageId || battle.pending.zoneId)))} onClick={() => { if (!battle.pending || window.confirm('Pominąć nierozstrzygnięte działanie i przejść dalej?')) void mutate('next'); }}>{battle.legendaryWindow ? 'Zamknij akcje legendarne i przejdź dalej' : response.gm ? 'Następna tura' : 'Zakończ turę'}</button>}
      {response.gm && <button className="text-button danger-button" disabled={pending} onClick={() => { if (window.confirm('Zakończyć walkę? Zapisane obrażenia pozostaną na kartach postaci.')) void mutate('end'); }}>Zakończ walkę</button>}
    </div>
    {battle.legendaryWindow && !response.gm && <p role="status">MG rozstrzyga akcje legendarne po zakończonej turze.</p>}
    <AbsentPlayerRolls controller={controller} />
    <MonsterUsageControls controller={controller} />
    {battle.pending?.kind === 'damage' && <Card title={battle.pending.critical ? 'Trafienie krytyczne — obrażenia' : 'Trafienie — obrażenia'}>
      {response.controlledIds.includes(battle.pending.actorId) ? <DamageForm key={`${battle.version}-damage`} controller={controller} /> : <p>Oczekiwanie na rzuty obrażeń atakującego.</p>}
    </Card>}
    {battle.pending?.kind === 'waiting' && <p role="status">GM rozstrzyga działanie potwora.</p>}
    {battle.pending?.kind === 'spell' && <Card title="Rozliczenie czaru">{battle.pending.stage === 'heat-save' ? <HeatMetalSaveForm key={battle.pending.heatSaves?.filter(t => t.resolved).length} controller={controller} /> : <SpellResolution key={`${battle.pending.actorId}-${battle.pending.spellName}-${battle.pending.stage}-${battle.pending.targets.filter(t => t.saved !== undefined).length}`} controller={controller} />}</Card>}
    {battle.pending?.kind === 'spell' && response.gm && <SpellDefenses controller={controller} />}
    <SanctuaryForm key={battle.pending?.kind === 'sanctuary' ? `${battle.pending.targetId}:${battle.pending.stage}` : 'none'} controller={controller} />
    <DispelMagicForm key={battle.pending?.kind === 'dispel' ? battle.pending.effects[0]?.key : 'no-dispel'} controller={controller} />
    <CastingControls key={battle.pending?.kind === 'casting' ? `${battle.pending.id}:${battle.pending.stage}` : 'no-casting'} controller={controller} />
    <MonsterCastingControls controller={controller} />
    <FallingControls controller={controller} />
    <HasteActionForm controller={controller} />
    <RepeatSpellControls controller={controller} />
    <SpellZoneControls controller={controller} />
    <DelayedSpellControls controller={controller} />
    <PsiWarriorControls controller={controller} />
    <SpeciesControls controller={controller} /><BarbarianControls controller={controller} /><BarbarianFeatures controller={controller} /><WarlockControls controller={controller} />
    {battle.reactionsEnabled && <SpellReactions controller={controller} />}
    {battle.pending?.kind === 'request' && !battle.pending.warlockBond && <Card title="Rozstrzygnięcie GM"><p>{battle.fighters.find(f => f.id === battle.pending?.actorId)?.name}: {battle.pending.description}</p>{battle.pending.roll && <p>Wynik k20: {battle.pending.roll}</p>}{response.gm ? <ResolveForm controller={controller} /> : <p>GM rozstrzyga działanie.</p>}</Card>}
    {controls && actor.knockedOut && <p role="status">{actor.name} jest bez przytomności i pomija turę. Zakończ turę, aby przejść dalej.</p>}
    <GrazeForm key={`graze-${battle.version}`} controller={controller} />
    {canShowTurn && !turnBlocked && <FirstAidForm controller={controller} />}
    {canShowTurn && (actor.hp > 0 ? <TurnForm key={`${actor.id}-${battle.round}`} controller={controller} blocked={turnBlocked} /> : !turnBlocked && (actor.characterId && actor.deathFailures < 3 && actor.deathSuccesses < 3 && !actor.action ? <DeathForm controller={controller} /> : <p>Uczestnik jest {actor.deathFailures >= 3 ? 'martwy' : actor.deathSuccesses >= 3 ? 'ustabilizowany' : 'niezdolny do działania'}. Możesz zakończyć turę.</p>))}
    {battle.reactionsEnabled && !turnBlocked && <ProtectionReactionForm controller={controller} excludeActorId={actor.id} />}
    {battle.reactionsEnabled && !turnBlocked && response.controlledIds.some(id => id !== actor.id && battle.fighters.some(f => f.id === id && f.hp > 0 && !f.reaction)) && <ReactionForm controller={controller} />}
    {response.gm && !battle.pending && <details><summary>Rozstrzygnięcie GM: obrażenia lub leczenie</summary><ResolveForm controller={controller} /></details>}
    <div className="session-characters gm-character-row">{battle.fighters.map((f, index) => {
      const statBlock = f.monsterStatBlockId && battle.monsterStatBlocks?.[f.monsterStatBlockId];
      return <div key={f.id} className={index === battle.turn ? 'battle-current' : ''}><Card title={`${index + 1}. ${f.name}`} eyebrow={f.hidden ? 'POTWÓR' : `${f.characterId ? 'POSTAĆ' : 'POTWÓR'} · INICJATYWA ${f.initiative}`}>
      <MasteryStatus fighter={f} fighters={battle.fighters} />
      {f.knockedOut && <p><strong>Ogłuszenie:</strong> istota jest nieprzytomna przy 1 PW. Ocknie się po krótkim odpoczynku, odzyskaniu PW albo udanej pierwszej pomocy.</p>}
      {f.hidden ? <><dl className="gm-vitals"><div><dt>Otrzymane obrażenia</dt><dd>{f.damageTaken ?? 0}</dd></div></dl><ActiveConditions actor={f} /></> : <>
      <ConditionControls controller={controller} actor={f} /><SpellConditionControls controller={controller} actor={f} /><TimedEffectControls controller={controller} actor={f} />
      {f.creatureType && <p>Typ stworzenia: {f.creatureType}</p>}
      <dl className="gm-vitals">{[['PW', `${f.hp} / ${f.maxHp}`], ...(f.ac === null ? [] : [['KP', f.ac]]), ['Tymczasowe PW', f.tempHp], ['Ruch', `${f.moved} / ${f.speed + f.extraMove}`]].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      {f.tempHpChoice && response.controlledIds.includes(f.id) && <p>Masz {f.tempHp} tymczasowych PW{giftNote(f.treeGift)}. Pule się nie sumują. <button type="button" className="text-button" disabled={pending || Boolean(battle.pending)} onClick={() => void mutate('act', { kind: 'temp-hp-choice', actorId: f.id })}>Weź zamiast nich {f.tempHpChoice.amount}{giftNote(f.tempHpChoice.treeGift)}</button></p>}
      <dl className="gm-secondary"><div><dt>Akcja</dt><dd>{f.action || 'Dostępna'}</dd></div><div><dt>Bonusowa</dt><dd>{f.bonus || 'Dostępna'}</dd></div>{battle.reactionsEnabled && <div><dt>Reakcja</dt><dd>{f.reaction || 'Dostępna'}</dd></div>}{f.characterId && f.hp === 0 && <div><dt>Rzuty przeciw śmierci</dt><dd>{f.deathSuccesses} sukcesy / {f.deathFailures} porażki</dd></div>}</dl>
      <dl className="gm-secondary gm-exploration">{definitions.abilities.map(a => <div key={a.id}><dt>Rzut obronny: {a.short}</dt><dd>{f.saves[a.id] == null ? '—' : signed(f.saves[a.id]!)}</dd></div>)}</dl>
      {f.dodge && <p>Unik: ataki widzianych przeciwników mają utrudnienie, a rzuty obronne na Zręczność ułatwienie.</p>}{f.action === 'Atak' && f.attacksLeft > 0 && <p>Pozostałe ataki: {f.attacksLeft}</p>}
      {f.concentration && <p>Koncentracja: {f.concentration}</p>}
      {f.characterId && response.gm && f.deathFailures < 3 && <InspirationControl name={f.name} available={Boolean(f.spellcasting?.species?.heroicInspirationAvailable)} spare={f.spellcasting?.spareInspiration} disabled={pending} onAward={available => mutate('act', { kind: 'award-inspiration', targetId: f.id, available })} onPass={targetId => mutate('act', { kind: 'pass-inspiration', actorId: f.id, targetId })} />}
      {!response.gm && response.controlledIds.includes(f.id) && f.spellcasting?.spareInspiration && <SpareInspiration name={f.name} spare={f.spellcasting.spareInspiration} disabled={pending} onDecide={targetId => mutate('act', { kind: 'pass-inspiration', actorId: f.id, targetId })} />}
      {response.controlledIds.includes(f.id) && f.spellcasting?.inspiringMagic && <InspiringMagicForm magic={f.spellcasting.inspiringMagic} disabled={pending} onChoose={targetId => mutate('act', { kind: 'inspiring-magic', actorId: f.id, targetId, confirmed: true })} />}
      {f.characterId && (response.gm ? <ReductionControls name={f.name} reductions={f.reductions ?? []} disabled={pending || Boolean(battle.pending)} onSubmit={body => mutate('act', { kind: 'reduced-values', targetId: f.id, ...body })} />
        : f.reductions?.map(entry => <p key={entry.stat}>{entry.label}: −{entry.amount} do długiego odpoczynku.</p>))}
      {statBlock && <details className="trait-details"><summary>Karta {statBlock.source} · CR {statBlock.challengeRating}</summary>
        {response.gm && hasDraconicOrigin(statBlock) && <label>Odporność ze smoczego pochodzenia
          <select value={f.draconicDamageType ?? ''} disabled={pending || Boolean(battle.pending)}
            onChange={event => void mutate('act', { kind: 'monster-damage-origin', actorId: f.id, damageType: event.target.value })}>
            <option disabled value="">Wybierz typ obrażeń</option>
            {draconicOriginDamageTypes.map(type => <option key={type}>{type}</option>)}
          </select>
        </label>}
        <MonsterStatBlock monster={statBlock} saves={f.saves} walkingSpeed={f.speed} />
      </details>}
      {f.notes && <details><summary>Ataki i zdolności</summary><p className="item-description">{f.notes}</p></details>}
      </>}
    </Card></div>;
    })}</div>
    <BattleLog key={battle.startedAt} entries={battle.log} />
  </section>;
}

function BattleLog({ entries }: { entries: string[] }) {
  const [expanded, setExpanded] = useState(false);
  const visibleCount = 12;
  const oldestVisible = Math.max(0, entries.length - visibleCount);
  const recent = entries.slice(oldestVisible).reverse();
  return <details open>
    <summary>Dziennik walki</summary>
    <ol className="battle-log" reversed start={entries.length}>
      {recent.map((entry, index) => <li key={entries.length - index}>{entry}</li>)}
    </ol>
    {oldestVisible > 0 && <>
      <button type="button" className="text-button" aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>
        {expanded ? 'Zwiń starsze wpisy' : `Pokaż starsze wpisy (${oldestVisible})`}
      </button>
      {expanded && <ol className="battle-log" reversed start={oldestVisible}>
        {entries.slice(0, oldestVisible).reverse().map((entry, index) => <li key={oldestVisible - index}>{entry}</li>)}
      </ol>}
    </>}
  </details>;
}

function EndBattlePrompt({ controller }: { controller: Controller }) {
  const [dismissed, setDismissed] = useState(false);
  if (dismissed) return null;
  return <div role="alertdialog" aria-labelledby="end-battle-question" className="card"><h2 id="end-battle-question">Na polu bitwy nie ma już potworów zdolnych do walki. Zakończyć walkę?</h2><div className="battle-toolbar"><button className="primary-button" disabled={controller.pending} onClick={() => void controller.mutate('end')}>Tak, zakończ i pokaż podsumowanie</button><button className="text-button" disabled={controller.pending} onClick={() => setDismissed(true)}>Kontynuuj walkę</button></div></div>;
}

function BattleSummary({ controller, onReturnToExploration }: { controller: Controller; onReturnToExploration?: () => void }) {
  const b = controller.response!.battle!;
  const defeated = b.defeatedMonsters ?? [];
  return <section aria-labelledby="battle-summary-title"><header className="page-heading"><p className="eyebrow">WALKA ZAKOŃCZONA</p><h1 id="battle-summary-title">Podsumowanie walki</h1></header>
    {onReturnToExploration && <button className="primary-button battle-start" onClick={onReturnToExploration}>Powrót</button>}
    {controller.error && <p role="alert" className="form-error">{controller.error}</p>}
    <dl className="gm-vitals"><div><dt>Liczba rund</dt><dd>{b.summary?.rounds ?? b.round}</dd></div><div><dt>Pokonane potwory</dt><dd>{b.summary?.defeatedMonsterCount ?? defeated.length}</dd></div><div><dt>Potwory pozostałe na polu bitwy</dt><dd>{b.summary?.remainingMonsterCount ?? b.fighters.filter(f => f.hidden || !f.characterId).length}</dd></div>{Boolean(b.summary?.knockedOutMonsterCount) && <div><dt>W tym ogłuszone</dt><dd>{b.summary!.knockedOutMonsterCount}</dd></div>}</dl>
    <Card title="Postacie po walce"><ul>{b.fighters.filter(f => f.characterId).map(f => <li key={f.id}><strong>{f.name}</strong> · {f.hp}/{f.maxHp} PW{f.deathFailures >= 3 ? ' · Śmierć' : f.hp === 0 || f.knockedOut ? ' · Nieprzytomność' : ''}</li>)}</ul></Card>
    {!!defeated.length && <Card title="Pokonane potwory"><ul>{defeated.map(f => <li key={f.id}>{f.name}{f.damageTaken == null ? '' : ` · ${f.damageTaken} otrzymanych obrażeń`}</li>)}</ul></Card>}
    <BattleLog key={b.startedAt} entries={b.log} />
  </section>;
}

type TurnSlot = 'action' | 'bonus' | 'reaction';

function TurnForm({ controller, blocked }: { controller: Controller; blocked: boolean }) {
  const b = controller.response!.battle!, actor = b.fighters[b.turn];
  const [selected, setSelected] = useState<TurnSlot | 'move' | 'equipment' | 'surge' | null>(null);
  const [multiattackCount, setMultiattackCount] = useState('');
  if (blocked) return null;

  const slow = hasTimedModifier(actor, 'slow');
  const nickAvailable = actor.action === 'Atak' && actor.attacks.some(attack => attack.nick && canMakeLightAttack(actor, attack));
  const attacksRemaining = actor.action === 'Atak' && (actor.attacksLeft > 0 || nickAvailable);
  const movementLeft = Math.max(...Object.values(movementBudgets(actor))) - actor.moved;
  const actionBlocked = slow && Boolean(actor.bonus && actor.bonus !== 'Pominięto');
  const bonusBlocked = slow && Boolean(actor.action && actor.action !== 'Pominięto');
  const equipment = equipmentActions(actor);
  const multiattack = actor.monsterMultiattack;
  const cleave = b.cleave?.actorId === actor.id ? b.cleave : undefined;
  const surge = actor.surgeAction != null;
  const surgeAttacksRemaining = actor.surgeAction === 'Atak' && (Boolean(actor.surgeAttacksLeft) || actor.attacks.some(attack => attack.nick && canMakeLightAttack(actor, attack)));
  const available = [
    { id: 'action', label: 'Akcja', enabled: (!actor.action || attacksRemaining) && !actionBlocked, status: !actor.attacksLeft && nickAvailable ? 'Dostępny atak Nick' : attacksRemaining ? `Pozostałe ataki: ${actor.attacksLeft}` : actor.action || (actionBlocked ? 'Zablokowana przez Slow' : 'Dostępna') },
    { id: 'bonus', label: 'Akcja dodatkowa', enabled: (!actor.bonus || Boolean(actor.monkBonusAttacksLeft)) && !bonusBlocked, status: actor.monkBonusAttacksLeft ? `Pozostałe ciosy: ${actor.monkBonusAttacksLeft}` : actor.bonus || (bonusBlocked ? 'Zablokowana przez Slow' : 'Dostępna') },
    ...(surge ? [{ id: 'surge' as const, label: 'Dodatkowa akcja Action Surge', enabled: !slow && (!actor.surgeAction || surgeAttacksRemaining),
      status: actor.surgeAttacksLeft ? `Pozostałe ataki: ${actor.surgeAttacksLeft}` : actor.surgeAction || 'Dostępna' }] : []),
    { id: 'move', label: 'Ruch', enabled: movementLeft > 0, status: movementLeft > 0 ? `Pozostało ${movementLeft} stóp` : 'Brak ruchu' },
    ...(b.reactionsEnabled ? [{ id: 'reaction' as const, label: 'Reakcja', enabled: !slow && !actor.reaction && !actor.reactionDeferred, status: actor.reaction || (slow ? 'Zablokowana przez Slow' : actor.reactionDeferred ? 'Odłożona' : 'Po wyzwalaczu') }] : []),
    ...(actor.characterId && !actor.wildShape ? [{ id: 'equipment' as const, label: 'Ekwipunek', enabled: equipment.length > 0, status: equipment[0]?.label ?? 'Wykorzystano' }] : []),
  ] as const;

  return <Card title="Działania w turze">
    {multiattack && !actor.action && !actionBlocked && <details>
      <summary>Multiattack</summary>
      <p lang="en">{multiattack.description}</p>
      <form className="stack-form" onSubmit={async event => {
        event.preventDefault();
        if (await controller.mutate('act', { kind: 'monster-multiattack', count: Number(multiattackCount) })) setSelected('action');
      }}>
        {!multiattack.groups && <label>Liczba ataków i użyć zdolności według karty
          <input required type="number" min={1} value={multiattackCount} onChange={event => setMultiattackCount(event.target.value)} />
        </label>}
        <button type="submit" disabled={controller.pending}>Rozpocznij multiatak</button>
      </form>
    </details>}
    {Boolean(actor.actionSurgeUses) && !actor.actionSurgeUsedThisTurn && !slow && <button type="button" disabled={controller.pending} onClick={async () => {
      if (await controller.mutate('act', { kind: 'action-surge' })) setSelected('surge');
    }}>Action Surge ({actor.actionSurgeUses})</button>}
    {!actor.bonus && !bonusBlocked && !actor.wildShape && actor.attacks.some(attack => attack.id === 'unarmed') && (actor.monkMartialArts || Boolean(actor.monkFocus)) && <div className="battle-toolbar">
      {actor.monkMartialArts && <button type="button" disabled={controller.pending} onClick={async () => {
        if (await controller.mutate('act', { kind: 'monk-bonus-attacks', slot: 'bonus', mode: 'martial-arts' })) setSelected('bonus');
      }}>Cios bez broni (akcja dodatkowa)</button>}
      {Boolean(actor.monkFocus) && <button type="button" disabled={controller.pending} onClick={async () => {
        if (await controller.mutate('act', { kind: 'monk-bonus-attacks', slot: 'bonus', mode: 'flurry' })) setSelected('bonus');
      }}>Grad ciosów ({actor.monkFlurryAttacks} ciosy, {actor.monkFocus}/{actor.monkFocusMax} pkt. skupienia)</button>}
    </div>}
    {actor.canBondPact && !actor.bonus && !bonusBlocked && !actor.wildShape && <PactWeaponForm controller={controller} actor={actor} />}
    {cleave && <details><summary>Cleave · atak na drugi cel</summary>
      <TurnActionForm key={cleave.targetId} controller={controller} slot="action" cleave={cleave} />
    </details>}
    <div className="battle-turn-options" role="group" aria-label="Rodzaj działania">{available.map(option =>
      <button type="button" key={option.id} disabled={controller.pending || !option.enabled} aria-pressed={option.enabled && selected === option.id} onClick={() => setSelected(option.id)}>
        <strong>{option.label}</strong><small>{option.status}</small>
      </button>
    )}</div>
    {available.filter(option => option.enabled).map(({ id }) => <div className="battle-turn-panel" key={id} hidden={selected !== id}>
      {id === 'move' ? <MoveForm controller={controller} /> : id === 'equipment' ? selected === id && <CombatEquipmentForm actor={actor} controller={controller} /> : <TurnActionForm controller={controller} slot={id === 'surge' ? 'action' : id} useActionSurge={id === 'surge'} />}
    </div>)}
  </Card>;
}

function PactWeaponForm({ controller, actor }: { controller: Controller; actor: Combatant }) {
  const [chosen, setChosen] = useState('');
  const eligible = actor.attacks.filter(attack => attack.pactEligible && !attack.pact);
  if (!eligible.length) return null;
  const attackId = eligible.some(attack => attack.id === chosen) ? chosen : eligible[0].id;
  return <details>
    <summary>Zwiąż broń paktu (akcja dodatkowa)</summary>
    <form className="stack-form" onSubmit={event => {
      event.preventDefault();
      void controller.mutate('act', { kind: 'pact-weapon', slot: 'bonus', attackId, confirmedPact: true });
    }}>
      <label>Broń<select value={attackId} onChange={event => setChosen(event.target.value)}>
        {eligible.map(attack => <option key={attack.id} value={attack.id}>{attack.name}</option>)}
      </select></label>
      <label><input type="checkbox" required />Potwierdzam z MG, że to przywołana broń wręcz albo broń magiczna, którą mogę związać.</label>
      <button type="submit" disabled={controller.pending}>Zwiąż broń</button>
    </form>
  </details>;
}

function TurnActionForm({ controller, slot, opportunityActor, useActionSurge = false, cleave }: {
  controller: Controller; slot: TurnSlot; opportunityActor?: Combatant; useActionSurge?: boolean; cleave?: NonNullable<CombatResponse['battle']>['cleave'];
}) {
  const { response, pending, mutate, previewEquipment } = controller;
  const b = response!.battle!, current = b.fighters[b.turn];
  const actor = opportunityActor ?? (useActionSurge ? { ...current, action: current.surgeAction ?? '', attacksLeft: current.surgeAttacksLeft ?? 0, attackSpellsUsed: current.surgeAttackSpellsUsed } : current);
  const [weaponPickerOpen, setWeaponPickerOpen] = useState(false);
  const [weaponChange, setWeaponChange] = useState<EquipmentChange | null>(null);
  const [weaponTiming, setWeaponTiming] = useState<'before' | 'after'>('before');
  const [preview, setPreview] = useState<{ key: string; equipment: string; attacks?: Attack[]; error?: string } | null>(null);
  const previewKey = weaponPickerOpen && weaponChange && weaponTiming === 'before' ? JSON.stringify(weaponChange) : '';
  const equipment = JSON.stringify(actor.attacks);
  useEffect(() => {
    if (!previewKey) return;
    let current = true;
    previewEquipment(JSON.parse(previewKey)).then(({ attacks }) => {
      if (current) setPreview({ key: previewKey, equipment, attacks });
    }).catch(e => {
      if (current) setPreview({ key: previewKey, equipment, error: e instanceof Error ? e.message : 'Nie można zmienić broni.' });
    });
    return () => { current = false; };
  }, [previewEquipment, previewKey, equipment]);
  const currentPreview = preview?.key === previewKey && preview.equipment === equipment ? preview : null;
  const attackChoices = currentPreview?.attacks ?? actor.attacks;
  const onlyNick = !cleave && slot === 'action' && actor.action === 'Atak' && actor.attacksLeft === 0;
  const monkBonus = slot === 'bonus' && Boolean(actor.monkBonusAttacksLeft);
  const multiattackGroups = actor.multiattack?.groups;
  const availableAttacks = attackChoices.filter(attack => {
    if (cleave) return attack.id === cleave.attackId;
    if (opportunityActor) return attack.melee;
    if (slot === 'bonus') return monkBonus ? attack.id === 'unarmed' : canMakeLightAttack(actor, attack);
    if (multiattackGroups) return multiattackGroups.some(group => group.count > 0 && group.ids.includes(attack.id));
    if (onlyNick || actor.pactAttackOnly && (!attack.pact || attack.id !== actor.pactAttackOnly)) return Boolean(attack.nick && canMakeLightAttack(actor, attack));
    return true;
  });
  const canAttack = Boolean(opportunityActor) || slot !== 'reaction' && (actor.characterId || multiattackGroups ? availableAttacks.length > 0 : slot === 'action');
  const [chosenKind, setKind] = useState(canAttack ? 'attack' : 'request');
  const [useStrength, setUseStrength] = useState(false);
  const [preferNick, setPreferNick] = useState(true);
  const [mastery, setMastery] = useState('');
  const [chosenAttackId, setAttackId] = useState('');
  const [selectedTarget, setTargetId] = useState('');
  const targetId = opportunityActor ? current.id : selectedTarget;
  const [confirmedOpportunity, setConfirmedOpportunity] = useState(false);
  const [confirmedCleave, setConfirmedCleave] = useState(false);
  const [roll, setRoll] = useState('');
  const [roll2, setRoll2] = useState('');
  const [advantage, setAdvantage] = useState(false);
  const [reckless, setReckless] = useState(false);
  const [brutal, setBrutal] = useState(false);
  const [manualDisadvantage, setManualDisadvantage] = useState(false);
  const [description, setDescription] = useState('');
  const [sizeWeaponConfirmed, setSizeWeaponConfirmed] = useState(false);
  const [within5Feet, setWithin5Feet] = useState(false), [attackRange, setAttackRange] = useState(actor.characterId ? 'auto' : '');
  const [timedRolls, setTimedRolls] = useState<Record<string, number>>({});
  const [monsterAttack, setMonsterAttack] = useState<Attack>({ id: 'monster', name: 'Atak potwora', bonus: 0, dice: 1, sides: 6, damageBonus: 0, type: '', light: false });
  const drawnAttack = weaponPickerOpen && weaponTiming === 'before' && weaponChange?.change === 'equip' ? availableAttacks.find(a => a.id === String(weaponChange.itemId)) : undefined;
  const monsterPreset = !actor.characterId && (multiattackGroups || chosenAttackId !== monsterAttack.id)
    ? availableAttacks.find(a => a.id === chosenAttackId) ?? availableAttacks[0]
    : undefined;
  const attack = actor.characterId ? availableAttacks.find(a => a.id === chosenAttackId) ?? drawnAttack ?? availableAttacks[0] : monsterPreset ?? monsterAttack;
  const showAttackRange = Boolean(actor.characterId || !monsterPreset || monsterPreset.chooseRange);
  const attackId = attack?.id ?? '';
  const replacedMastery = actor.fighter?.tacticalMaster && attack?.mastery && mastery !== attack.mastery && !cleave && !onlyNick ? mastery : '';
  const nickAvailable = !cleave && !replacedMastery && slot === 'action' && actor.action === 'Atak' && attack?.nick && canMakeLightAttack(actor, attack);
  const useNick = Boolean(nickAvailable && (onlyNick || preferNick));
  const lightAttack = slot === 'bonus' && !monkBonus || useNick;
  const target = b.fighters.find(f => f.id === targetId);
  const canReckless = Boolean(actor.rageProfile?.recklessAttack && !actor.attackRollMade);
  const selectedReckless = canReckless && reckless;
  const effectiveAbility = useStrength && attack?.finesse ? 'str' : attack?.ability;
  const automaticAdvantage = barbarianAttackAdvantage({ ...actor, recklessActive: actor.recklessActive || selectedReckless }, target, effectiveAbility);
  const conditionModifiers = conditionAttackModifiers(actor, target, { within5Feet });
  const hint = opportunityActor ? undefined : b.attackHints?.[targetId];
  const effectiveAdvantage = !brutal && (hint?.advantage || conditionModifiers.advantage || target?.spellConditions?.some(e => ['paralyzed', 'guiding-bolt'].includes(e.kind)) || advantage || automaticAdvantage || bondAdvantage(actor, target));
  const dodged = Boolean(target?.dodge && canSeeConditionTarget(target, actor));
  const disadvantage = Boolean(hint?.disadvantage || conditionModifiers.disadvantage || actor.spellConditions?.some(e => ['poisoned', 'enfeebled-miss'].includes(e.kind) || e.kind === 'enfeebled' && effectiveAbility === 'str') || attack?.disadvantage || bondAdvantage(target, actor) || dodged || target?.attackDisadvantage || manualDisadvantage || actor.mockery);
  const choices = [
    ...(canAttack ? [{ id: 'attack', label: 'Atak' }] : []),
    ...(slot === 'action' ? [{ id: 'dash', label: 'Zryw' }, { id: 'dodge', label: 'Unik' }, { id: 'disengage', label: 'Wycofanie' }, { id: 'help', label: 'Pomoc' }] : []),
    ...(slot === 'action' && actor.breathWeaponMax && !onlyNick && !actor.pactAttackOnly ? [{ id: 'breath-weapon', label: 'Broń Oddechowa' }] : []),
    ...(!useActionSurge && !actor.rage && actor.spellcasting?.spells.some(s => s.action === slot) ? [{ id: 'spell', label: 'Rzuć czar' }] : []),
    ...(slot === 'action' && actor.spellcasting?.spells.some(spell => canReplaceAttackWithSpell(actor, spell)) ? [{ id: 'replace-spell', label: 'Zastąp atak czarem' }] : []),
    ...(slot === 'action' && actor.multiattack && actor.multiattack.manual > 0 && actor.attacksLeft > 0 ? [{ id: 'monster-multiattack-step', label: 'Rozlicz składnik ręcznie' }] : []),
    ...(slot === 'bonus' && actor.secondWindMax ? [{ id: 'second-wind', label: 'Drugi oddech' }] : []),
    ...(slot === 'bonus' && actor.adrenalineRushMax ? [{ id: 'adrenaline-rush', label: 'Adrenaline Rush' }] : []),
    ...(slot === 'bonus' && actor.draconicFlightAvailable ? [{ id: 'draconic-flight', label: 'Lot Smoka' }] : []),
    ...(slot === 'reaction' && actor.protectionAvailable && !actor.reaction && !actor.reactionDeferred ? [{ id: 'protection', label: 'Ochrona' }] : []),
    { id: 'request', label: 'Zdolność / inne' },
  ];
  const continuingAttack = slot === 'action' && actor.action === 'Atak';
  const availableChoices = opportunityActor || cleave || monkBonus ? choices.filter(choice => choice.id === 'attack')
    : continuingAttack ? choices.filter(choice => ['attack', 'breath-weapon', 'replace-spell', 'monster-multiattack-step'].includes(choice.id))
    : useActionSurge ? choices.filter(choice => choice.id !== 'request') : choices;
  const kind = availableChoices.some(choice => choice.id === chosenKind) ? chosenKind : availableChoices[0]?.id;
  return <>
    {actor.multiattack && actor.monsterMultiattack && <details>
      <summary>Zasady Multiattack · pozostało {actor.attacksLeft}</summary>
      <p lang="en">{actor.monsterMultiattack.description}</p>
    </details>}
    {actor.spellcasting && !actor.spellcasting.spells.length && actor.spellcasting.slots.length > 0 && <p>Brak wybranych czarów. Przygotuj je na karcie postaci w zakładce Statystyki.</p>}
    <div className="battle-action-choices" role="group" aria-label="Wybierz działanie">{availableChoices.map(choice => <button type="button" className={kind === choice.id ? 'primary-button' : 'text-button'} aria-pressed={kind === choice.id} disabled={pending} key={choice.id} onClick={() => setKind(choice.id)}>{choice.label}</button>)}</div>
    {kind === 'spell' || kind === 'replace-spell' ? <SpellCastForm key={kind} controller={controller} actor={actor} slot={slot}
      replaceAttack={kind === 'replace-spell'} useActionSurge={useActionSurge} /> : kind === 'protection' ? <ProtectionReactionForm controller={controller} actorId={actor.id} inline /> : kind && <form className="stack-form" onSubmit={async e => {
    e.preventDefault();
    if (kind === 'attack' && previewKey && !currentPreview?.attacks) return;
    const ok = await mutate('act', { kind, slot, useActionSurge, cleave: Boolean(cleave), confirmedCleave, attackId, brutal, useNick, ...(replacedMastery && { mastery: replacedMastery }), ...halflingFields(e.currentTarget), reckless: !opportunityActor && kind === 'attack' && selectedReckless, ...(useStrength && attack?.finesse ? { ability: 'str' } : {}), targetId, attackRange: opportunityActor || cleave ? 'melee' : attackRange, within5Feet, ...timedRolls, roll: roll ? Number(roll) : null, roll2: roll2 ? Number(roll2) : null, advantage, disadvantage: manualDisadvantage, description, sizeWeaponConfirmed, ...(opportunityActor && { actorId: actor.id, opportunityAttack: true, confirmedOpportunity }), ...(kind === 'attack' && !actor.characterId && !monsterPreset ? { attack: monsterAttack } : {}), ...(kind === 'attack' && slot === 'action' && weaponPickerOpen && weaponChange ? { weaponChange: { ...weaponChange, timing: weaponTiming } } : {}) });
    if (ok) { setRoll(''); setRoll2(''); setMastery(''); setDescription(''); setWeaponChange(null); setWeaponPickerOpen(false); }
  }}>
    {kind === 'attack' && <>
      {slot === 'action' && actor.characterId && !actor.wildShape && !cleave && <>
        <button type="button" className="text-button" aria-expanded={weaponPickerOpen} onClick={() => setWeaponPickerOpen(!weaponPickerOpen)}>Dobądź lub schowaj broń przy ataku</button>
        {weaponPickerOpen && <fieldset><legend>Jedna zmiana broni w ramach tego ataku</legend>
          <label>Kiedy<select value={weaponTiming} onChange={e => setWeaponTiming(e.target.value === 'after' ? 'after' : 'before')}><option value="before">Przed atakiem</option><option value="after">Po ataku</option></select></label>
          <CombatEquipmentFields characterId={actor.characterId} selected={weaponChange} weaponsOnly onChange={change => { setWeaponChange(change); setAttackId(''); }} />
          {currentPreview?.error && <p role="alert" className="form-error">{currentPreview.error}</p>}
        </fieldset>}
      </>}
      <HalflingLuck species={actor.species} />
      <TimedRollInputs actor={actor} values={timedRolls} onChange={setTimedRolls} />
      {target && <label className="battle-check"><input type="checkbox" checked={within5Feet} onChange={e => setWithin5Feet(e.target.checked)} />MG: atak z odległości do 5 stóp (Prone / trafienie w bezbronnego).</label>}
      {!!actor.rageProfile?.brutalDice && <label className="battle-check"><input type="checkbox" checked={brutal} onChange={e => setBrutal(e.target.checked)} />Brutal Strike: zrezygnuj z ułatwienia jednego ataku STR (Reckless Attack, bez utrudnienia).</label>}
      {canReckless && <label className="battle-check"><input type="checkbox" checked={reckless} onChange={e => setReckless(e.target.checked)} />Reckless Attack — wybór przy pierwszym rzucie na atak. Ataki z Siły i ataki przeciwko tobie mają ułatwienie do początku twojej następnej tury.</label>}
      {automaticAdvantage && <p>Reckless Attack: automatyczne ułatwienie tego ataku.</p>}
      {!actor.characterId && availableAttacks.length > 0 && <label>Atak potwora
        <select value={attackId} onChange={e => { setAttackId(e.target.value); setAttackRange(''); }}>
          {availableAttacks.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
          {!multiattackGroups && <option value={monsterAttack.id}>Wpisz atak ręcznie</option>}
        </select>
      </label>}
      {monsterPreset && <div>
        <p>{signed(monsterPreset.bonus)} do trafienia · {attackDamageLabel(monsterPreset.dice, monsterPreset.sides, monsterPreset.damageBonus)} ({monsterPreset.type})
          {monsterPreset.extraDamage && ` + ${attackDamageLabel(monsterPreset.extraDamage.dice, monsterPreset.extraDamage.sides, monsterPreset.extraDamage.modifier ?? 0)} (${monsterPreset.extraDamage.type})`}
        </p>
        <details><summary>Opis ataku z karty</summary><p>{monsterPreset.description}</p></details>
      </div>}
      {attack?.melee && (!attack.chooseRange || attackRange !== 'ranged') && <p>{monsterPreset ? 'Zasięg wręcz' : 'Zasięg broni'}: {attack.reach ?? 5} stóp (MG potwierdza położenie celu).</p>}
      {monsterPreset?.range && (!monsterPreset.chooseRange || attackRange !== 'melee') && <p>Zasięg dystansowy: {monsterPreset.range}{monsterPreset.longRange && `/${monsterPreset.longRange}`} stóp.</p>}
      {attack?.finesse && <label className="battle-check"><input type="checkbox" checked={useStrength} onChange={e => setUseStrength(e.target.checked)} />Użyj Siły (atak {signed(attack.strengthBonus ?? 0)}, obrażenia {signed((lightAttack ? attack.strengthLightDamageBonus : undefined) ?? attack.strengthDamageBonus ?? 0)})</label>}
      {nickAvailable && !onlyNick && <label className="battle-check"><input type="checkbox" checked={preferNick} onChange={e => setPreferNick(e.target.checked)} />Użyj dodatkowego ataku Nick</label>}
      {actor.rage && attack && <p>{effectiveAbility === 'str'
        ? `Szał doliczy +${actor.rageProfile?.damage} do obrażeń przy trafieniu.`
        : 'Premia Szału dotyczy ataków bronią lub bez broni opartych na Sile.'}</p>}
      {actor.characterId ? <label>Broń<select required value={attackId} onChange={e => setAttackId(e.target.value)}>{availableAttacks.map(a => <option key={a.id} value={a.id}>{a.name} · atak {signed(a.bonus)} · {a.dice ? `${a.dice}k${a.sides}` : ''}{signed((lightAttack ? a.lightDamageBonus : undefined) ?? a.damageBonus)}</option>)}</select></label> : !monsterPreset && <>
        <label>Nazwa ataku<input required maxLength={80} value={monsterAttack.name} onChange={e => setMonsterAttack({ ...monsterAttack, name: e.target.value })} /></label>
        <div className="battle-fields">{(['bonus', 'dice', 'sides', 'damageBonus'] as const).map(field => <label key={field}>{({ bonus: 'Premia ataku', dice: 'Liczba kości', sides: 'Ściany kości', damageBonus: 'Premia obrażeń' })[field]}<input required type="number" min={field === 'dice' || field === 'sides' ? 0 : -30} max={field === 'bonus' ? 40 : field === 'dice' ? 20 : 100} value={monsterAttack[field]} onChange={e => setMonsterAttack({ ...monsterAttack, [field]: Number(e.target.value) })} /></label>)}</div>
        <label>Typ obrażeń<select required={Boolean(target?.rage)} value={monsterAttack.type} onChange={e => setMonsterAttack({ ...monsterAttack, type: e.target.value })}>
          <option value="">Wybierz typ obrażeń</option>
          {combatDamageTypes.map(type => <option key={type}>{type}</option>)}
          <option value="wg opisu potwora">Typ nieokreślony</option>
        </select></label>
        {target?.rage && <small>Szał zmniejsza obrażenia obuchowe, kłute i cięte o połowę po wybraniu typu.</small>}
      </>}
      {attack && !cleave && <MasteryChoice actor={onlyNick ? { ...actor, fighter: undefined } : actor} attack={attack} value={replacedMastery} onChange={setMastery} />}
      {opportunityActor ? <label className="battle-check"><input type="checkbox" required checked={confirmedOpportunity} onChange={e => setConfirmedOpportunity(e.target.checked)} />MG potwierdza, że widzisz {current.name}, a istota opuszcza zasięg własnym ruchem bez Wycofania.</label>
        : <label>Cel<select required value={targetId} onChange={e => setTargetId(e.target.value)}><option value="">Wybierz cel</option>{b.fighters.filter(f => f.id !== actor.id && f.id !== cleave?.targetId && (f.hidden || f.deathFailures < 3)).map(f => <option key={f.id} value={f.id}>{f.name}{f.ac == null ? '' : ` · KP ${f.ac}`}</option>)}</select></label>}
      {cleave && <label className="battle-check"><input type="checkbox" required checked={confirmedCleave} onChange={e => setConfirmedCleave(e.target.checked)} />Drugi cel jest w zasięgu broni i do 5 stóp od pierwszego celu (potwierdzone z MG).</label>}
      <label>Wynik k20 (bez premii)<input required type="number" min={1} max={20} value={roll} onChange={e => setRoll(e.target.value)} /></label>
      <label className="battle-check"><input type="checkbox" checked={advantage} onChange={e => setAdvantage(e.target.checked)} />Ułatwienie (ustalone z GM)</label>
      <label className="battle-check"><input type="checkbox" checked={manualDisadvantage} onChange={e => setManualDisadvantage(e.target.checked)} />Utrudnienie sytuacyjne (ustalone z GM)</label>
      {Boolean(attack?.disadvantage || bondAdvantage(target, actor) || dodged || target?.attackDisadvantage) && <p>Atak wymaga utrudnienia z powodu broni, pancerza lub sytuacji celu.</p>}
      {hint?.advantage && <p>Wcześniejszy efekt (np. Vex) daje ułatwienie temu atakowi.</p>}
      {hint?.disadvantage && <p>Wcześniejszy efekt (np. Sap) utrudnia ten atak.</p>}
      {disadvantage && effectiveAdvantage && <p>Ułatwienie i utrudnienie znoszą się. Użyj jednego k20.</p>}
      {disadvantage !== effectiveAdvantage && <label>Drugi k20 · {disadvantage ? 'utrudnienie' : 'ułatwienie'}<input required type="number" min={1} max={20} value={roll2} onChange={e => setRoll2(e.target.value)} /></label>}
    </>}
    {kind === 'second-wind' && <><p>Odzyskujesz 1k10 + {actor.level} PW. Pozostałe użycia: {actor.secondWindUses ?? 0} / {actor.secondWindMax}.</p><label>Wynik k10<input required type="number" min={1} max={10} value={roll} onChange={e => setRoll(e.target.value)} /></label></>}
    {kind === 'adrenaline-rush' && <p>Wykonujesz Zryw i zyskujesz tymczasowe PW równe premii z biegłości. Pozostałe użycia: {actor.adrenalineRushUses ?? 0} / {actor.adrenalineRushMax}.</p>}
    {kind === 'breath-weapon' && <p>Obrażenia: {actor.breathWeaponDamage}k10 ({actor.breathWeaponType}), ST rzutu: {actor.breathWeaponDC ?? '—'}. Pozostałe użycia: {actor.breathWeaponUses ?? 0} / {actor.breathWeaponMax}. GM rozstrzygnie obszar i rzuty obronne.</p>}
    {kind === 'draconic-flight' && <p>Zyskujesz szybkość lotu {actor.speed} stóp na 10 minut. Możesz użyć tej cechy raz na długi odpoczynek.</p>}
    {kind === 'attack' && showAttackRange && !cleave && <label>Typ ataku dla osłon<select required value={attackRange} onChange={e => setAttackRange(e.target.value)}><option value="">MG: wybierz typ</option>{actor.characterId && <option value="auto">Według broni</option>}<option value="melee">Atak wręcz (potwierdza MG)</option><option value="ranged">Atak dystansowy / rzut bronią</option></select></label>}{kind === 'attack' && weaponSizeModifier(actor) !== 0 && <label className="battle-check"><input type="checkbox" checked={sizeWeaponConfirmed} onChange={e => setSizeWeaponConfirmed(e.target.checked)} />MG potwierdza powiększoną/pomniejszoną broń lub Unarmed Strike (dla bestii i potworów).</label>}{(kind === 'request' || kind === 'monster-multiattack-step') && <><label>Opis czaru / zdolności, cel i oczekiwany efekt<textarea required maxLength={1000} value={description} onChange={e => setDescription(e.target.value)} /></label><label>Wynik k20 (jeśli GM wymaga rzutu)<input type="number" min={1} max={20} value={roll} onChange={e => setRoll(e.target.value)} /></label></>}
    {slot === 'bonus' && <p>Akcja bonusowa wymaga odpowiedniej zdolności. Atak inną lekką bronią jest dostępny po ataku lekką bronią w tej turze.</p>}
    <div className="battle-toolbar"><button className="primary-button" disabled={pending || (kind === 'attack' && (!attack || Boolean(previewKey && !currentPreview?.attacks)))}>Użyj wybranej opcji</button>{!cleave && (continuingAttack && !onlyNick || monkBonus) && <button type="button" className="text-button" disabled={pending} onClick={() => void mutate('act', { kind: 'skip', slot, useActionSurge })}>Zakończ pozostałe ataki</button>}</div>
  </form>}</>;
}

function movementBudgets(actor: import('./battle-types').Combatant) {
  return {
    walk: actor.speed + actor.extraMove,
    fly: (actor.flySpeed ?? 0) + (actor.extraFlyMove ?? 0),
    climb: (actor.climbSpeed ?? 0) + (actor.extraClimbMove ?? 0),
    swim: actor.swimSpeed ? actor.swimSpeed + actor.extraMove : 0,
  };
}

function MoveForm({ controller }: { controller: Controller }) {
  const b = controller.response!.battle!, actor = b.fighters[b.turn];
  const [feet, setFeet] = useState('');
  const [terrainFeet, setTerrainFeet] = useState('0');
  const [movementMode, setMovementMode] = useState<keyof ReturnType<typeof movementBudgets>>('walk');
  const [confirmedGrounded, setConfirmedGrounded] = useState(false);
  const [confirmedFearSafe, setConfirmedFearSafe] = useState(false);
  const [confirmedDragExempt, setConfirmedDragExempt] = useState(false);
  const [draggedIds, setDraggedIds] = useState<string[]>([]);
  const moveBudget = movementBudgets(actor)[movementMode];
  return <form className="stack-form" onSubmit={async e => {
    e.preventDefault();
    if (await controller.mutate('act', { kind: 'move', feet: Number(feet), terrainFeet: Number(terrainFeet), movementMode, confirmedGrounded, confirmedFearSafe, confirmedDragExempt, draggedIds })) {
      setFeet('');
      setTerrainFeet('0');
    }
  }}>
    <label>Ruch w stopach (pozostało {Math.max(0, moveBudget - actor.moved)})<input required type="number" min={1} max={Math.max(1, moveBudget - actor.moved)} value={feet} onChange={e => setFeet(e.target.value)} /></label>
    <label>Stopy ruchu w trudnym terenie (MG ustala przebieg drogi)<input required type="number" min={0} max={Number(feet) || 999} value={terrainFeet} onChange={e => setTerrainFeet(e.target.value)} /></label>
    <label>Tryb ruchu<select value={movementMode} onChange={e => setMovementMode(e.target.value as typeof movementMode)}><option value="climb">Wspinaczka ({actor.climbSpeed ?? 0} stóp)</option><option value="swim">Pływanie ({actor.swimSpeed ?? 0} stóp)</option><option value="walk">Chód</option><option value="fly">Lot ({actor.flySpeed ?? 0} stóp)</option></select></label>
    <label className="battle-check"><input type="checkbox" checked={confirmedGrounded} onChange={e => setConfirmedGrounded(e.target.checked)} />MG potwierdza lądowanie przed przejściem do chodu.</label>
    <label className="battle-check"><input type="checkbox" checked={confirmedFearSafe} onChange={e => setConfirmedFearSafe(e.target.checked)} />MG potwierdza: ruch nie zbliża do żadnego źródła Frightened.</label>{b.fighters.filter(f => f.conditionSources?.some(e => e.kind === 'grappled' && e.sourceId === actor.id)).map(f => <label key={f.id}><input type="checkbox" checked={draggedIds.includes(f.id)} onChange={e => setDraggedIds(e.target.checked ? [...draggedIds, f.id] : draggedIds.filter(id => id !== f.id))} />Przeciągnij {f.name} (+1 stopa kosztu na stopę)</label>)}<label><input type="checkbox" checked={confirmedDragExempt} onChange={e => setConfirmedDragExempt(e.target.checked)} />MG potwierdza wyjątek kosztu przeciągania: Tiny lub co najmniej dwa rozmiary mniejszy.</label>
    <button className="primary-button" disabled={controller.pending || moveBudget <= actor.moved}>Wykonaj ruch</button>
  </form>;
}

export function DamageForm({ controller }: { controller: Controller }) {
  const [enfeeblementRoll, setEnfeeblementRoll] = useState('');
  const [sizeRolls, setSizeRolls] = useState<string[]>([]);
  const [speciesDamage, setSpeciesDamage] = useState<SpeciesDamageChoice>({});
  const [barbarianDamage, setBarbarianDamage] = useState<BarbarianDamage>({});
  const [hexEnfeeblementRoll, setHexEnfeeblementRoll] = useState(''), [psiEnfeeblementRoll, setPsiEnfeeblementRoll] = useState('');
  const [hexRolls, setHexRolls] = useState<string[]>([]);
  const p = controller.response!.battle!.pending!;
  const [rolls, setRolls] = useState<string[]>([]);
  const [extraDamageRolls, setExtraDamageRolls] = useState<string[]>([]);
  const [sneakEnabled, setSneakEnabled] = useState(false);
  const [sneakAllyId, setSneakAllyId] = useState('');
  const [sneakRolls, setSneakRolls] = useState<string[]>([]);
  const [psiRoll, setPsiRoll] = useState('');
  const [psiConfirmed, setPsiConfirmed] = useState(false);
  const [knockOut, setKnockOut] = useState(false);
  const [mastery, setMastery] = useState(noMasteryResult);
  const b = controller.response!.battle!;
  if (p.kind !== 'damage') return null;
  const actor = b.fighters.find(f => f.id === p.actorId)!;
  const count = p.attack.dice * (p.critical ? 2 : 1);
  const extraDamage = p.attack.extraDamage;
  const extraCount = (extraDamage?.dice ?? 0) * (p.critical ? 2 : 1);
  const sneakCount = (p.sneakAttack?.dice ?? 0) * (p.critical ? 2 : 1);
  return <form className="stack-form" onSubmit={e => {
    e.preventDefault();
    void controller.mutate('act', {
      kind: 'damage', ...(canKnockOut(p) && { knockOut }), ...masteryBody(p.attack.mastery, mastery), ...speciesDamage, ...barbarianDamage,
      sizeRolls: sizeRolls.map(Number), hexRolls: hexRolls.map(Number),
      hexEnfeeblementRoll: Number(hexEnfeeblementRoll), psiEnfeeblementRoll: Number(psiEnfeeblementRoll), enfeeblementRoll: Number(enfeeblementRoll),
      ...(psiRoll ? { psiRoll: Number(psiRoll), psiConfirmed } : {}),
      rolls: Array.from({ length: count }, (_, i) => Number(rolls[i])),
      ...(extraDamage && { extraDamageRolls: Array.from({ length: extraCount }, (_, i) => Number(extraDamageRolls[i])) }),
      ...(sneakEnabled && { sneakAttackAllyId: sneakAllyId, sneakAttackRolls: Array.from({ length: sneakCount }, (_, i) => Number(sneakRolls[i])) }),
    });
  }}>
    <BarbarianDamageInputs actor={actor} p={p} value={barbarianDamage} onChange={setBarbarianDamage} /><SpeciesDamageInputs critical={p.critical} actor={actor} value={speciesDamage} onChange={setSpeciesDamage} />
    {p.sneakAttack && <fieldset><legend>Sneak Attack · {sneakCount}k6</legend>
      <label className="battle-check"><input type="checkbox" checked={sneakEnabled} onChange={e => setSneakEnabled(e.target.checked)} />Dodaj obrażenia Sneak Attack</label>
      {sneakEnabled && <>
        {!p.sneakAttack.withAdvantage && <label>Sojusznik w 5 stopach od celu (potwierdza MG)
          <select required value={sneakAllyId} onChange={e => setSneakAllyId(e.target.value)}><option value="">Wybierz sojusznika</option>
            {b.fighters.filter(f => p.sneakAttack!.allyIds.includes(f.id)).map(f => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>
        </label>}
        <div className="battle-fields">{Array.from({ length: sneakCount }, (_, i) => <label key={i}>Sneak Attack k6 ({i + 1})
          <input required type="number" min={1} max={6} value={sneakRolls[i] ?? ''} onChange={e => setSneakRolls(old => { const next = [...old]; next[i] = e.target.value; return next; })} />
        </label>)}</div>
      </>}
    </fieldset>}
    {actor.spellConditions?.some(e => e.kind === 'enfeebled') && <>
    {hexActive(actor, b.fighters.find(f => f.id === p.targetId)!) && <label>Redukcja obrażeń Hex: k8<input required type="number" min={1} max={8} value={hexEnfeeblementRoll} onChange={e => setHexEnfeeblementRoll(e.target.value)} /></label>}
    {psiRoll && <label>Redukcja Psionic Strike: k8<input required type="number" min={1} max={8} value={psiEnfeeblementRoll} onChange={e => setPsiEnfeeblementRoll(e.target.value)} /></label>}
    </>}
    <p>{p.attack.name}: {attackDamageLabel(count, p.attack.sides, p.attack.damageBonus)} ({p.attack.type}).{count > 0 && ' Podaj same wyniki kości.'}</p>
    {Boolean(p.sizeModifier) && <fieldset><legend>{p.sizeModifier! > 0 ? 'Enlarge: dodatkowe k4' : 'Reduce: odejmij k4 (minimum 1 przed odpornościami)'}</legend>{Array.from({ length: p.sizeModifier! > 0 && p.critical ? 2 : 1 }, (_, i) => <label key={i}>k4<input required type="number" min={1} max={4} value={sizeRolls[i] ?? ''} onChange={e => setSizeRolls(old => { const next = [...old]; next[i] = e.target.value; return next; })} /></label>)}</fieldset>}
    {!!actor.psiMax && !actor.psiStrikeUsed && !!actor.psiUses && p.attack.id !== 'unarmed' && <fieldset><legend>Psionic Strike (opcjonalnie)</legend><p>Raz na twoją turę: dodatkowe k{actor.psiSides} + INT obrażeń mocy.</p><label>Wynik kości<input type="number" min={1} max={actor.psiSides} value={psiRoll} onChange={e => setPsiRoll(e.target.value)} /></label>{psiRoll && <label><input required type="checkbox" checked={psiConfirmed} onChange={e => setPsiConfirmed(e.target.checked)} />Cel jest w 30 stopach, a broń zadaje mu obrażenia.</label>}</fieldset>}
    {hexActive(actor, controller.response!.battle!.fighters.find(f => f.id === p.targetId)!) && <div>{Array.from({ length: p.critical ? 2 : 1 }, (_, i) => <label key={i}>Hex k6<input required type="number" min={1} max={6} value={hexRolls[i] ?? ''} onChange={e => setHexRolls(prev => { const next = [...prev]; next[i] = e.target.value; return next; })} /></label>)}</div>}
    {actor.spellConditions?.some(e => e.kind === 'enfeebled') && <label>Ray of Enfeeblement: odejmij k8<input required type="number" min={1} max={8} value={enfeeblementRoll} onChange={e => setEnfeeblementRoll(e.target.value)} /></label>}
    <div className="battle-fields">{Array.from({ length: count }, (_, i) => <label key={i}>Kość {i + 1} (k{p.attack.sides})<input required type="number" min={1} max={p.attack.sides} value={rolls[i] ?? ''} onChange={e => setRolls(previous => { const next = [...previous]; next[i] = e.target.value; return next; })} /></label>)}</div>
    {extraDamage && <fieldset><legend>Dodatkowe obrażenia: {attackDamageLabel(extraCount, extraDamage.sides, extraDamage.modifier ?? 0)} ({extraDamage.type})</legend>
      <div className="battle-fields">{Array.from({ length: extraCount }, (_, i) => <label key={i}>Kość {i + 1} (k{extraDamage.sides})<input required type="number" min={1} max={extraDamage.sides} value={extraDamageRolls[i] ?? ''} onChange={e => setExtraDamageRolls(previous => { const next = [...previous]; next[i] = e.target.value; return next; })} /></label>)}</div>
    </fieldset>}
    <MasteryResultInputs mastery={p.attack.mastery} value={mastery} onChange={setMastery} />
    {canKnockOut(p) && <KnockOutChoice value={knockOut} onChange={setKnockOut} />}
    <button className="primary-button" disabled={controller.pending}>Zastosuj obrażenia</button>
  </form>;
}
function ResolveForm({ controller }: { controller: Controller }) {
  const { fighters, pending } = controller.response!.battle!;
  const request = pending?.kind === 'request' ? pending : undefined;
  const feature = request?.monsterFeature;
  const [note, setNote] = useState(feature ?? '');
  const [targetId, setTargetId] = useState('');
  const [effect, setEffect] = useState('damage');
  const [amount, setAmount] = useState('');
  const [damageType, setDamageType] = useState('');
  const [multiplier, setMultiplier] = useState('1');
  const [sourceId, setSourceId] = useState('');
  const [rageTrigger, setRageTrigger] = useState('');
  const [continueFeature, setContinueFeature] = useState(false);
  const [knockOut, setKnockOut] = useState(false);
  const target = fighters.find(f => f.id === targetId);
  const source = fighters.find(f => f.id === (sourceId || request?.actorId));
  const canConfirmRage = target && source?.rage && source.id !== target.id && ['damage', 'none'].includes(effect);
  const strengthHit = canConfirmRage && rageTrigger === 'strength-attack' && effect === 'damage';
  const selectedType = damageType || (request?.breathWeapon ? source?.breathWeaponType ?? '' : '');
  const needsPsychicSource = effect === 'damage' && selectedType === 'psychiczne' && Boolean(target?.thoughtShield);
  const chooseSource = target && (needsPsychicSource || (!request && fighters.some(f => f.rage && f.id !== target.id)));
  return <form className="stack-form" onSubmit={async e => {
    e.preventDefault();
    const saved = await controller.mutate('act', {
      kind: 'resolve', sourceId: source?.id, note, targetId, effect, amount: Number(amount),
      damageType: effect === 'damage' && selectedType !== 'unspecified' ? selectedType : '',
      ...(effect === 'damage' && { multiplier: Number(multiplier), knockOut }),
      rageTrigger: canConfirmRage ? rageTrigger : '',
      continueMonsterFeature: Boolean(feature && targetId && continueFeature),
    });
    if (saved) {
      setNote(feature ?? ''); setAmount(''); setDamageType(''); setMultiplier('1'); setTargetId('');
      setEffect('damage'); setSourceId(''); setRageTrigger(''); setContinueFeature(false); setKnockOut(false);
    }
  }}>
    <label>Opis rozstrzygnięcia<textarea required maxLength={1000} value={note} onChange={e => setNote(e.target.value)} /></label>
    <label>Cel<select value={targetId} onChange={e => { setTargetId(e.target.value); setRageTrigger(''); setMultiplier('1'); }}>
      <option value="">Bez wskazywania celu</option>
      {fighters.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}
    </select></label>
    {target && <>
      <label>Efekt<select value={effect} onChange={e => { setEffect(e.target.value); setRageTrigger(''); }}>
        <option value="damage">Obrażenia</option><option value="heal">Leczenie</option>
        <option value="none">Bez zmiany PW</option><option value="instant-death">Natychmiastowa śmierć bez obrażeń</option>
      </select></label>
      {effect === 'damage' && <label>Typ obrażeń<select required={Boolean(target.rage)} value={selectedType} onChange={e => { setDamageType(e.target.value); setMultiplier('1'); }}>
        <option value="">Wybierz typ obrażeń</option>
        {combatDamageTypes.map(type => <option key={type}>{type}</option>)}
        <option value="unspecified">Typ nieokreślony</option>
      </select></label>}
      {effect === 'damage' && <label>Dodatkowa obrona ustalona przez MG
        <select value={multiplier} onChange={event => setMultiplier(event.target.value)}>
          <option value="1">Według danych celu</option><option value="0.5">Uwzględnij odporność</option>
          <option value="0">Uwzględnij niewrażliwość</option><option value="2">Uwzględnij podatność</option>
        </select>
      </label>}
      {effect === 'damage' && <KnockOutChoice value={knockOut} onChange={setKnockOut} meleeOnly />}
      {chooseSource && <label>{needsPsychicSource ? 'Sprawca obrażeń (Thought Shield)' : 'Sprawca efektu'}
        <select required={needsPsychicSource} value={source?.id === target.id ? '' : source?.id ?? ''} onChange={e => { setSourceId(e.target.value); setRageTrigger(''); }}>
          <option value="">Wybierz sprawcę</option>
          {fighters.filter(f => f.id !== target.id).map(f => <option key={f.id} value={f.id}>{f.name}</option>)}
        </select>
      </label>}
      {canConfirmRage && <label>Co zrobił barbarzyńca w Szale?
        <select value={rageTrigger} onChange={e => setRageTrigger(e.target.value)}>
          <option value="">Bez podtrzymania Szału</option>
          {effect === 'damage' && <option value="strength-attack">Trafił bronią lub bez broni, używając Siły (+{source?.rageProfile?.damage} obrażeń)</option>}
          <option value="attack">Wykonał inny rzut na atak</option>
          <option value="save">Wymusił rzut obronny</option>
        </select>
      </label>}
      {['damage', 'heal'].includes(effect) && <label>{effect === 'heal' ? 'Leczenie' : strengthHit ? 'Obrażenia przed premią Szału i odpornością' : 'Obrażenia przed odpornością'}
        <input required type="number" min={0} max={9999} value={amount} onChange={e => setAmount(e.target.value)} />
      </label>}
    </>}
    {feature && target && <label><input type="checkbox" checked={continueFeature} onChange={e => setContinueFeature(e.target.checked)} />Pozostaw zdolność otwartą, aby rozliczyć kolejny cel.</label>}
    <button className="primary-button" disabled={controller.pending}>Zastosuj rozstrzygnięcie</button>
  </form>;
}
function DeathForm({ controller }: { controller: Controller }) {
  const [luck, setLuck] = useState('');
  const [roll, setRoll] = useState('');
  return <form className="stack-form" onSubmit={e => { e.preventDefault(); void controller.mutate('act', { kind: 'death', ...halflingFields(e.currentTarget), ...(luck ? { luckRoll: Number(luck) } : {}), roll: Number(roll) }); }}><label>Rzut przeciw śmierci (k20)<input required type="number" min={1} max={20} value={roll} onChange={e => setRoll(e.target.value)} /></label><LuckInput actor={controller.response!.battle!.fighters[controller.response!.battle!.turn]} value={luck} onChange={setLuck} /><button className="primary-button" disabled={controller.pending}>Rozstrzygnij rzut</button></form>;
}
function ReactionForm({ controller }: { controller: Controller }) {
  const b = controller.response!.battle!;
  const current = b.fighters[b.turn];
  const [actorId, setActorId] = useState('');
  const [description, setDescription] = useState('');
  const [opportunity, setOpportunity] = useState(false);
  const actors = b.fighters.filter(f => f.id !== current.id && controller.response!.controlledIds.includes(f.id) && f.hp > 0 && !f.reaction && !f.incapacitated && !f.unconscious);
  const actor = actors.find(f => f.id === actorId);
  const canAttack = actor?.characterId && !actor.reactionDeferred && actor.attacks.some(attack => attack.melee);
  return <details><summary>Reakcja poza swoją turą</summary><div className="stack-form">
    <label>Uczestnik<select value={actorId} onChange={e => { setActorId(e.target.value); setOpportunity(false); }}><option value="">Wybierz</option>{actors.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
    {canAttack ? <label><input type="checkbox" checked={opportunity} onChange={e => setOpportunity(e.target.checked)} />Atak okazyjny</label> : null}
    {actor && (canAttack && opportunity ? <TurnActionForm key={`${actor.id}-${current.id}`} controller={controller} slot="reaction" opportunityActor={actor} /> : <form className="stack-form" onSubmit={async e => { e.preventDefault(); if (await controller.mutate('act', { kind: 'request', slot: 'reaction', actorId, description })) setDescription(''); }}>
    <label>Reakcja i jej wyzwalacz<textarea required maxLength={1000} value={description} onChange={e => setDescription(e.target.value)} /></label><button className="primary-button" disabled={controller.pending}>Przekaż do GM</button>
    </form>)}
  </div></details>;
}

function ProtectionReactionForm({ controller, actorId: requestedActorId, excludeActorId, inline = false }: { controller: Controller; actorId?: string; excludeActorId?: string; inline?: boolean }) {
  const b = controller.response!.battle!;
  const candidates = b.fighters.filter(f => controller.response!.controlledIds.includes(f.id) && f.id !== excludeActorId && f.hp > 0 && f.protectionAvailable && !f.reaction && !f.reactionDeferred);
  const [actorId, setActorId] = useState(requestedActorId ?? '');
  const [targetId, setTargetId] = useState('');
  const actor = candidates.find(f => f.id === (requestedActorId ?? actorId)) ?? candidates[0];
  if (!actor) return null;
  const form = <form className="stack-form" onSubmit={async e => {
    e.preventDefault();
    if (await controller.mutate('act', { kind: 'protection', actorId: actor.id, targetId })) setTargetId('');
  }}>
    {!requestedActorId && <label>Postać<select value={actor.id} onChange={e => { setActorId(e.target.value); setTargetId(''); }}>{candidates.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>}
    <label>Chroniony cel<select required value={targetId} onChange={e => setTargetId(e.target.value)}><option value="">Wybierz</option>{b.fighters.filter(f => f.id !== actor.id && f.hp > 0 && f.deathFailures < 3).map(f => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
    <p>Utrudnienie dotyczy ataków na cel do początku następnej tury {actor.name}. Odległość do 1,5 m potwierdza gracz lub GM.</p>
    <button className="primary-button" disabled={controller.pending}>Użyj reakcji</button>
  </form>;
  return inline ? form : <details><summary>Protection — osłoń sojusznika reakcją</summary>{form}</details>;
}

function SpellReactions({ controller }: { controller: Controller }) {
  const b = controller.response!.battle!;
  const candidates = b.fighters.filter(f => controller.response!.controlledIds.includes(f.id) && f.hp > 0 && !f.rage && !f.incapacitated && !f.unconscious && !f.reaction && f.spellcasting?.spells.some(s => s.action === 'reaction' && (b.pending?.kind === 'casting' ? b.pending.stage === 'window' && s.id === 'counterspell' && b.pending.responders.includes(f.id) && !b.pending.passed.includes(f.id) : s.id !== 'counterspell')));
  const [selected, setSelected] = useState('');
  const actor = candidates.find(f => f.id === selected) ?? candidates[0];
  if (!actor) return null;
  return <details><summary>Czar jako reakcja — po spełnieniu wyzwalacza</summary><div className="stack-form"><label>Postać<select value={actor.id} onChange={e => setSelected(e.target.value)}>{candidates.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label></div><SpellCastForm key={`${actor.id}:${b.pending?.kind === 'casting' ? b.pending.id : 'reaction'}`} controller={controller} actor={actor} slot="reaction" /></details>;
}
