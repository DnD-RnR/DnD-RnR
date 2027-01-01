import { conditionsOf } from '../../../shared/conditions.mjs';
import { sameSide } from '../../../shared/sides.mjs';
import { primalSkills } from '../../../shared/barbarian.mjs';
import type { Combat, Combatant } from './battle-types';

// The Hide and Search actions. The dice are asked for after the declaration.
export type StealthChoice = { confirmed: boolean; skill: string; soughtId: string; primal: boolean };
export const noStealthChoice: StealthChoice = { confirmed: false, skill: 'perception', soughtId: '', primal: false };
export const stealthBody = (kind: string, { confirmed, skill, soughtId, primal }: StealthChoice) => kind === 'hide' ? { confirmed, primal }
  : { skill, primal, targetId: skill === 'perception' && soughtId ? soughtId : null };
const searches = [['perception', 'Perception: ukryta istota lub rzecz'], ['insight', 'Insight: nastrój i zamiary'], ['medicine', 'Medicine: stan zdrowia, przyczyna śmierci'], ['survival', 'Survival: ślady, pożywienie']];

export function StealthFields({ kind, b, actor, value, onChange }: { kind: string; b: Combat; actor: Combatant; value: StealthChoice; onChange: (value: StealthChoice) => void }) {
  const skill = kind === 'hide' ? 'stealth' : value.skill, unseen = b.fighters.filter(f => !sameSide(f, actor) && conditionsOf(f).has('invisible'));
  return <>
    {kind === 'hide' ? <><p>Test Stealth przeciw ST 15. Sukces daje Invisible, a wynik staje się ST, by cię znaleźć. Ukrycie kończy atak, czar ze składową werbalną, hałas i odnalezienie przez wroga.</p>
      <label className="battle-check"><input type="checkbox" required checked={value.confirmed} onChange={e => onChange({ ...value, confirmed: e.target.checked })} />MG potwierdza: nie widzi cię żaden wróg, a miejsce jest mocno przesłonięte albo osłania cię co najmniej w trzech czwartych{actor.species === 'Niziołek (Halfling)' ? ' (Naturally Stealthy: wystarczy większa od ciebie istota)' : ''}.</label></>
      : <><label>Czego szukasz<select value={value.skill} onChange={e => onChange({ ...value, skill: e.target.value })}>{searches.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
        {value.skill === 'perception' && unseen.length > 0 && <label>Ukryty przeciwnik<select value={value.soughtId} onChange={e => onChange({ ...value, soughtId: e.target.value })}><option value="">Nikt konkretny, wynik odczyta MG</option>{unseen.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>}</>}
    {actor.rage && actor.rageProfile?.primalKnowledge && primalSkills.includes(skill) && <label className="battle-check"><input type="checkbox" checked={value.primal} onChange={e => onChange({ ...value, primal: e.target.checked })} />Primal Knowledge: użyj Siły</label>}
  </>;
}
