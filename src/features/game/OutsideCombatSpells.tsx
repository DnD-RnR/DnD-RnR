import { useState } from 'react';
import { api } from '../../api';
import { effectOptionLabel, formsUpTo } from '../../../shared/timed-effects.mjs';
import { interventionPayment, InterventionSpells, WishRests } from './InterventionSpells';
import type { SpellcastingState, SpellChoice } from '../games/battle-types';
import { featureNames } from '../games/CombatSpellForms';
import { companionForms, companionSources, spiritTypes } from '../../../shared/companions.mjs';

type Props = { characterId: number; state: SpellcastingState; onChange: (state: SpellcastingState) => void };
export function OutsideCombatSpells(props: Props) {
  return <><OutsideSpellForm {...props} /><InterventionSpells {...props}>{spells => <OutsideSpellForm {...props} intervention={spells} />}</InterventionSpells></>;
}
function OutsideSpellForm({ characterId, state, onChange, intervention }: Props & { intervention?: SpellChoice[] }) {
  const spells = intervention ?? state.spells, [wishRests, setWishRests] = useState<string[]>([]);
  const [effectChoice, setEffectChoice] = useState('');
  const [id, setId] = useState(''), [resource, setResource] = useState('');
  const [confirmed, setConfirmed] = useState(false), [pending, setPending] = useState(false);
  const [form, setForm] = useState(''), [spirit, setSpirit] = useState('Fey'), [companionName, setCompanionName] = useState(''), [travel, setTravel] = useState('fly');
  const [error, setError] = useState(''), [message, setMessage] = useState('');
  const spell = spells.find(s => s.id === id);
  const options = intervention ? interventionPayment(spell) : spell ? [
    ...(/or Ritual/i.test(spell.castingTime ?? '') || spell.ritualOnly ? [{ key: `ritual:${spell.level}`, label: 'Rytuał — dodatkowe 10 minut, bez slotu' }] : []),
    ...(!spell.ritualOnly && spell.level === 0 ? [{ key: 'cantrip:0', label: 'Sztuczka' }] : []),
    ...(spell.legacyFreeCast ? [{ key: `legacy:${spell.level}`, label: 'Czary gatunku — bez slotu' }] : []),
    ...(spell.featureCast ? [{ key: `${spell.featureCast}:${spell.level}`, label: featureNames[spell.featureCast] ?? 'Zdolność klasy — bez miejsca na czar' }] : []),
    ...(spell.originFreeCast ? [{ key: `origin:${spell.level}`, label: 'Atut Origin — bez slotu' }] : []),
    ...(spell.signatureFreeCast ? [{ key: `signature:${spell.level}`, label: 'Signature Spells — bez slotu' }] : []),
    ...(spell.naturalRecoveryFreeCast ? [{ key: `natural-recovery:${spell.level}`, label: 'Natural Recovery — bez slotu' }] : []),
    ...(spell.arcanumRemaining ? [{ key: `arcanum:${spell.level}`, label: 'Mystic Arcanum' }] : []),
    ...(!spell.ritualOnly && spell.level > 0 ? state.slots.filter(s => s.remaining > 0 && s.level >= spell.level).map(s => ({
      key: `${s.source}:${s.level}`,
      label: s.source === 'pact' ? `Magia Paktu · rzucenie z ${s.level}. kręgu · ${s.remaining}/${s.total} miejsc` : `${s.level}. krąg (${s.remaining}/${s.total})`,
    })) : []),
  ] : [];
  const selected = options.some(o => o.key === resource) ? resource : options[0]?.key ?? '';
  const [source, level] = selected.split(':');
  const calls = spell && companionSources[spell.id], forms = calls ? companionForms(spell.id, state.invocations) : [], chosenForm = forms.some(entry => entry.id === form) ? form : forms[0]?.id;
  const effectOptions = spell?.effect?.choice === 'form' ? formsUpTo(state.level ?? 1) : spell?.effect?.effectOptions;
  const travels = calls?.kind === 'familiar' && state.invocations?.includes('investment-of-the-chain-master');
  const onlyPactResource = options.length === 1 && (source === 'pact' || Boolean(intervention));
  const fields = <form className="stack-form" onSubmit={async e => {
    e.preventDefault(); if (pending || !spell || !selected) return;
    setPending(true); setError(''); setMessage('');
    try {
      const data = await api<{ spellcasting: SpellcastingState; cast?: { level: number; resolution: string }; waiting?: boolean }>(`/characters/${characterId}/spell-resources`, { kind: 'cast-outside-combat', version: state.resourceVersion, spellId: id, source, ...(intervention && id === 'wish' && { interventionRolls: wishRests.map(Number) }), level: source === 'pact' ? undefined : Number(level), confirmed, ...(calls && { companion: { form: chosenForm, name: companionName, ...(calls.kind === 'familiar' && { spirit }), ...(travels && { travel }) } }), effectChoice: effectChoice || effectOptions?.[0] });
      onChange(data.spellcasting);
      if (data.waiting || !data.cast) setMessage(`${spell.name}: ktoś w scenie może zareagować. Czar zadziała po jego decyzji, a do tego czasu nic nie jest zużyte.`);
      else setMessage(`Zapisano rzucenie ${spell.name}${data.cast.level ? ` z ${data.cast.level}. kręgu` : ''}. ${data.cast.resolution}`);
      setConfirmed(false);
    } catch (e) { setError(e instanceof Error ? e.message : 'Nie udało się rzucić czaru.'); }
    finally { setPending(false); }
  }}>
    <label>Czar<select required value={id} onChange={e => { setId(e.target.value); setEffectChoice(''); setResource(''); setConfirmed(false); }}><option value="">Wybierz czar</option>{spells.map(s => <option key={s.id} value={s.id}>{s.name} — {s.level}. krąg</option>)}</select></label>
    {spell && <>
      <p>{spell.castingTime} · {spell.range} · {spell.duration}</p><p className="item-description">{spell.description}</p>{!intervention && spell.upgrade && <p>{spell.upgrade}</p>}
      {onlyPactResource ? <p>{options[0].label}</p> : <label>Źródło<select required value={selected} onChange={e => setResource(e.target.value)}>{!options.length && <option value="">Brak dostępnego zasobu</option>}{options.map(o => <option key={o.key} value={o.key}>{o.label}</option>)}</select></label>}
      {intervention && spell.id === 'wish' && <WishRests values={wishRests} onChange={setWishRests} />}
      {calls && <>{forms.length > 1 && <label>Forma<select value={chosenForm} onChange={e => setForm(e.target.value)}>{forms.map(entry => <option key={entry.id} value={entry.id}>{entry.name}</option>)}</select></label>}
        {calls.kind === 'familiar' && <label>Rodzaj ducha<select value={spirit} onChange={e => setSpirit(e.target.value)}>{spiritTypes.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>}
        {travels && <label>Szybkość 40 stóp<select value={travel} onChange={e => setTravel(e.target.value)}><option value="fly">Lot</option><option value="swim">Pływanie</option></select></label>}
        <label>Imię (opcjonalnie)<input maxLength={60} value={companionName} onChange={e => setCompanionName(e.target.value)} /></label></>}
      <label><input required type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />Potwierdzam z MG pełny czas rzucania, komponenty i warunki czaru. Efekty poza walką rozstrzyga MG.</label>
      <button disabled={pending || !selected}>Zapisz rzucenie czaru</button>
    </>}
    {spell && effectOptions && <label>{spell.effect?.choice === 'form' ? 'Postać bestii' : 'Wariant efektu'}<select value={effectChoice || effectOptions[0]} onChange={e => setEffectChoice(e.target.value)}>{effectOptions.map(choice => <option key={choice} value={choice}>{effectOptionLabel(choice)}</option>)}</select></label>}
    {error && <p role="alert">{error}</p>}{message && <p role="status">{message}</p>}
  </form>;
  return intervention ? fields : <details><summary>Rzuć czar poza walką / wykonaj rytuał</summary>{fields}</details>;
}
