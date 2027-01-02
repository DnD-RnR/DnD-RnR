import { classLevel } from '../../../shared/class-levels.mjs';
import { useEffect, useState, type FormEvent } from 'react';
import { api, type Character, type CharacterStatistics } from '../../api';
import { weaponMasteryCount, weaponMasteryEligible, weaponMasterySwapsOne, weaponsSortedByName } from '../../../shared/weapon-mastery.mjs';
import { arcaneWarriorChoicesValid, fightingStyleCount, fightingStyles, selectedFightingStyles, wizardCantrips } from '../../../shared/fighting-style.mjs';
import { watchData } from '../../lib/live-sync';
import { FastCrafting, type Crafting } from './FastCrafting';
import { formatDice } from '../../lib/dice';

type Choices = CharacterStatistics['choices'];
type ChoicesData = {
  choices: Choices;
  abilityScores: Record<string, number | null>;
  crafting: Crafting | null;
};

const castingAbilities = [
  { id: 'int', label: 'Inteligencja' },
  { id: 'wis', label: 'Mądrość' },
  { id: 'cha', label: 'Charyzma' },
];

export function ChoicesTab({ character, active }: { character: Character; active: boolean }) {
  const [data, setData] = useState<ChoicesData | null>(null);
  const [draft, setDraft] = useState<Partial<Choices>>({});
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const count = weaponMasteryCount(character);
  const hasFightingStyle = fightingStyleCount(character) > 0;
  const route = '/characters/' + character.id + '/choices';

  useEffect(() => {
    if (!active) return;
    return watchData(() => api<ChoicesData>(route), setData,
      e => setError(e instanceof Error ? e.message : 'Nie udało się wczytać wyborów.'));
  }, [route, active, loadAttempt]);

  function change(patch: Partial<Choices>) {
    setDraft(previous => ({ ...previous, ...patch }));
    setError('');
    setMessage('');
  }

  if (!data) return <section className="choices-panel">
    <h2>Wybory</h2>
    {error ? <><p className="form-error" role="alert">{error}</p><button type="button" className="text-button" onClick={() => {
      setError('');
      setLoadAttempt(attempt => attempt + 1);
    }}>Ponów wczytanie</button></> : <p role="status">Wczytywanie wyborów…</p>}
  </section>;

  const { choices: saved, crafting, abilityScores } = data;
  if (!count && !hasFightingStyle && !crafting) return <section className="choices-panel">
    <h2>Wybory</h2><p>Ta postać nie ma obecnie wyborów zależnych od odpoczynku ani awansu.</p>
  </section>;

  const selected = { ...saved, ...draft };
  const values = selected.weaponMastery;
  const style = fightingStyles.find(entry => entry.id === selected.fightingStyle);
  const hasArcaneWarrior = selectedFightingStyles(selected).includes('arcane-warrior');
  const arcane = selected.arcaneWarrior ?? { cantrips: [], ability: '' };
  const needsArcaneWarrior = hasArcaneWarrior && !arcaneWarriorChoicesValid(arcane);
  const dirty = JSON.stringify(saved) !== JSON.stringify({ ...selected, weaponMastery: values.filter(Boolean) });
  const eligibleWeapons = weaponsSortedByName.filter(weapon => weaponMasteryEligible(character, weapon));

  function setWeapon(index: number, value: string) {
    const next = Array.from({ length: count }, (_, slot) => slot === index ? value : values[slot] ?? '');
    change({ weaponMastery: next });
  }

  function setCantrip(index: number, value: string) {
    const cantrips = [arcane.cantrips[0] ?? '', arcane.cantrips[1] ?? ''];
    cantrips[index] = value;
    change({ arcaneWarrior: { ...arcane, cantrips } });
  }

  function abilityLabel(id: string, label: string) {
    const score = abilityScores[id];
    if (score == null) return label;
    const modifier = Math.floor((score - 10) / 2);
    return label + ' · ' + score + ' (' + (modifier >= 0 ? '+' : '') + modifier + ')';
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !dirty || needsArcaneWarrior) return;
    const weaponMastery = values.filter(Boolean);
    if (new Set(weaponMastery).size !== weaponMastery.length) { setError('Każda broń może być wybrana tylko raz.'); return; }
    setPending(true); setError(''); setMessage('');
    try {
      const result = await api<{ choices: Choices }>(route, { ...selected, weaponMastery });
      setData(previous => previous && ({ ...previous, choices: result.choices }));
      setDraft({});
      setMessage('Wybory zapisane.');
    } catch (e) { setError(e instanceof Error ? e.message : 'Nie udało się zapisać wyborów.'); }
    finally { setPending(false); }
  }

  return <section className="choices-panel">
    <h2>Wybory</h2>
    <form className="stack-form choices-form" onSubmit={save}>
      <fieldset disabled={pending} aria-label="Wybory postaci" className="choices-grid">
        {hasFightingStyle && <section className="card choices-card" aria-labelledby="choices-style-heading">
          <div className="choices-card-heading"><h3 id="choices-style-heading">Styl walki</h3>
            {classLevel(character, 'Fighter') > 0 && <span className="choices-timing-advancement">Awans wojownika</span>}
          </div>
          <label>Fighting Style<select value={selected.fightingStyle} onChange={event => change({ fightingStyle: event.target.value })}>
            <option value="">Nie wybrano</option>
            {fightingStyles.map(entry => <option key={entry.id} value={entry.id} disabled={entry.id === selected.additionalFightingStyle}>{entry.name}</option>)}
          </select></label>
          {style && <p className="choices-help">{style.description}</p>}
          {hasArcaneWarrior && <section className="choices-arcane" aria-label="Arcane Warrior">
            <h4>Arcane Warrior</h4>
            <p className="choices-help">Wybierz dwie różne sztuczki czarodzieja i cechę czarowania.</p>
            <div className="choices-slots">
              {[0, 1].map(index => {
                const cantrip = wizardCantrips.find(spell => spell.id === arcane.cantrips[index]);
                return <div key={index}><label>Sztuczka {index + 1}<select value={arcane.cantrips[index] ?? ''} onChange={event => setCantrip(index, event.target.value)}>
                  <option value="">Wybierz sztuczkę…</option>
                  {wizardCantrips.map(spell => <option key={spell.id} value={spell.id} disabled={spell.id === arcane.cantrips[1 - index]}>{spell.name}</option>)}
                </select></label>{cantrip?.description && <details><summary>Opis sztuczki</summary><p className="choices-help">{formatDice(cantrip.description)}</p></details>}</div>;
              })}
            </div>
            <label>Cecha czarowania<select value={arcane.ability} onChange={event => change({ arcaneWarrior: { ...arcane, ability: event.target.value } })}>
              <option value="">Wybierz cechę…</option>
              {castingAbilities.map(ability => <option key={ability.id} value={ability.id}>{abilityLabel(ability.id, ability.label)}</option>)}
            </select></label>
          </section>}
        </section>}

        {count > 0 && <section className="card choices-card" aria-labelledby="choices-mastery-heading">
          <div className="choices-card-heading"><h3 id="choices-mastery-heading">Mistrzostwo broni</h3><span>Długi odpoczynek</span></div>
          <p className="choices-help">Wybierz do {count} rodzajów broni, z którymi masz biegłość. Po długim odpoczynku możesz wymienić {weaponMasterySwapsOne(character) ? 'jeden z nich' : 'dowolne z nich, w jednym zapisie'}.</p>
          <div className="choices-slots">{Array.from({ length: count }, (_, index) => <label key={index}>Broń {index + 1}
            <select value={values[index] ?? ''} onChange={event => setWeapon(index, event.target.value)}>
              <option value="">Nie wybrano</option>
              {eligibleWeapons.map(weapon => <option key={weapon.id} value={weapon.id} disabled={values.includes(weapon.id) && values[index] !== weapon.id}>
                {weapon.name} · {weapon.mastery}
              </option>)}
            </select>
          </label>)}</div>
        </section>}

        {crafting && <FastCrafting characterId={character.id} crafting={crafting} onCrafted={() => setLoadAttempt(attempt => attempt + 1)} />}
      </fieldset>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="choices-footer">
        <span role="status">{needsArcaneWarrior ? 'Uzupełnij sztuczki i cechę czarowania.' : dirty ? 'Niezapisane zmiany' : message}</span>
        <button type="submit" className="primary-button" disabled={pending || !dirty || needsArcaneWarrior}>{pending ? 'Zapisywanie…' : 'Zapisz wybory'}</button>
      </div>
    </form>
  </section>;
}
