import type { FieldValue, QuestionField } from './battle-types';

// Fields described by the server. Dice are typed in one by one, like everywhere
// else in the battle; the server checks every value against its own question.
export type FieldValues = Record<string, FieldValue>;
export const startingValues = (fields: QuestionField[] = []): FieldValues => Object.fromEntries(fields.map(field => [field.id,
  field.type === 'dice' ? Array<string>(field.count).fill('') : field.type === 'targets' ? [...field.value] : field.type === 'shares' ? {} : field.type === 'select' ? field.value == null ? undefined : String(field.value) : 'value' in field ? field.value : '']));
export const readValues = (fields: QuestionField[] = [], values: FieldValues) => Object.fromEntries(fields.map(field => {
  const value = values[field.id];
  return [field.id, field.type === 'dice' ? (value as string[]).map(Number) : field.type === 'number' ? Number(value)
    : field.type === 'select' ? field.options.find(option => String(option.value) === value)?.value : field.type === 'shares' ? Object.fromEntries(Object.entries(value as Record<string, string>).filter(([, amount]) => Number(amount)).map(([id, amount]) => [id, Number(amount)])) : value];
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
    if (field.type === 'shares') {
      const given = value as Record<string, string>, left = field.total - sharesTotal(given);
      return <fieldset key={field.id}><legend>{field.label}</legend><div className="battle-fields">{field.options.map(option => <label key={option.value}>{option.label} (do {option.max})
        <input type="number" inputMode="numeric" min={0} max={option.max} value={given[option.value] ?? ''} onChange={e => set({ ...given, [option.value]: e.target.value })} /></label>)}</div>
        <small role="status">{left < 0 ? `O ${-left} za dużo.` : `Zostało do rozdzielenia: ${left} z ${field.total}.`}</small></fieldset>;
    }
    const chosen = value as string[];
    return <fieldset key={field.id}><legend>{field.label}{field.max < field.options.length ? ` (najwyżej ${field.max})` : ''}</legend>{field.options.map(option => <label className="battle-check" key={option.value}>
      <input type="checkbox" checked={chosen.includes(option.value)} disabled={!chosen.includes(option.value) && chosen.length >= field.max}
        onChange={e => set(e.target.checked ? [...chosen, option.value] : chosen.filter(id => id !== option.value))} />{option.label}</label>)}
      {field.min === 0 && !chosen.length && <small>Nikogo nie wybrano. To poprawna odpowiedź.</small>}</fieldset>;
  })}</>;
}
export const fieldsReady = (fields: QuestionField[] = [], values: FieldValues) => fields.every(field => field.type === 'select' ? values[field.id] != null : field.type === 'shares' ? sharesReady(field.total, values[field.id] as Record<string, string>) : field.type !== 'targets' || (values[field.id] as string[]).length >= field.min);
const sharesTotal = (given: Record<string, string>) => Object.values(given).reduce((sum, amount) => sum + Number(amount), 0);
const sharesReady = (total: number, given: Record<string, string>) => sharesTotal(given) > 0 && sharesTotal(given) <= total;
