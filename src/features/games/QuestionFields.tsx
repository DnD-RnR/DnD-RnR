import type { QuestionField } from './battle-types';

// Fields described by the server. Dice are typed in one by one, like everywhere
// else in the battle; the server checks every value against its own question.
export type FieldValues = Record<string, string | boolean | string[] | undefined>;
export const startingValues = (fields: QuestionField[] = []): FieldValues => Object.fromEntries(fields.map(field => [field.id,
  field.type === 'dice' ? Array<string>(field.count).fill('') : field.type === 'targets' ? [...field.value] : 'value' in field ? field.value ?? undefined : '']));
export const readValues = (fields: QuestionField[] = [], values: FieldValues) => Object.fromEntries(fields.map(field => {
  const value = values[field.id];
  return [field.id, field.type === 'dice' ? (value as string[]).map(Number) : field.type === 'number' ? Number(value) : value];
}));

export function DiceInputs({ label, count, sides, values, onChange }: { label: string; count: number; sides: number; values: string[]; onChange: (values: string[]) => void }) {
  const change = (index: number, value: string) => onChange(Array.from({ length: count }, (_, i) => i === index ? value : values[i] ?? ''));
  const input = (index: number) => <input required type="number" inputMode="numeric" min={1} max={sides} value={values[index] ?? ''} onChange={e => change(index, e.target.value)} />;
  if (count === 1) return <label>{label} (k{sides}){input(0)}</label>;
  return <fieldset><legend>{label}: {count}k{sides}</legend><div className="battle-fields">{Array.from({ length: count }, (_, i) => <label key={i}>Kość {i + 1} (k{sides}){input(i)}</label>)}</div></fieldset>;
}

export function QuestionFields({ fields = [], values, onChange }: { fields?: QuestionField[]; values: FieldValues; onChange: (values: FieldValues) => void }) {
  return <>{fields.map(field => {
    const value = values[field.id], set = (next: FieldValues[string]) => onChange({ ...values, [field.id]: next });
    if (field.type === 'dice') return <DiceInputs key={field.id} label={field.label} count={field.count} sides={field.sides} values={value as string[]} onChange={set} />;
    if (field.type === 'select') return <label key={field.id}>{field.label}<select value={(value ?? '') as string} required onChange={e => set(e.target.value)}>{field.value === null && <option value="" disabled>wybierz…</option>}{field.options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>;
    if (field.type === 'check') return <label className="battle-check" key={field.id}><input type="checkbox" checked={value === true} onChange={e => set(e.target.checked)} />{field.label}</label>;
    if (field.type === 'text') return <label key={field.id}>{field.label}<input maxLength={200} value={value as string} onChange={e => set(e.target.value)} /></label>;
    if (field.type === 'number') return <label key={field.id}>{field.label}<input required type="number" min={field.min} max={field.max} value={value as string} onChange={e => set(e.target.value)} /></label>;
    const chosen = value as string[];
    return <fieldset key={field.id}><legend>{field.label}{field.max < field.options.length ? ` (najwyżej ${field.max})` : ''}</legend>{field.options.map(option => <label className="battle-check" key={option.value}>
      <input type="checkbox" checked={chosen.includes(option.value)} disabled={!chosen.includes(option.value) && chosen.length >= field.max}
        onChange={e => set(e.target.checked ? [...chosen, option.value] : chosen.filter(id => id !== option.value))} />{option.label}</label>)}
      {field.min === 0 && !chosen.length && <small>Nikogo nie wybrano. To poprawna odpowiedź.</small>}</fieldset>;
  })}</>;
}
export const fieldsReady = (fields: QuestionField[] = [], values: FieldValues) => fields.every(field => field.type === 'select' ? values[field.id] != null : field.type !== 'targets' || (values[field.id] as string[]).length >= field.min);
