import { dcText, RollDice, rollsLater } from './DeclaredRoll';
import { brutalSaveDisadvantage } from '../../../shared/barbarian.mjs';
import { SpeciesDamageInputs, type SpeciesDamageChoice } from './SpeciesControls';
import { speciesSaveAdvantage } from '../../../shared/species.mjs';
import { HalflingLuck, halflingFields } from './HalflingLuck';
import { hasTimedModifier } from '../../../shared/timed-effects.mjs';
import { spellDamageDice } from '../../../shared/spell-damage.mjs';
import { automaticSaveFailure, canSeeConditionTarget, conditionAttackModifiers, conditionDefinitions, conditionSaveDisadvantage, conditionSaveAdvantage } from '../../../shared/conditions.mjs';
import { effectOptionLabel, formsUpTo, strongestEffects } from '../../../shared/timed-effects.mjs';
import { TimedRollInputs } from './TimedEffectControls';
import { LuckInput } from './LuckInput';
import { bondAdvantage, hexDisadvantage } from '../../../shared/warlock.mjs';
import { useState } from 'react';
import { barbarianSaveAdvantage, barbarianAttackAdvantage } from '../../../shared/barbarian.mjs';
import type { CastQuestion, Combatant, SpellcastingState, SpellChoice } from './battle-types';
import { companionForms, companionSources, touchReach } from '../../../shared/companions.mjs';
import type { useBattle } from './LiveBattle';
import { interventionPayment, WishRests } from '../game/InterventionSpells';
import { isParty } from '../../../shared/sides.mjs';
import { automationHelp, automationLabel, spellAutomation } from '../../../shared/spell-automation.mjs';
import { canKnockOut } from '../../../shared/knockout.mjs';
import { KnockOutChoice } from './KnockoutControls';
type Controller = ReturnType<typeof useBattle>;

export function DelayedSpellControls({ controller }: { controller: Controller }) {
  const response = controller.response!, b = response.battle!, current = b.fighters[b.turn];
  const effects = b.delayedSpellDamage ?? [];
  if (!effects.length) return null;
  return <section className="card"><h2>Obrażenia na koniec następnej tury celu</h2>
    {effects.map(e => <div key={e.id}><p>{e.spellName} → {b.fighters.find(f => f.id === e.targetId)?.name}: {e.dice}k{e.sides} {e.type}, koniec tury w rundzie {e.round}.</p>
      {e.targetId === current.id && e.round <= b.round && (response.gm || response.controlledIds.includes(current.id)) && <button disabled={controller.pending || Boolean(b.pending)} onClick={() => void controller.mutate('act', { kind: 'delayed-spell', actorId: current.id, effectId: e.id })}>Rozlicz na koniec tury</button>}
    </div>)}
    <p>Rozliczenie kończy możliwość działania w tej turze. Jeśli kilka efektów przypada na jej koniec, wybierz ich kolejność. Dokończ je przed zakończeniem walki.</p>
  </section>;
}

export function SpellConditionControls({ controller, actor }: { controller: Controller; actor: Combatant }) {
  const [roll, setRoll] = useState(''), [roll2, setRoll2] = useState('');
  const [mindSliverRoll, setMindSliverRoll] = useState('');
  const [timedRolls, setTimedRolls] = useState<Record<string, number>>({});
  const [advantage, setAdvantage] = useState(false), [disadvantage, setDisadvantage] = useState(false);
  const b = controller.response!.battle!;
  const controlled = controller.response!.controlledIds.includes(actor.id);
  const effects = actor.spellConditions ?? [];
  const timedRepeat = strongestEffects(actor.timedEffects).find(e => e.modifiers.repeatSave && e.lastSaveRound !== b.round);
  const repeat: { kind: string; sourceId: string; save?: string; dc?: number; effectId?: string } | undefined = timedRepeat ? { kind: timedRepeat.modifiers.condition ?? timedRepeat.spellId, sourceId: timedRepeat.sourceFighterId, save: timedRepeat.modifiers.repeatSave ?? undefined, dc: timedRepeat.dc, effectId: timedRepeat.id } : effects.find(e => e.concentrationKey && e.lastSaveRound !== b.round);
  const later = rollsLater(b, actor, 'save');
  return <>{effects.filter(e => !conditionDefinitions[e.kind]).map(e => <p key={`${e.kind}:${e.sourceId}`}>Efekt: {({ 'heated-metal': 'Heat Metal — utrudnienie ataków i testów do początku następnej tury rzucającego', paralyzed: 'Paralyzed — brak działań i ruchu', poisoned: 'Poisoned — utrudnienie ataków i testów cech', 'chill-touch': 'Chill Touch — brak odzyskiwania PW', enfeebled: 'Ray of Enfeeblement — utrudnienie testów Siły i −k8 obrażeń', 'guiding-bolt': 'Guiding Bolt — ułatwienie następnego ataku przeciw celowi', 'ray-of-frost': 'Ray of Frost — szybkość -10 stóp', wrath: 'Wrath — szybkość -10 stóp', 'shocking-grasp': 'Shocking Grasp — brak ataków okazyjnych', 'starry-wisp': 'Starry Wisp — światło, brak korzyści z Invisible (widoczność ustala MG)', 'mind-sliver': 'Mind Sliver — -k4 do następnego rzutu obronnego', 'no-reactions': 'Arms of Hadar — brak reakcji', 'enfeebled-miss': 'Utrudnienie następnego ataku' } as Record<string, string>)[e.kind] ?? e.kind}</p>)}
    {repeat && controlled && actor.id === b.fighters[b.turn].id && <form className="stack-form" onSubmit={e => { e.preventDefault(); void controller.mutate('act', { kind: 'condition-save', rollLater: later, ...halflingFields(e.currentTarget), actorId: actor.id, sourceId: repeat.sourceId, condition: repeat.kind, effectId: repeat.effectId, ...timedRolls, mindSliverRoll: Number(mindSliverRoll), roll: Number(roll), roll2: Number(roll2), advantage, disadvantage }); }}>
      {!later && <>{actor.spellConditions?.some(e => e.kind === 'mind-sliver') && <label>Mind Sliver: odejmij k4<input required type="number" min={1} max={4} value={mindSliverRoll} onChange={e => setMindSliverRoll(e.target.value)} /></label>}
      <HalflingLuck species={actor.species} /><TimedRollInputs actor={actor} values={timedRolls} onChange={setTimedRolls} /></>}
      <p>Na koniec tury: {repeat.save?.toUpperCase()}, {dcText(repeat.dc)}. Wykonanie rzutu kończy możliwość działania w tej turze.</p>
      <RollDice later={later}><label>k20<input required type="number" min={1} max={20} value={roll} onChange={e => setRoll(e.target.value)} /></label></RollDice>
      <label><input type="checkbox" checked={advantage} onChange={e => setAdvantage(e.target.checked)} />Ułatwienie</label><label><input type="checkbox" checked={disadvantage} onChange={e => setDisadvantage(e.target.checked)} />Utrudnienie</label>
      {repeat.save === 'dex' && actor.dodge && <p>Unik daje ułatwienie tego rzutu.</p>}
      {!later && <label>Drugi k20 (przy ułatwieniu lub utrudnieniu)<input type="number" min={1} max={20} value={roll2} onChange={e => setRoll2(e.target.value)} /></label>}
      <button disabled={controller.pending || Boolean(b.pending)}>Powtórz rzut na koniec tury</button>
    </form>}
  </>;
}

