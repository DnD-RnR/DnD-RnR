import { firstClass, classLevel, proficiencyBonus } from '../../../shared/class-levels.mjs';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type Character, type CharacterStatistics } from '../../api';
import { advancementPreview, advancementSource, featIncrease, hasLevelFeat, levelFeatOptions, type AdvancementDraft } from '../../../shared/advancement.mjs';
import options from '../../../shared/character-options.json';
import definitions from '../../../shared/statistics.json' with { type: 'json' };
import { weaponMasteryCount, weaponMasteryEligible, weaponsSortedByName } from '../../../shared/weapon-mastery.mjs';
import { arcaneWarriorChoicesValid, fightingStyleCount, fightingStyles, selectedFightingStyles, wizardCantrips } from '../../../shared/fighting-style.mjs';
import { characterTraits } from '../../../shared/character-traits.mjs';
import { spellById, spellcastingProfile } from '../../../shared/spellcasting.mjs';
import { formatDice } from '../../lib/dice';
import { SpellSelection } from './SpellSelection';
import { TraitSelection } from './TraitSelection';

export type Advancement = { id: string; characterId: number; characterName?: string; fromLevel: number; toLevel: number; reason: string; gmName: string; grantedAt: number; completedAt?: number; status: 'pending' | 'completed' | 'reverted' | 'cancelled'; version: number; draft: AdvancementDraft; hpGain?: number; features?: string[] };
type Data = { character: Character; statistics: CharacterStatistics; base: string; blockedByBattle: boolean; pending: Advancement | null; history: Advancement[] };
const statusLabel = { pending: 'Oczekuje', completed: 'Ukończony', reverted: 'Cofnięty', cancelled: 'Anulowany' };
const wizardSteps = [
  { id: 'hp', label: 'PW', title: 'Punkty wytrzymałości' },
  { id: 'choices', label: 'Wybory', title: 'Wybory na nowym poziomie' },
  { id: 'spells', label: 'Magia', title: 'Sztuczki i czary' },
  { id: 'review', label: 'Podsumowanie', title: 'Sprawdź zmiany' },
] as const;
type Step = (typeof wizardSteps)[number]['id'];
export function AdvancementHistory({ entries }: { entries: Advancement[] }) {
  return entries.length ? <ol className="advancement-history">{entries.map(entry => <li key={entry.id}><strong>{entry.fromLevel} → {entry.toLevel} poziom · {statusLabel[entry.status]}</strong><p>{entry.reason}</p><small>{entry.gmName} · {new Date(entry.grantedAt).toLocaleDateString('pl-PL')}</small>{entry.hpGain !== undefined && <p>+{entry.hpGain} maksymalnych PW{entry.draft.featMode === 'feat' && ` · ${entry.draft.feat}`}{Object.entries(entry.draft.increases ?? {}).filter(([, value]) => value).map(([id, value]) => ` · ${definitions.abilities.find(a => a.id === id)?.label} +${value}`)}</p>}{!!entry.features?.length && <p>{entry.features.join(' · ')}</p>}</li>)}</ol> : <p>Historia rozwoju pojawi się po przyznaniu pierwszego awansu przez GM.</p>;
}
export function AdvancementTab({ characterId, onChanged }: { characterId: number; onChanged: (character: Character) => void }) {
  const [data, setData] = useState<Data | null>(null);
  const [draft, setDraft] = useState<AdvancementDraft>({});
  const [step, setStep] = useState<Step>('hp');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const stepFields = useRef<HTMLFieldSetElement>(null);
  const arcaneSection = useRef<HTMLElement>(null);
  const load = useCallback(async () => {
    const result = await api<Data>(`/characters/${characterId}/advancement`);
    let savedDraft = result.pending?.draft ?? {};
    if (result.pending && savedDraft.choices) {
      const saved = result.statistics.choices.weaponMastery ?? [];
      const selected = savedDraft.choices.weaponMastery;
      const freeSlots = Math.max(0, weaponMasteryCount({ ...result.character, level: result.pending.toLevel }) - saved.length);
      const additions = saved.every(id => selected.includes(id)) ? selected : selected.slice(saved.length);
      const newWeapons = [...new Set(additions.filter(id => id && !saved.includes(id)))].slice(0, freeSlots);
      savedDraft = { ...savedDraft, choices: { ...savedDraft.choices, weaponMastery: [...saved, ...newWeapons] } };
    }
    setData(result); setDraft(savedDraft); onChanged({ ...result.character, pendingAdvancement: result.pending ? 1 : 0 });
  }, [characterId, onChanged]);
  useEffect(() => { void load().catch(e => setError(e.message)); }, [load]);
  async function submit(complete: boolean) {
    if (!data?.pending || pending) return;
    setPending(true); setError(''); setMessage('');
    try {
      const result = await api<{ pending: Advancement }>(`/characters/${characterId}/advancement/${complete ? 'complete' : 'draft'}`, { id: data.pending.id, version: data.pending.version, base: data.base, draft });
      if (complete) { await load(); setStep('hp'); setMessage('Awans ukończony. Karta postaci została zaktualizowana.'); }
      else { setData({ ...data, pending: result.pending }); setMessage('Postęp zapisany. Możesz wrócić do kreatora później.'); }
    } catch (e) { setError(e instanceof Error ? e.message : 'Nie udało się zapisać awansu.'); }
    finally { setPending(false); }
  }
  if (!data) return <section className="equipment-section"><h2>Rozwój postaci</h2>{error ? <p role="alert" className="form-error">{error}</p> : <p role="status">Wczytywanie rozwoju…</p>}<button className="text-button" onClick={() => void load().catch(e => setError(e.message))}>Odśwież</button></section>;
  const preview = advancementPreview(data.character, data.statistics, draft);
  const next = preview.character, stats = preview.statistics;
  const choices = stats.choices;
  const masteryCount = weaponMasteryCount(next);
  const masteryWeapons = weaponsSortedByName.filter(weapon => weaponMasteryEligible(next, weapon));
  const savedMasteries = data.statistics.choices.weaponMastery ?? [];
  const selectedMasteries = choices.weaponMastery ?? [];
  const subclassOptions = options.classes.find(c => c.name === next.class)?.subclasses ?? [];
  const featOptions = levelFeatOptions(next, data.statistics);
  const raise = draft.featMode === 'feat' ? featIncrease(draft.feat) : null;
  const spellProfile = spellcastingProfile(next, stats.spells, stats.traits);
  const hasSpellChoices = spellProfile.choices.length > 0 || spellProfile.groups.length > 0;
  const steps = wizardSteps.filter(item => item.id !== 'spells' || hasSpellChoices);
  const stepIndex = Math.max(0, steps.findIndex(item => item.id === step));
  const currentStep = steps[stepIndex];
  const traitGroups = characterTraits(next, stats).groups;
  const newTraitChoices = traitGroups.some(group => ['invocations', 'druidForms', 'maneuvers'].includes(group.id) || (data.statistics.traits[group.id]?.length ?? 0) < group.limit);
  const maximumHp = preview.hpStatsError || preview.hpGain === null ? '?' : stats.values.maxHp ?? '?';
  const currentHp = preview.hpStatsError || preview.hpGain === null ? '?' : stats.values.hp ?? '?';
  const levelTransition = `${data.character.level} → ${next.level}`;
  const addedMasteries = selectedMasteries.filter(id => id && !savedMasteries.includes(id));
  const changedAbilities = definitions.abilities.filter(ability => stats.values[ability.id] !== data.statistics.values[ability.id]);
  const styleChanged = choices.fightingStyle !== data.statistics.choices.fightingStyle;
  const chosenStyle = fightingStyles.find(style => style.id === choices.fightingStyle)?.name;
  const additionalStyleChanged = (choices.additionalFightingStyle ?? '') !== (data.statistics.choices.additionalFightingStyle ?? '');
  const additionalStyle = fightingStyles.find(style => style.id === choices.additionalFightingStyle)?.name;
  const styleCount = fightingStyleCount(next);
  const hasArcaneWarrior = selectedFightingStyles(choices).includes('arcane-warrior');
  const arcaneWarrior = choices.arcaneWarrior ?? { cantrips: [], ability: '' };
  const needsArcaneWarrior = hasArcaneWarrior && !arcaneWarriorChoicesValid(arcaneWarrior);
  const arcaneAbility = definitions.abilities.find(ability => ability.id === arcaneWarrior.ability)?.label;
  const spellUpdates = spellProfile.groups.flatMap(group => {
    const before = data.statistics.spells.selections[group.id] ?? [];
    const after = stats.spells.selections[group.id] ?? [];
    const additions = after.filter(id => !before.includes(id));
    const removals = before.filter(id => !after.includes(id));
    return additions.length || removals.length ? [{ label: group.label, additions, removals }] : [];
  });
  const spellNames = (ids: string[]) => ids.map(id => spellById.get(id)?.name ?? id).join(', ');
  function update(patch: Partial<AdvancementDraft>) { setDraft(value => ({ ...value, ...patch })); setMessage(''); setError(''); }
  function updateChoices(patch: Partial<CharacterStatistics['choices']>) { update({ choices: { ...choices, ...patch } }); }
  function selectArcaneCantrip(index: number, id: string) {
    const cantrips = [arcaneWarrior.cantrips[0] ?? '', arcaneWarrior.cantrips[1] ?? ''];
    cantrips[index] = id;
    updateChoices({ arcaneWarrior: { ...arcaneWarrior, cantrips } });
  }
  function withMasteryChoice(index: number, id: string) {
    return Array.from({ length: masteryCount }, (_, slot) => slot === index ? id : selectedMasteries[slot] ?? '');
  }
  function moveStep(target: Step) {
    setStep(target);
    requestAnimationFrame(() => stepFields.current?.focus());
  }
  return <section className="equipment-section advancement-panel">
    <div className="advancement-heading"><h2>Rozwój postaci</h2>
      {data.pending && <span className="advancement-level">Poziom {levelTransition}</span>}
    </div>
    {data.pending ? <>
      <div className="advancement-milestone"><strong>Kamień milowy</strong><p>{data.pending.reason}</p><small>{data.pending.gmName}</small></div>
      {data.blockedByBattle && <p className="advancement-help" role="status">Trwa walka. Zapisz wybory teraz, a awans zatwierdź po walce.</p>}
      {preview.hpStatsError && <p role="alert" className="form-error">{preview.hpStatsError}</p>}
      <nav className="advancement-steps" aria-label="Kroki awansu">{steps.map((item, index) => <button key={item.id} type="button" aria-current={currentStep.id === item.id ? 'step' : undefined} disabled={pending} onClick={() => moveStep(item.id)}>
        <span aria-hidden="true">{index + 1}</span>{item.label}
      </button>)}</nav>
      <fieldset ref={stepFields} tabIndex={-1} disabled={pending} className="advancement-fields"><legend>{currentStep.title}</legend>
      {currentStep.id === 'hp' && <>
        <div className="advancement-hp-options" role="group" aria-label="Sposób przyrostu PW">
          <button type="button" aria-pressed={draft.hpMode !== 'roll'} onClick={() => update({ hpMode: 'fixed' })}>Stała wartość <strong>{preview.hitDie ? preview.hitDie / 2 + 1 : '?'}</strong></button>
          <button type="button" aria-pressed={draft.hpMode === 'roll'} onClick={() => update({ hpMode: 'roll' })}>Rzut kością <strong>k{preview.hitDie ?? '?'}</strong></button>
        </div>
        {draft.hpMode === 'roll' && <label className="advancement-hp-roll">Wynik k{preview.hitDie}<input type="number" min={1} max={preview.hitDie ?? 12} value={draft.hpRoll ?? ''} onChange={e => update({ hpRoll: Number.isNaN(e.target.valueAsNumber) ? null : e.target.valueAsNumber })} /></label>}
        <dl className="advancement-facts advancement-hp-facts">
          <div><dt>Maksymalne PW</dt><dd>{preview.previousMaxHp ?? '?'} → {maximumHp}</dd></div>
          <div><dt>Bieżące PW</dt><dd>{data.statistics.values.hp ?? '?'} → {currentHp}</dd></div>
          <div><dt>Łączny przyrost</dt><dd>{preview.hpGain === null ? '—' : `+${preview.hpGain}`}</dd></div>
        </dl>
        <p className="advancement-help">Przyrost uwzględnia Kondycję oraz premie z gatunku i atutów.</p>
      </>}
      {currentStep.id === 'choices' && <>
        {firstClass(data.character).level === 2 && <label>Wybierz podklasę<select value={draft.subclass ?? ''} onChange={e => update({ subclass: e.target.value })}><option value="">Wybierz podklasę…</option>{subclassOptions.map(name => <option key={name}>{name}</option>)}</select></label>}
        {hasLevelFeat(next) && <div className="advancement-choice-block">
          <label>Nagroda za poziom<select value={draft.featMode ?? 'asi'} onChange={e => update({ featMode: e.target.value as 'asi' | 'feat', feat: '', increases: {} })}><option value="asi">Zwiększenie cech (+2 lub +1/+1, maks. 20)</option><option value="feat">Atut z dostępnego katalogu</option></select></label>
          {draft.featMode === 'feat' ? <><p>Atuty pochodzenia, atuty ogólne, których wymagania postać spełnia, a od poziomu 19 także Epic Boons.</p><label>Atut<select value={draft.feat ?? ''} onChange={e => update({ feat: e.target.value, increases: {} })}><option value="">Wybierz atut…</option>{featOptions.map(feat => <option key={feat.name}>{feat.name}</option>)}</select></label><p>{featOptions.find(feat => feat.name === draft.feat)?.description}</p>{raise && <label>{raise.feat.name}: +1 do cechy (najwyżej do {raise.max})<select value={Object.keys(draft.increases ?? {}).find(id => draft.increases?.[id]) ?? ''} onChange={e => update({ increases: { [e.target.value]: 1 } })}><option value="">Wybierz...</option>{definitions.abilities.filter(a => raise.feat.abilities.includes(a.id)).map(a => <option key={a.id} value={a.id}>{a.label}</option>)}</select></label>}</> : <div className="statistics-fields">{definitions.abilities.map(ability => <label key={ability.id}>{ability.label} ({data.statistics.values[ability.id] ?? 'brak'} → {stats.values[ability.id] ?? 'brak'})<select value={draft.increases?.[ability.id] ?? 0} onChange={e => update({ increases: { ...draft.increases, [ability.id]: Number(e.target.value) } })}>{[0,1,2].map(n => <option key={n} value={n}>+{n}</option>)}</select></label>)}</div>}
        </div>}
        {masteryCount > savedMasteries.length && <div className="advancement-choice-block statistics-fields">
          {Array.from({ length: masteryCount - savedMasteries.length }, (_, slot) => {
            const index = savedMasteries.length + slot;
            const selected = selectedMasteries[index] ?? '';
            return <label key={index}>Weapon Mastery {index + 1}
              <select value={selected} onChange={event => updateChoices({ weaponMastery: withMasteryChoice(index, event.target.value) })}>
                <option value="">Wybierz broń…</option>
                {masteryWeapons.map(weapon => <option key={weapon.id} value={weapon.id} disabled={weapon.id !== selected && selectedMasteries.includes(weapon.id)}>{weapon.name}</option>)}
              </select>
            </label>;
          })}
        </div>}
        {styleCount > 0 && <div className="advancement-choice-block">
          <label>Fighting Style<select value={choices.fightingStyle} onChange={e => updateChoices({ fightingStyle: e.target.value })}>
            <option value="">{classLevel(next, 'Paladin') ? 'Brak / Blessed Warrior' : 'Wybierz styl…'}</option>
            {fightingStyles.map(style => <option value={style.id} key={style.id} disabled={style.id === choices.additionalFightingStyle}>{style.name}</option>)}
          </select></label>
          {styleCount > 1 && <label>Dodatkowy Fighting Style<select value={choices.additionalFightingStyle ?? ''} onChange={e => updateChoices({ additionalFightingStyle: e.target.value })}>
            <option value="">Wybierz dodatkowy styl…</option>
            {fightingStyles.map(style => <option value={style.id} key={style.id} disabled={style.id === choices.fightingStyle}>{style.name}</option>)}
          </select></label>}
          {hasArcaneWarrior && <section ref={arcaneSection} tabIndex={-1} className="advancement-arcane-warrior" aria-label="Arcane Warrior">
            <h3>Arcane Warrior</h3>
            <p className="advancement-help">Wybierz dwie różne sztuczki czarodzieja i jedną cechę czarowania.</p>
            <div className="statistics-fields">
              {[0, 1].map(index => <label key={index}>Sztuczka {index + 1}<select aria-required="true" value={arcaneWarrior.cantrips[index] ?? ''} onChange={e => selectArcaneCantrip(index, e.target.value)}>
                <option value="">Wybierz sztuczkę…</option>
                {wizardCantrips.map(spell => <option value={spell.id} key={spell.id} disabled={spell.id === arcaneWarrior.cantrips[1 - index]}>{spell.name}</option>)}
              </select></label>)}
              <label>Cecha czarowania<select aria-required="true" value={arcaneWarrior.ability} onChange={e => updateChoices({ arcaneWarrior: { ...arcaneWarrior, ability: e.target.value } })}>
                <option value="">Wybierz cechę…</option>
                {definitions.abilities.filter(ability => ['int', 'wis', 'cha'].includes(ability.id)).map(ability => <option value={ability.id} key={ability.id}>{ability.label}</option>)}
              </select></label>
            </div>
          </section>}
        </div>}
        {!!traitGroups.length && (newTraitChoices
          ? <div className="advancement-choice-block"><h3>Biegłości i inne wybory</h3><TraitSelection compact character={next} statistics={stats} onChange={traits => update({ traits })} /></div>
          : <details className="advancement-disclosure"><summary>Biegłości i inne zapisane wybory</summary><TraitSelection compact character={next} statistics={stats} onChange={traits => update({ traits })} /></details>)}
      </>}
      {currentStep.id === 'spells' && <>
        {classLevel(next, 'Wizard') > 0 && <p className="advancement-help">Zachowaj dotychczasowe czary w księdze i dodaj co najmniej dwa nowe za poziom.</p>}
        <SpellSelection compact character={next} value={stats.spells} traits={stats.traits} onChange={spells => update({ spells })} />
      </>}
      {currentStep.id === 'review' && <>
        <dl className="advancement-facts">
          <div><dt>Poziom</dt><dd>{levelTransition}</dd></div>
          <div><dt>Maksymalne PW</dt><dd>{preview.previousMaxHp ?? '?'} → {maximumHp}</dd></div>
          <div><dt>Bieżące PW</dt><dd>{data.statistics.values.hp ?? '?'} → {currentHp}</dd></div>
          <div><dt>Premia z biegłości</dt><dd>+{proficiencyBonus(data.character.level)} → +{stats.proficiency}</dd></div>
        </dl>
        <dl className="advancement-review-list">
          {firstClass(next).level >= 3 && <div><dt>Podklasa</dt><dd>{next.subclass || 'Do wyboru'}</dd></div>}
          {draft.featMode === 'feat' && <div><dt>Atut</dt><dd>{draft.feat || 'Do wyboru'}</dd></div>}
          {changedAbilities.map(ability => <div key={ability.id}><dt>{ability.label}</dt><dd>{data.statistics.values[ability.id]} → {stats.values[ability.id]}</dd></div>)}
          {!!addedMasteries.length && <div><dt>Nowe Weapon Mastery</dt><dd>{addedMasteries.map(id => weaponsSortedByName.find(weapon => weapon.id === id)?.name ?? id).join(', ')}</dd></div>}
          {styleChanged && <div><dt>Fighting Style</dt><dd>{chosenStyle ?? 'Brak / Blessed Warrior'}</dd></div>}
          {additionalStyleChanged && <div><dt>Dodatkowy Fighting Style</dt><dd>{additionalStyle ?? 'Brak'}</dd></div>}
          {hasArcaneWarrior && <div><dt>Arcane Warrior</dt><dd>{needsArcaneWarrior
            ? <button type="button" className="text-button" onClick={() => { setStep('choices'); requestAnimationFrame(() => arcaneSection.current?.focus()); }}>Uzupełnij sztuczki i cechę czarowania</button>
            : `${spellNames(arcaneWarrior.cantrips)} · ${arcaneAbility}`}</dd></div>}
          {spellUpdates.map(group => <div key={group.label}><dt>{group.label}</dt><dd>{group.additions.length ? `Dodano: ${spellNames(group.additions)}` : ''}{!!group.additions.length && !!group.removals.length && <br />}{group.removals.length ? `Usunięto: ${spellNames(group.removals)}` : ''}</dd></div>)}
        </dl>
        {!!preview.features.length && <details className="advancement-disclosure"><summary>Nowe zdolności ({preview.features.length})</summary><ul>{preview.features.map(feature => <li key={`${feature.source}:${feature.name}`}><a href={feature.url} target="_blank" rel="noreferrer">{feature.name}</a>{feature.description && <p>{formatDice(feature.description)}</p>}</li>)}</ul></details>}
      </>}
      </fieldset>
      {error && <p role="alert" className="form-error">{error}</p>}{message && <p role="status">{message}</p>}
      <div className="advancement-actions">
        <button type="button" className="text-button" disabled={pending} onClick={() => void submit(false)}>Zapisz i dokończ później</button>
        <div>
          {stepIndex > 0 && <button type="button" className="text-button" disabled={pending} onClick={() => moveStep(steps[stepIndex - 1].id)}>Wstecz</button>}
          {currentStep.id !== 'review' ? <button type="button" className="primary-button" disabled={pending} onClick={() => moveStep(steps[stepIndex + 1].id)}>Dalej</button>
            : <button type="button" className="primary-button" disabled={pending || data.blockedByBattle || !!preview.hpStatsError || needsArcaneWarrior} onClick={() => void submit(true)}>{pending ? 'Zapisywanie…' : 'Zatwierdź awans'}</button>}
        </div>
      </div>
    </> : <>
      {error && <p role="alert" className="form-error">{error}</p>}{message && <p role="status">{message}</p>}
      <p>GM odblokuje kolejny poziom po osiągnięciu kamienia milowego przygody.{data.character.level >= 20 && ' Osiągnięto maksymalny poziom 20.'}</p>
    </>}
    <div className="advancement-footer">
      <details className="advancement-disclosure"><summary>Historia rozwoju ({data.history.length})</summary><AdvancementHistory entries={data.history} /></details>
      <div className="advancement-footer-links">
        <a href={advancementSource} target="_blank" rel="noreferrer">Zasady awansu (D&amp;D 2024)</a>
        <button type="button" className="text-button" disabled={pending} onClick={() => {
          if (!data.pending || window.confirm('Odświeżyć rozwój? Niezapisane wybory kreatora zostaną zastąpione ostatnim zapisem.')) void load().catch(e => setError(e.message));
        }}>Odśwież</button>
      </div>
    </div>
  </section>;
}
