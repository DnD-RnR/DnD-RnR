import { useState } from 'react';
import type { useBattle } from './LiveBattle';
import type { Ability, FieldValue } from './battle-types';
import { fieldsReady, QuestionFields, readValues, startingValues } from './QuestionFields';
import { AbilityControls } from './AbilityControls';
import { BarbarianControls, CheckForm } from './BarbarianControls';
import { BarbarianFeatures } from './BarbarianFeatures';
import { PsiWarriorControls } from './PsiWarriorControls';
import { SpeciesControls } from './SpeciesControls';
import { WarlockControls } from './WarlockControls';

type Send = (body: Record<string, unknown>) => Promise<boolean>;

// One ability described by the server: what it does, what it costs and its form.
// The same component serves the battle and the character sheet.
function AbilityForm({ ability, pending, onSend }: { ability: Ability; pending: boolean; onSend: Send }) {
  const [values, setValues] = useState(() => startingValues(ability.fields));
  return <form className="stack-form" onSubmit={async e => {
    e.preventDefault();
    if (await onSend({ ...ability.send, ...readValues(ability.fields, values) })) setValues(startingValues(ability.fields));
  }}>
    <p>{ability.text}</p>
    <QuestionFields fields={ability.fields} values={values} onChange={setValues} />
    <button className="primary-button" disabled={pending || !fieldsReady(ability.fields, values)}>{ability.button}</button>
  </form>;
}
// The limits and the choices of a form may change after every action; then it starts anew.
const shape = (ability: Ability) => JSON.stringify(ability.fields);
export function AbilityList({ abilities, pending, onSend }: { abilities: Ability[]; pending: boolean; onSend: Send }) {
  return <ul className="ability-list">{abilities.map(ability => <li key={ability.id}><details>
    <summary><strong>{ability.name}</strong><span className="reaction-badges"><small>{ability.cost}</small>{ability.uses && <small>{ability.uses}</small>}</span></summary>
    <AbilityForm key={shape(ability)} ability={ability} pending={pending} onSend={onSend} />
  </details></li>)}</ul>;
}
export type { FieldValue };

// Everything that the creatures of this person can use now, in one place. Passive
// features are not here: the server adds them by itself.
export function AbilityPanel({ controller, turn }: { controller: ReturnType<typeof useBattle>; turn: boolean }) {
  const { response, pending, mutate } = controller, b = response!.battle!, actor = b.fighters[b.turn];
  const own = b.fighters.filter(f => f.characterId && response!.controlledIds.includes(f.id) && f.deathFailures < 3);
  const offered = b.fighters.filter(f => response!.abilities?.[f.id]?.length);
  return <section className="card ability-panel" aria-label="Zdolności postaci"><h2>Zdolności postaci</h2>
    {offered.map(f => <section key={f.id} aria-label={`Dostępne teraz: ${f.name}`}><h3>{offered.length > 1 || response!.gm ? `${f.name}: dostępne teraz` : 'Dostępne teraz'}</h3>
      <AbilityList abilities={response!.abilities![f.id]} pending={pending} onSend={body => mutate('act', { actorId: f.id, ...body })} /></section>)}
    {turn && <AbilityControls key={actor.id} controller={controller} actor={actor} />}
    <PsiWarriorControls controller={controller} />
    <BarbarianControls controller={controller} /><BarbarianFeatures controller={controller} /><WarlockControls controller={controller} />
    <SpeciesControls controller={controller} />
    {own.map(f => <CheckForm key={`check-${f.id}`} f={f} controller={controller} title={own.length > 1 ? `Test cechy / rzut obronny: ${f.name}` : undefined} />)}
  </section>;
}