export function canReplaceAttackWithSpell(actor: Combatant, spell: SpellChoice) {
  const cost = spell.level ? 2 : 1;
  const available = actor.action === 'Atak' ? actor.attacksLeft : hasTimedModifier(actor, 'slow') ? 1 : actor.maxAttacks ?? 1;
  return spell.action === 'action' && actor.attackSpellLevel != null && spell.level <= actor.attackSpellLevel
    && !actor.rage && !actor.wildShape && !actor.form && (!actor.action || actor.action === 'Atak') && available >= cost
    && !actor.attackSpellsUsed?.includes(cost) && (!actor.attackSpellWizard || spell.classes?.includes('wizard'));
}

// Everything that can pay for a spell, as "source:level".
export function spellPayments(c: SpellcastingState, spell: SpellChoice | undefined, highest = 9) {
  if (!spell) return [];
  if (spell.level === 0) return [{ key: 'cantrip:0', label: 'Sztuczka — bez miejsca na czar' }];
  return [
    ...(spell.legacyFreeCast ? [{ key: `legacy:${spell.level}`, label: 'Czary gatunku — bez slotu / długi odpoczynek' }] : []),
    ...(spell.featureCast ? [{ key: `${spell.featureCast}:${spell.level}`, label: featureNames[spell.featureCast] ?? 'Zdolność klasy — bez miejsca na czar' }] : []),
    ...(spell.signatureFreeCast ? [{ key: `signature:${spell.level}`, label: 'Signature Spells — jedno użycie na krótki lub długi odpoczynek' }] : []),
    ...(spell.naturalRecoveryFreeCast ? [{ key: `natural-recovery:${spell.level}`, label: 'Natural Recovery — jedno użycie na długi odpoczynek' }] : []),
    ...c.slots.filter(s => s.remaining > 0 && s.level >= spell.level && s.level <= highest).map(s => ({
      key: `${s.source}:${s.level}`,
      label: s.source === 'pact' ? `Magia Paktu · rzucenie z ${s.level}. kręgu · ${s.remaining}/${s.total} miejsc` : `${s.level}. krąg · ${s.remaining}/${s.total}`,
    })),
    ...(spell.arcanumRemaining ? [{ key: `arcanum:${spell.level}`, label: 'Mystic Arcanum — 1 użycie / długi odpoczynek' }] : []),
    ...(spell.originFreeCast ? [{ key: `origin:${spell.level}`, label: 'Atut Origin — bez miejsca / długi odpoczynek' }] : []),
  ];
}
export const featureNames: Record<string, string> = { 'steps-of-the-fey': 'Steps of the Fey: użycie zdolności, bez miejsca', 'war-god': 'War God’s Blessing: Channel Divinity, bez miejsca i koncentracji' };

