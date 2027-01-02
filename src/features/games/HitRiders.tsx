import type { Rider } from './battle-types';
import { DiceInputs } from './QuestionFields';

// What the attacker may add to this hit. The server lists it with the hit and
// checks it again with the damage; nothing is chosen in advance.
export type ChosenRiders = Record<string, { rolls: string[]; type: string; option: boolean } | undefined>;
const diceOf = (rider: Rider, critical: boolean) => rider.dice ? rider.dice[0] * (critical ? 2 : 1) : 0;
export function ridersBody(riders: Rider[] = [], chosen: ChosenRiders, critical: boolean) {
  const used = riders.filter(rider => chosen[rider.id]);
  return used.length ? { riders: Object.fromEntries(used.map(rider => {
    const { rolls, type, option } = chosen[rider.id]!;
    return [rider.id, { ...(rider.dice && { rolls: Array.from({ length: diceOf(rider, critical) }, (_, i) => Number(rolls[i])) }), ...(rider.types && { type }), ...(rider.option && { option }) }];
  })) } : {};
}
export function HitRiders({ riders = [], critical, chosen, onChange }: { riders?: Rider[]; critical: boolean; chosen: ChosenRiders; onChange: (chosen: ChosenRiders) => void }) {
  return <>{riders.map(rider => {
    const value = chosen[rider.id], count = diceOf(rider, critical), set = (next: ChosenRiders[string]) => onChange({ ...chosen, [rider.id]: next });
    const dice = rider.dice ? ` · ${count}k${rider.dice[1]}` : '';
    return <fieldset key={rider.id}><legend>{rider.label}{dice}</legend>
      <label className="battle-check"><input type="checkbox" checked={Boolean(value)} onChange={e => set(e.target.checked ? { rolls: [], type: rider.types?.[0].value ?? '', option: false } : undefined)} />Użyj: {rider.label}</label>
      <small>{rider.text}{rider.uses ? ` ${rider.uses}.` : ''}</small>
      {value && <>
        {rider.types && <label>Typ obrażeń: {rider.label}<select value={value.type} onChange={e => set({ ...value, type: e.target.value })}>{rider.types.map(type => <option key={type.value} value={type.value}>{type.label}</option>)}</select></label>}
        {rider.dice && <DiceInputs label={rider.label} count={count} sides={rider.dice[1]} values={value.rolls} onChange={rolls => set({ ...value, rolls })} />}
        {rider.option && <label className="battle-check"><input type="checkbox" checked={value.option} onChange={e => set({ ...value, option: e.target.checked })} />{rider.option}</label>}
      </>}
    </fieldset>;
  })}</>;
}
