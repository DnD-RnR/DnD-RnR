import { useState } from 'react';
import type { Ability } from './battle-types';
import { fieldsReady, QuestionFields, readValues, startingValues } from './QuestionFields';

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
  </details>{ability.due && <p className="ability-due">{ability.due}</p>}</li>)}</ul>;
}