// "only" is a question of the server about a spell cast as a part of a reaction.
// "intervention" are the spells of Divine Intervention, which are not prepared.
export function SpellCastForm({ controller, actor, slot, only, intervention, replaceAttack = false, useActionSurge = false }: {
  controller: Controller; actor: Combatant; slot: 'action' | 'bonus' | 'reaction'; only?: CastQuestion; intervention?: SpellChoice[]; replaceAttack?: boolean; useActionSurge?: boolean;
}) {
  const c = actor.spellcasting!;
  const spells = intervention ?? c.spells.filter(s => only ? only.spells.includes(s.id) : s.action === slot && (!replaceAttack || canReplaceAttackWithSpell(actor, s)));
  const [wishRests, setWishRests] = useState<string[]>([]);
  const [psychic, setPsychic] = useState(false), [hexAbility, setHexAbility] = useState('str');
  const [spellId, setSpellId] = useState(only?.spells.length === 1 ? only.spells[0] : '');
  const [deliverBy, setDeliverBy] = useState(''), [form, setForm] = useState(''), [companionName, setCompanionName] = useState('');
  const [dispelZoneId, setDispelZoneId] = useState('');
  const [resource, setResource] = useState('');
  const [targetIds, setTargetIds] = useState<string[]>([]);
  const [confirmed, setConfirmed] = useState(false);
  const [confirmedHumanoid, setConfirmedHumanoid] = useState(false);
  const [webAnchored, setWebAnchored] = useState(false);
  const [requiresSight, setRequiresSight] = useState(false), [slowRoll, setSlowRoll] = useState('');
  const [effectChoice, setEffectChoice] = useState('enlarge'), [effectChoices, setEffectChoices] = useState<Record<string, string>>({}), [willing, setWilling] = useState(true), [objectTarget, setObjectTarget] = useState(false), [confirmedUnwornUncarried, setConfirmedUnwornUncarried] = useState(false);
  const [consent, setConsent] = useState<boolean | null>(null), [objectName, setObjectName] = useState(''), [confirmedMetal, setConfirmedMetal] = useState(false);
  const [conditionChoice, setConditionChoice] = useState('blinded');
  const [excludedIds, setExcludedIds] = useState<string[]>([]), [zoneMemberIds, setZoneMemberIds] = useState<string[]>([]);
  const [damageTypeChoice, setDamageTypeChoice] = useState('Radiant'), [wallShape, setWallShape] = useState('line'), [wallSide, setWallSide] = useState('front');
  const spell = spells.find(s => s.id === spellId);
  const b = controller.response!.battle!;
  const paid = only?.paid ? [{ key: `${only.paid.source}:${only.paid.level}`, label: `Opłacony wcześniej, ${only.paid.level ? `${only.paid.level}. krąg` : 'sztuczka'}` }] : null;
  const resources = paid ?? (intervention ? interventionPayment(spell) : null) ?? spellPayments(c, spell, replaceAttack ? actor.attackSpellLevel ?? 0 : 9);
  const selectedResource = resources.find(r => r.key === resource)?.key ?? resources[0]?.key ?? '';
  const [source, level] = selectedResource.split(':');
  const onlyPactResource = Boolean(paid) || Boolean(intervention) || resources.length === 1 && source === 'pact';
  const projectileCount = spell?.effect?.cantripBeams ? (actor.level ?? 1) >= 17 ? 4 : (actor.level ?? 1) >= 11 ? 3 : (actor.level ?? 1) >= 5 ? 2 : 1 : spell?.effect?.projectiles ? spell.effect.projectiles + (Number(level) - spell.level) * (spell.effect.projectilesPerLevel ?? 0) : 0;
  const slotUsed = !paid && (b.slotCasters ?? []).includes(actor.id) && ['slot', 'pact'].includes(source);
  const darts = Boolean(spell?.effect?.darts), calls = spell && companionSources[spell.id] ? companionForms(spell.id, c.invocations) : [];
  const couriers = spell && !only && /touch|dotyk/i.test(spell.range ?? '') ? b.fighters.filter(f => f.summon?.ownerId === actor.id && touchReach(f.summon.kind) && f.hp > 0 && !f.reaction && !f.incapacitated) : [];
  const fixedTargets = only?.targetId ? Array<string>(Math.max(1, projectileCount)).fill(only.targetId) : null;
  const targets = fixedTargets ?? targetIds;
  // Polymorph: a character becomes a beast no stronger than its level; the Challenge Rating of a monster is checked by the server.
  const changed = b.fighters.find(f => f.id === targets[0]), agrees = spell?.effect?.mayAgree ? consent ?? Boolean(changed && isParty(changed)) : willing;
  const effectOptions = spell?.effect?.choice === 'form' && changed?.characterId && changed.level ? formsUpTo(changed.level) : spell?.effect?.effectOptions, effect = effectOptions?.includes(effectChoice) ? effectChoice : effectOptions?.[0] ?? effectChoice;
  return <form className="stack-form" onSubmit={e => {
    e.preventDefault();
    void controller.mutate('act', { kind: 'cast', actorId: actor.id, slot, ...(intervention && spell?.id === 'wish' && { interventionRolls: wishRests.map(Number) }), replaceAttack, useActionSurge, spellId, source, level: source === 'pact' ? undefined : Number(level), targetIds: spell?.effect?.mode === 'dispel' && dispelZoneId ? [] : targets, ...(couriers.some(f => f.id === deliverBy) && { deliverBy }), ...(calls.length && { form: form || calls[0].id, ...(companionName.trim() && { name: companionName.trim() }) }), dispelZoneId: spell?.effect?.mode === 'dispel' ? dispelZoneId : undefined, psychic, hexAbility, confirmedHumanoid, conditionChoice, excludedIds, zoneMemberIds, damageTypeChoice, wallShape, wallSide, objectName, confirmedMetal, requiresSight, slowRoll: Number(slowRoll), effectChoice: effect, ...(spell?.effect?.choicePerTarget && { effectChoices }), willing: agrees, objectTarget, confirmedUnwornUncarried, webAnchored });
  }}>
    {!intervention && <p>Miejsca na czary: {c.slots.map(s => `${s.level}. krąg: ${s.remaining}/${s.total}${s.source === 'pact' ? ' (Pact)' : ''}`).join(' · ') || 'Brak'}</p>}
    {c.error && <p className="form-error" role="alert">{c.error}</p>}
    <label>Dostępny czar<select required value={spellId} onChange={e => { setSpellId(e.target.value); setEffectChoice(spells.find(s => s.id === e.target.value)?.effect?.effectOptions?.[0] ?? 'enlarge'); setEffectChoices({}); setConsent(null); setResource(''); setTargetIds([]); setConfirmed(false); }}><option value="">Wybierz czar</option>{spells.map(s => <option key={s.id} value={s.id}>{s.name} · {s.level ? `${s.level}. krąg` : 'sztuczka'} · {automationLabel(s.id)}</option>)}</select></label>
    {spell && <>
      {intervention && spell.id === 'wish' && <WishRests values={wishRests} onChange={setWishRests} />}
      {spell.effect?.willingOnly && <label><input required type="checkbox" checked={willing} onChange={e => setWilling(e.target.checked)} />MG potwierdza dobrowolność wszystkich wybranych celów.</label>}
      {calls.length > 0 && <><label>Forma<select value={form || calls[0].id} onChange={e => setForm(e.target.value)}>{calls.map(entry => <option key={entry.id} value={entry.id}>{entry.name}</option>)}</select></label>
        <label>Imię (opcjonalnie)<input maxLength={60} value={companionName} onChange={e => setCompanionName(e.target.value)} /></label></>}
      {couriers.length > 0 && <label>Kto dotyka celu<select value={deliverBy} onChange={e => setDeliverBy(e.target.value)}><option value="">{actor.name}</option>{couriers.map(f => <option key={f.id} value={f.id}>{f.name}: reakcja, do {touchReach(f.summon!.kind)} stóp od ciebie</option>)}</select></label>}
      {spell.effect?.mode === 'dispel' && <label>Rozpraszany efekt<select value={dispelZoneId} onChange={e => { setDispelZoneId(e.target.value); setTargetIds([]); }}><option value="">Czary na jednym stworzeniu — wybierz cel poniżej</option>{b.spellZones?.map(z => <option key={z.id} value={z.id}>{z.name} — {z.sourceName}</option>)}</select></label>}
      {spell.effect?.binding === 'web' && <label><input type="checkbox" checked={webAnchored} onChange={e => setWebAnchored(e.target.checked)} />MG potwierdza zakotwiczenie między solidnymi powierzchniami lub ułożenie na podłodze/ścianie/suficie. Bez tego Web skończy się na początku następnej tury rzucającego.</label>}
      {spell.effect?.effectOptions && <>
        <label>{spell.effect.choice === 'form' ? 'Postać bestii' : 'Efekt'}<select value={effect} onChange={e => setEffectChoice(e.target.value)}>{effectOptions!.map(id => <option key={id} value={id}>{effectOptionLabel(id)}</option>)}</select></label>
        {spell.effect.choice === 'form' && <p>{changed?.characterId ? `Skala Wyzwania najwyżej równa poziomowi celu (${changed.level}).` : 'Najpierw wybierz cel. Bestia nie może mieć wyższej Skali Wyzwania niż cel; u potwora sprawdza to aplikacja.'}</p>}
        {spell.effect.mayAgree && <label className="battle-check"><input type="checkbox" checked={agrees} onChange={e => setConsent(e.target.checked)} />Cel się zgadza i nie wykonuje rzutu obronnego</label>}
        {spell.effect.choicePerTarget && targetIds.length > 1 && targetIds.map(id => <label key={id}>Efekt: {b.fighters.find(f => f.id === id)?.name}<select value={effectChoices[id] ?? effectChoice} onChange={e => setEffectChoices({ ...effectChoices, [id]: e.target.value })}>{spell.effect!.effectOptions!.map(option => <option key={option} value={option}>{effectOptionLabel(option)}</option>)}</select></label>)}
        {spell.effect.optionalSave && <><label><input type="checkbox" checked={objectTarget} onChange={e => setObjectTarget(e.target.checked)} />Cel jest przedmiotem — zmiany przedmiotu rozstrzyga MG</label>
        {objectTarget ? <><label>Przedmiot<input required maxLength={120} value={objectName} onChange={e => setObjectName(e.target.value)} /></label><label><input required type="checkbox" checked={confirmedUnwornUncarried} onChange={e => setConfirmedUnwornUncarried(e.target.checked)} />MG potwierdza widoczny przedmiot, który nie jest noszony ani przenoszony.</label></> : <label><input type="checkbox" checked={willing} onChange={e => setWilling(e.target.checked)} />Dobrowolny cel (MG potwierdza); bez tego wymagany CON</label>}</>}
      </>}
      {hasTimedModifier(actor, 'slow') && <label>Slow: k4 dla komponentu S (1 = niepowodzenie; bez S wynik jest ignorowany)<input type="number" min={1} max={4} value={slowRoll} onChange={e => setSlowRoll(e.target.value)} /></label>}
      <label className="battle-check"><input type="checkbox" checked={requiresSight} onChange={e => setRequiresSight(e.target.checked)} />Opis czaru wymaga widzenia celu (MG potwierdza; wyjątki widoczności ustawia w panelu stanów).</label>
      {spell.effect?.heatMetal && <><label>Metalowy przedmiot<input required maxLength={120} value={objectName} onChange={e => setObjectName(e.target.value)} /></label><label><input required type="checkbox" checked={confirmedMetal} onChange={e => setConfirmedMetal(e.target.checked)} />MG potwierdza wytworzony metalowy przedmiot, widoczność, zasięg 60 stóp i wszystkie stworzenia w fizycznym kontakcie z nim.</label></>}
      {(spell.effect?.aura || spell.effect?.exclusions) && <>
        {spell.effect.aura && <label>Typ obrażeń według charakteru (potwierdza MG)<select value={damageTypeChoice} onChange={e => setDamageTypeChoice(e.target.value)}><option value="Radiant">Radiant — dobry / neutralny</option><option value="Necrotic">Necrotic — zły</option></select></label>}
        <fieldset><legend>{spell.effect.aura ? 'Stworzenia wyłączone przy rzucaniu (rzucający jest wyłączony)' : 'Kogo czar omija (wybierz przy rzucaniu)'}</legend>{b.fighters.filter(f => !spell.effect?.aura || f.id !== actor.id).map(f => <label key={f.id}><input type="checkbox" checked={excludedIds.includes(f.id)} onChange={e => setExcludedIds(e.target.checked ? [...excludedIds, f.id] : excludedIds.filter(id => id !== f.id))} />{f.name}</label>)}</fieldset>
      </>}
      {spell.effect?.wall && <>
        <label>Kształt<select value={wallShape} onChange={e => { setWallShape(e.target.value); setWallSide(e.target.value === 'line' ? 'front' : 'inside'); }}><option value="line">Ściana prosta do 60 stóp</option><option value="ring">Pierścień średnicy do 20 stóp</option></select></label>
        <label>Gorąca strona, ustalana przy rzucaniu<select value={wallSide} onChange={e => setWallSide(e.target.value)}>{(wallShape === 'line' ? [['front', 'Przód'], ['back', 'Tył']] : [['inside', 'Wnętrze'], ['outside', 'Zewnętrze']]).map(([v, label]) => <option key={v} value={v}>{label}</option>)}</select></label>
        <p>W zwykłym wyborze celów poniżej wskaż wyłącznie stworzenia w miejscu powstania ściany — one wykonają początkowy DEX.</p>
        <fieldset><legend>Pozostałe cele do 10 stóp od gorącej strony (obrażenia dopiero na koniec tury)</legend>{b.fighters.map(f => <label key={f.id}><input type="checkbox" checked={zoneMemberIds.includes(f.id)} onChange={e => setZoneMemberIds(e.target.checked ? [...zoneMemberIds, f.id] : zoneMemberIds.filter(id => id !== f.id))} />{f.name}</label>)}</fieldset>
      </>}
      {spell.effect?.conditionOptions && <label>Stan<select required value={conditionChoice} onChange={e => setConditionChoice(e.target.value)}>{spell.effect.conditionOptions.map(id => <option key={id} value={id}>{conditionDefinitions[id]?.label ?? id}</option>)}</select></label>}
      {spell.effect?.humanoid && <label><input required type="checkbox" checked={confirmedHumanoid} onChange={e => setConfirmedHumanoid(e.target.checked)} />MG potwierdza, że wybrane cele są Humanoidami.</label>}
      <p>Cecha czarowania: {spell.spellcastingAbility?.toUpperCase() || '—'} · Atak {spell.attack === null ? '—' : `${spell.attack >= 0 ? '+' : ''}${spell.attack}`} · ST {spell.dc ?? '—'}</p>
      {onlyPactResource ? <p>{resources[0].label}</p> : <label>Miejsce na czar / źródło<select required value={selectedResource} onChange={e => setResource(e.target.value)}>{!resources.length && <option value="">Brak dostępnego zasobu</option>}{resources.map(r => <option key={r.key} value={r.key}>{r.label}</option>)}</select></label>}
      {c.warlock?.greatOldOne && <><label><input type="checkbox" checked={psychic} onChange={e => setPsychic(e.target.checked)} />Psychic Spells: zamień obrażenia czaru Warlocka na psychiczne</label><p>Enchantment i Illusion możesz rzucać bez V i S. Komponenty M nadal obowiązują.</p></>}
      {spell.id === 'hex' && <label>Hex: cecha<select value={hexAbility} onChange={e => setHexAbility(e.target.value)}>{['str','dex','con','int','wis','cha'].map(a => <option key={a} value={a}>{a.toUpperCase()}</option>)}</select></label>}
      {spell.effect?.gmNote && <p>{spell.effect.gmNote}</p>}
      <p>{spell.range} · {spell.duration}</p><p className="item-description">{spell.description}</p>{!intervention && spell.upgrade && <p>{spell.upgrade}</p>}
      <p><strong>Czar {automationLabel(spell.id)}.</strong> {automationHelp[spellAutomation(spell.id)]}</p>
      {slotUsed && <p role="status">W tej turze wykorzystano już miejsce na czar. Dostępna może być sztuczka lub źródło niewymagające miejsca.</p>}
      {only?.targetId && <p>Cel: <strong>{b.fighters.find(f => f.id === only.targetId)?.name}</strong>. Czar nie może objąć nikogo innego.</p>}
      {!fixedTargets && projectileCount > 0 && <fieldset><legend>{darts ? 'Cele pocisków (każdy trafia, wszystkie jednocześnie)' : 'Cele promieni (osobny atak i obrażenia dla każdego)'}</legend>{Array.from({ length: projectileCount }, (_, i) => <label key={i}>{darts ? 'Pocisk' : 'Promień'} {i + 1}<select required value={targetIds[i] ?? ''} onChange={e => setTargetIds(Array.from({ length: projectileCount }, (_, n) => n === i ? e.target.value : targetIds[n] ?? ''))}><option value="">Wybierz cel</option>{b.fighters.filter(f => f.hidden || f.deathFailures < 3).map(f => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>)}</fieldset>}
      {!fixedTargets && !projectileCount && !(spell.effect?.mode === 'dispel' && dispelZoneId) && (spell.id === 'hex' || spell.effect && !spell.effect.self && !['shield', 'temp-hp'].includes(spell.effect.mode)) && <fieldset><legend>{(spell.effect?.area || spell.effect?.extraTargets) ? 'Cele w obszarze (uzgodnij z GM)' : 'Cel czaru'}</legend>{b.fighters.filter(f => f.hidden || f.deathFailures < 3).map(f => <label className="battle-check" key={f.id}><input type={(spell.effect?.area || spell.effect?.extraTargets) ? 'checkbox' : 'radio'} name="spell-target" checked={targetIds.includes(f.id)} onChange={e => setTargetIds((spell.effect?.area || spell.effect?.extraTargets) ? e.target.checked ? [...targetIds, f.id] : targetIds.filter(id => id !== f.id) : [f.id])} />{f.name}</label>)}</fieldset>}
      <label className="battle-check"><input required type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />Potwierdzam z MG zasięg, widoczność i komponenty{slot === 'reaction' ? ' oraz wyzwalacz reakcji' : ''}.</label>
      <button className="primary-button" disabled={controller.pending || !selectedResource || slotUsed || Boolean(c.error) || (Boolean(spell.effect) && !['shield', 'temp-hp'].includes(spell.effect?.mode ?? '') && !spell.effect?.self && !spell.effect?.zone && !spell.effect?.optionalTarget && !spell.effect?.withCaster && !(spell.effect?.optionalSave && objectTarget) && !(spell.effect?.mode === 'dispel' && dispelZoneId) && !targets.length)}>Rzuć czar</button>
    </>}
  </form>;
}

export function SpellResolution({ controller }: { controller: Controller }) {
  const b = controller.response!.battle!, p = b.pending;
  const [knockOut, setKnockOut] = useState(false);
  const [roll, setRoll] = useState('');
  const [roll2, setRoll2] = useState('');
  const [advantage, setAdvantage] = useState(false);
  const [reckless, setReckless] = useState(false);
  const [disadvantage, setDisadvantage] = useState(false);
  const [rolls, setRolls] = useState<string[]>([]);
  const [hexEnfeeblementRoll, setHexEnfeeblementRoll] = useState('');
  const [mindSliverRoll, setMindSliverRoll] = useState('');
  const [timedRolls, setTimedRolls] = useState<Record<string, number>>({});
  const [attackRange, setAttackRange] = useState('auto');
  const [enfeeblementRoll, setEnfeeblementRoll] = useState(''), [within5Feet, setWithin5Feet] = useState(false);
  const [hexRolls, setHexRolls] = useState<string[]>([]), [luck, setLuck] = useState('');
  const [speciesDamage, setSpeciesDamage] = useState<SpeciesDamageChoice>({});
  const [shift, setShift] = useState({ shiftTarget: false, confirmedSize: false });
  const [speciesTargetId, setSpeciesTargetId] = useState(''), [vitality, setVitality] = useState<string | null>(null);
  if (p?.kind !== 'spell') return null;
  const caster = b.fighters.find(f => f.id === p.actorId)!;
  const canCast = Boolean(p.reactive && controller.response!.controlledIds.includes(p.sourceId ?? '')) || controller.response!.controlledIds.includes(caster.id) || Boolean((p.delayedDamageId || p.zoneEvent || p.reactive) && controller.response!.gm);
  const damageSource = p.delayedDamageId || p.zoneEvent || p.reactive ? b.fighters.find(f => f.id === p.sourceId) ?? p.reactiveSource : caster;
  const target = p.stage === 'save' ? p.targets.find(t => t.saved === undefined && controller.response!.controlledIds.includes(t.id)) : null;
  const baseAutomaticDisadvantage = p.stage === 'attack' && (caster.spellConditions?.some(e => ['poisoned', 'enfeebled-miss'].includes(e.kind)) || Boolean(caster.mockery) || b.fighters.some(f => p.targets.some(t => t.id === f.id) && (f.dodge && canSeeConditionTarget(f, caster) || f.attackDisadvantage)));
  const savingTarget = b.fighters.find(f => f.id === target?.id);
  const attackTarget = b.fighters.find(f => f.id === p.targets[0]?.id);
  const conditionModifiers = conditionAttackModifiers(caster, attackTarget, { within5Feet });
  const autoFailure = p.stage === 'save' && savingTarget && automaticSaveFailure(savingTarget, p.spec.save ?? '');
  const hint = p.stage === 'attack' && b.fighters[b.turn].id === caster.id ? b.attackHints?.[p.targets[0]?.id] : undefined;
  const automaticDisadvantage = Boolean(hint?.disadvantage) || conditionModifiers.disadvantage && p.stage === 'attack' || Boolean(savingTarget && (brutalSaveDisadvantage(savingTarget) || conditionSaveDisadvantage(savingTarget, p.spec.save ?? ''))) || baseAutomaticDisadvantage || (p.stage === 'attack' ? bondAdvantage(attackTarget, caster) : Boolean(savingTarget && hexDisadvantage(b, savingTarget, p.spec.save ?? '')));
  const canReckless = p.stage === 'attack' && b.fighters[b.turn].id === caster.id && caster.rageProfile?.recklessAttack && !caster.attackRollMade;
  const automaticAdvantage = p.stage === 'save' ? Boolean(savingTarget && (speciesSaveAdvantage(savingTarget, p.spec.save, p.spec.rider) || barbarianSaveAdvantage(savingTarget, p.spec.save) || conditionSaveAdvantage(savingTarget, p.spec.save) || p.spec.save === 'dex' && savingTarget.dodge)) : p.stage === 'attack' && (hint?.advantage || conditionModifiers.advantage || attackTarget?.spellConditions?.some(e => ['paralyzed', 'guiding-bolt'].includes(e.kind)) || barbarianAttackAdvantage(caster, attackTarget) || bondAdvantage(caster, attackTarget));
  const needsTwo = (advantage || automaticAdvantage) !== (disadvantage || automaticDisadvantage);
  if (p.stage === 'save' && !target) return <p role="status">{p.spellName}: oczekiwanie na rzuty obronne celów.</p>;
  if (p.stage !== 'save' && !canCast) return <p role="status">{p.spellName}: oczekiwanie na rzuty osoby rzucającej czar.</p>;
  const later = p.stage === 'attack' ? rollsLater(b, caster, 'attack') : p.stage === 'save' && !autoFailure && rollsLater(b, savingTarget, 'save');
  const damageDice = spellDamageDice(p.spec, p.critical);
  const count = damageDice.length;
  const vitalityId = vitality ?? caster.id, shifts = p.stage === 'effect' && !p.missed && (p.spec.repelling || p.spec.rider === 'pull');
  const defensesReady = ['heal', 'temp-hp'].includes(p.spec.mode) || p.targets.every(t => t.saved && !p.spec.half && !p.spec.successRider || p.spec.turnUndead && !p.spec.searDamage || p.spec.weaponTopple || t.defenseReady);
  return <form className="stack-form" onSubmit={e => {
    e.preventDefault();
    void controller.mutate('act', p.stage === 'effect' ? { kind: 'spell-effect', ...(canKnockOut(p) && { knockOut }), ...(shifts && shift.shiftTarget && shift), ...(p.spec.clericVitality && vitalityId && { clericVitalityTargetId: vitalityId, confirmedClericVitality: true }), ...speciesDamage, speciesTargetId: speciesTargetId || p.targets[0]?.id, hexEnfeeblementRoll: Number(hexEnfeeblementRoll), enfeeblementRoll: Number(enfeeblementRoll), hexRolls: hexRolls.map(Number), rolls: Array.from({ length: count }, (_, i) => Number(rolls[i])) }
      : { kind: p.stage === 'attack' ? 'spell-attack' : 'spell-save', ...(later && { rollLater: true }), ...halflingFields(e.currentTarget), attackRange, within5Feet, ...timedRolls, mindSliverRoll: Number(mindSliverRoll), reckless: Boolean(canReckless && reckless), targetId: target?.id, ...(luck ? { luckRoll: Number(luck) } : {}), roll: Number(roll), roll2: Number(roll2), advantage, disadvantage });
  }}>
    {p.stage !== 'effect' && !later && <HalflingLuck species={p.stage === 'save' ? savingTarget?.species : caster.species} />}
    {p.stage === 'effect' && <><SpeciesDamageInputs critical={p.critical} actor={caster} value={speciesDamage} onChange={setSpeciesDamage} />{(speciesDamage.giantStrike || speciesDamage.revelationDamage) && <label>Cel dodatkowego efektu<select value={speciesTargetId || p.targets[0]?.id} onChange={e => setSpeciesTargetId(e.target.value)}>{p.targets.map(t => <option key={t.id} value={t.id}>{b.fighters.find(f => f.id === t.id)?.name}</option>)}</select></label>}</>}
    {p.stage === 'save' && !later && savingTarget && <LuckInput actor={savingTarget} value={luck} onChange={setLuck} />}
    {p.stage === 'effect' && Boolean(p.hexDice) && damageSource?.spellConditions?.some(e => e.kind === 'enfeebled') && <label>Redukcja obrażeń Hex: k8<input required type="number" min={1} max={8} value={hexEnfeeblementRoll} onChange={e => setHexEnfeeblementRoll(e.target.value)} /></label>}
    {p.stage === 'effect' && Boolean(p.hexDice) && <div>{Array.from({ length: p.hexDice! }, (_, i) => <label key={i}>Hex k6<input required type="number" min={1} max={6} value={hexRolls[i] ?? ''} onChange={e => setHexRolls(prev => { const next = [...prev]; next[i] = e.target.value; return next; })} /></label>)}</div>}
    <h2>{p.spellName}</h2>
    {p.reactive && <p>Automatyczne obrażenia po trafieniu: bez wydawania reakcji, nowego ataku i rzutu obronnego. MG zatwierdza odporności.</p>}
    {p.stage === 'attack' && <label>Typ ataku<select value={attackRange} onChange={e => setAttackRange(e.target.value)}><option value="auto">Według czaru</option><option value="melee">Wręcz (MG potwierdza)</option><option value="ranged">Dystansowy</option></select></label>}
    {p.zoneEvent && <p>Efekt chmury: nowy rzut obronny i aktualne odporności celu. Rozliczenie nie zużywa kolejnej akcji ani miejsca na czar.</p>}
    {p.delayedDamageId && <p>Obrażenia opóźnione na koniec tury celu. Bez nowego ataku, rzutu obronnego ani zużycia akcji lub miejsca na czar. MG ponownie zatwierdza aktualną odporność.</p>}
    {p.missed && <p>Pudło: połowa początkowych obrażeń, bez późniejszych obrażeń.</p>}
    {p.stage !== 'effect' && !later && !autoFailure && <TimedRollInputs actor={p.stage === 'save' ? savingTarget : caster} values={timedRolls} onChange={setTimedRolls} />}
    {!autoFailure && !later && p.stage === 'save' && savingTarget?.spellConditions?.some(e => e.kind === 'mind-sliver') && <label>Mind Sliver: odejmij k4<input required type="number" min={1} max={4} value={mindSliverRoll} onChange={e => setMindSliverRoll(e.target.value)} /></label>}
    {p.stage === 'attack' && attackTarget && <label><input type="checkbox" checked={within5Feet} onChange={e => setWithin5Feet(e.target.checked)} />MG potwierdza atak z odległości do 5 stóp (Prone / trafienie w bezbronnego).</label>}
    {p.stage === 'effect' && ['attack', 'save'].includes(p.spec.mode) && damageSource?.spellConditions?.some(e => e.kind === 'enfeebled') && <label>Ray of Enfeeblement: odejmij k8<input required type="number" min={1} max={8} value={enfeeblementRoll} onChange={e => setEnfeeblementRoll(e.target.value)} /></label>}{automaticAdvantage && <p>{p.stage === 'attack' ? 'Zdolność postaci daje automatyczne ułatwienie tego ataku.' : p.spec.save === 'dex' ? 'Unik, Haste lub cecha postaci: ułatwienie rzutu DEX.' : 'Szał: ułatwienie rzutu obronnego na Siłę.'}</p>}
    {canReckless && <label><input type="checkbox" checked={reckless} onChange={e => setReckless(e.target.checked)} />Reckless Attack — wybór przy pierwszym rzucie na atak. Ten czar nie używa Siły, ale ataki przeciwko tobie zyskają ułatwienie.</label>}
    {p.stage !== 'effect' ? autoFailure ? <p>Stan celu powoduje automatyczną porażkę tego rzutu obronnego. Zatwierdź wynik bez rzucania kością.</p> : <>
      <p>{p.stage === 'attack' ? 'Rzut na atak czarem' : `Rzut obronny (${p.spec.save?.toUpperCase()}): ${b.fighters.find(f => f.id === target?.id)?.name}`}</p>
      <RollDice later={later}><label>k20 bez premii<input required type="number" min={1} max={20} value={roll} onChange={e => setRoll(e.target.value)} /></label></RollDice>
      <label className="battle-check"><input type="checkbox" checked={advantage} onChange={e => setAdvantage(e.target.checked)} />Ułatwienie</label><label className="battle-check"><input type="checkbox" checked={disadvantage} onChange={e => setDisadvantage(e.target.checked)} />Utrudnienie</label>
      {automaticDisadvantage && <p>Ten rzut wymaga utrudnienia.</p>}
      {needsTwo && !later && <label>Drugi k20<input required type="number" min={1} max={20} value={roll2} onChange={e => setRoll2(e.target.value)} /></label>}
    </> : ['condition', 'timed-save', 'timed-condition'].includes(p.spec.mode) ? <p>Po potwierdzeniu odporności przez MG zastosuj wynik rzutów obronnych. Ten czar nie zadaje obrażeń.</p> : <><p>{p.spec.mode === 'temp-hp' ? 'Tymczasowe PW' : p.spec.mode === 'heal' ? 'Leczenie' : 'Obrażenia'}: {p.spec.components ? p.spec.components.map(c => `${c.dice}k${c.sides} ${c.type}`).join(' + ') : `${count}k${p.spec.sides}`}{p.spec.bonus ? ` + ${p.spec.bonus}` : ''}{p.critical ? ' · krytyk' : ''}. Podaj same kości; serwer doda premię i zastosuje wynik rzutu obronnego.</p><div className="battle-fields">{Array.from({ length: count }, (_, i) => <label key={i}>Kość {i + 1}<input required type="number" min={1} max={damageDice[i].sides} placeholder={`k${damageDice[i].sides} ${damageDice[i].type ?? ''}`} value={rolls[i] ?? ''} onChange={e => setRolls(old => { const next = [...old]; next[i] = e.target.value; return next; })} /></label>)}</div></>}
    {p.stage === 'effect' && !defensesReady && <p role="status">Oczekiwanie na GM. W panelu „GM: odporności i podatności” prowadzący musi zatwierdzić efekt obrażeń dla: {p.targets.filter(t => !t.defenseReady && !(t.saved && !p.spec.half)).map(t => b.fighters.find(f => f.id === t.id)?.name).join(', ')}. Domyślnie aplikacja stosuje obronę zapisaną dla celu. Wpisane kości pozostaną zachowane.</p>}
    {p.stage === 'effect' && Boolean(p.spec.clericVitality) && <label>Improved Potent Spellcasting: {p.spec.clericVitality} tymczasowych PW, jeśli czar zada obrażenia (do 60 stóp)<select value={vitalityId} onChange={e => setVitality(e.target.value)}>{b.fighters.filter(f => f.id === caster.id || isParty(f) && f.deathFailures < 3).map(f => <option key={f.id} value={f.id}>{f.name}</option>)}<option value="">Nikt</option></select></label>}
    {shifts && <fieldset><legend>{p.spec.repelling ? 'Repelling Blast' : 'Thorn Whip'}</legend>
      <label className="battle-check"><input type="checkbox" checked={shift.shiftTarget} onChange={e => setShift({ ...shift, shiftTarget: e.target.checked })} />{p.spec.repelling ? 'Odepchnij cel do 10 stóp w linii prostej od siebie.' : 'Przyciągnij cel do 10 stóp do siebie.'}</label>
      {shift.shiftTarget && <label className="battle-check"><input required type="checkbox" checked={shift.confirmedSize} onChange={e => setShift({ ...shift, confirmedSize: e.target.checked })} />MG potwierdza: cel ma rozmiar Large lub mniejszy.</label>}</fieldset>}
    {p.stage === 'effect' && canKnockOut(p) && <KnockOutChoice value={knockOut} onChange={setKnockOut} />}
    <button className="primary-button" disabled={controller.pending || p.stage === 'effect' && !defensesReady}>{p.stage === 'effect' && !defensesReady ? 'Oczekiwanie na zatwierdzenie GM' : later ? p.stage === 'attack' ? 'Zadeklaruj atak' : 'Zadeklaruj rzut' : 'Zatwierdź rzuty'}</button>
  </form>;
}

export function SpellDefenses({ controller }: { controller: Controller }) {
  const b = controller.response!.battle!, p = b.pending;
  const [heatHolder, setHeatHolder] = useState(true), [canDrop, setCanDrop] = useState(false);
  const [conditionImmune, setConditionImmune] = useState(false), [shapeShifted, setShapeShifted] = useState(false);
  if (p?.kind !== 'spell' || p.stage === 'heat-save' || ['heal', 'temp-hp'].includes(p.spec.mode)) return null;
  if (['condition', 'timed-save', 'timed-condition'].includes(p.spec.mode)) return <details open><summary>MG: odporność na efekt — {p.spellName}</summary>{p.targets.filter(t => !t.defenseReady && (!t.saved || p.spec.successRider)).map(t => <div key={t.id}><p>{b.fighters.find(f => f.id === t.id)?.name}</p><button disabled={controller.pending} onClick={() => void controller.mutate('act', { kind: 'spell-defense', targetId: t.id, multiplier: 1, conditionImmune: false })}>Efekt może działać</button><button disabled={controller.pending} onClick={() => void controller.mutate('act', { kind: 'spell-defense', targetId: t.id, multiplier: 1, conditionImmune: true })}>Cel odporny na efekt</button></div>)}</details>;
  return <details open><summary>GM: odporności i podatności — {p.spec.components?.map(c => c.type).join(' + ') ?? p.spec.type}</summary><p>Aplikacja uwzględni dane celu, aktywne efekty i wynik rzutu obronnego. Dodatkową obronę wybierz, gdy wynika z sytuacji.</p>{p.spec.heatMetal && <><label><input type="checkbox" checked={heatHolder} onChange={e => setHeatHolder(e.target.checked)} />Wybrany cel trzyma lub nosi przedmiot (nie tylko go dotyka).</label><label><input type="checkbox" checked={canDrop} onChange={e => setCanDrop(e.target.checked)} />Może upuścić przedmiot teraz (nie dotyczy np. założonego pancerza).</label></>}{p.spec.rider === 'moonbeam' && <label><input type="checkbox" checked={shapeShifted} onChange={e => setShapeShifted(e.target.checked)} />MG potwierdza inną przemianę celu (Wild Shape jest wykrywany automatycznie).</label>}{p.spec.rider && p.spec.rider !== 'moonbeam' && <label><input type="checkbox" checked={conditionImmune} onChange={e => setConditionImmune(e.target.checked)} />Wybrany cel jest odporny na nakładany stan (potwierdza MG).</label>}{p.targets.flatMap(t => [...new Set((p.spec.components ?? [p.spec]).map(c => c.type))].filter(type => !t.defenseReady && !Object.hasOwn(t.defenses ?? {}, type ?? '')).map(type => ({ ...t, damageType: type }))).map(t => <div className="stack-form" key={`${t.id}:${t.damageType}`}><label>{b.fighters.find(f => f.id === t.id)?.name} {t.damageType}<select disabled={controller.pending} defaultValue="" onChange={e => { if (e.target.value !== '') void controller.mutate('act', { kind: 'spell-defense', targetId: t.id, damageType: t.damageType, conditionImmune, shapeShifted, heatHolder, canDrop, multiplier: Number(e.target.value) }); }}><option value="">Zatwierdź efekt obrażeń</option><option value="1">Według danych celu</option><option value="0.5">Odporność — połowa</option><option value="0">Niewrażliwość — zero</option><option value="2">Podatność — podwójne</option></select></label></div>)}</details>;
}

export function ConcentrationForm({ controller, actor }: { controller: Controller; actor: Combatant }) {
  const [mindSliverRoll, setMindSliverRoll] = useState('');
  const [timedRolls, setTimedRolls] = useState<Record<string, number>>({});
  const [roll, setRoll] = useState('');
  const [roll2, setRoll2] = useState('');
  const [advantage, setAdvantage] = useState(false), [disadvantage, setDisadvantage] = useState(false);
  const [luck, setLuck] = useState('');
  const b = controller.response!.battle!, hexDis = hexDisadvantage(b, actor, 'con') || brutalSaveDisadvantage(actor), later = rollsLater(b, actor, 'save');
  return <form className="stack-form" onSubmit={e => { e.preventDefault(); void controller.mutate('act', { ...(luck ? { luckRoll: Number(luck) } : {}), kind: 'concentration', rollLater: later, ...halflingFields(e.currentTarget), ...timedRolls, mindSliverRoll: Number(mindSliverRoll), actorId: actor.id, roll: Number(roll), roll2: Number(roll2), advantage, disadvantage }); }}>
    {!later && <><HalflingLuck species={actor.species} /><TimedRollInputs actor={actor} values={timedRolls} onChange={setTimedRolls} />{actor.spellConditions?.some(e => e.kind === 'mind-sliver') && <label>Mind Sliver: odejmij k4<input required type="number" min={1} max={4} value={mindSliverRoll} onChange={e => setMindSliverRoll(e.target.value)} /></label>}</>}
    {later && <p>{actor.name}: koncentracja, ST {actor.concentrationDC}.</p>}
    <RollDice later={later}><label>{actor.name}: koncentracja, ST {actor.concentrationDC}. Podaj k20<input required type="number" min={1} max={20} value={roll} onChange={e => setRoll(e.target.value)} /></label></RollDice>
    <label className="battle-check"><input type="checkbox" checked={advantage} onChange={e => setAdvantage(e.target.checked)} />Ułatwienie wynikające ze zdolności lub efektu (uzgodnione z GM)</label><label className="battle-check"><input type="checkbox" checked={disadvantage} onChange={e => setDisadvantage(e.target.checked)} />Utrudnienie</label>
    {!later && advantage !== (disadvantage || hexDis) && <label>Drugi k20<input required type="number" min={1} max={20} value={roll2} onChange={e => setRoll2(e.target.value)} /></label>}
    {!later && <LuckInput actor={actor} value={luck} onChange={setLuck} />}
    <button className="primary-button" disabled={controller.pending}>{later ? 'Zadeklaruj rzut' : 'Sprawdź koncentrację'}</button></form>;
}
