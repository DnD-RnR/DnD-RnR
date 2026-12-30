import { useState } from 'react';
import { masteryProperties } from '../../../shared/weapon-mastery.mjs';
import { KnockOutChoice } from './KnockoutControls';
import type { useBattle } from './LiveBattle';
import type { Attack, Combatant } from './battle-types';

const replacements = ['Push', 'Sap', 'Slow'];

// Fighter, level 9: Tactical Master. Everyone else only sees what the weapon does.
export function MasteryChoice({ actor, attack, value, onChange }: { actor: Combatant; attack: Attack; value: string; onChange: (value: string) => void }) {
  if (!attack.mastery) return null;
  const chosen = value || attack.mastery;
  return <>
    {actor.fighter?.tacticalMaster && <label>Tactical Master: właściwość tego ataku
      <select value={value} onChange={event => onChange(event.target.value)}>
        <option value="">{attack.mastery} (własna)</option>
        {replacements.filter(name => name !== attack.mastery).map(name => <option key={name}>{name}</option>)}
      </select></label>}
    <p>Weapon Mastery, {chosen}: {masteryProperties[chosen]}</p>
  </>;
}

export type MasteryResult = { push: boolean; pushFeet: string; confirmedSize: boolean; topple: boolean };
export const noMasteryResult: MasteryResult = { push: false, pushFeet: '10', confirmedSize: false, topple: true };
export const masteryBody = (mastery: string | null | undefined, value: MasteryResult) => mastery === 'Push' && value.push
  ? { pushFeet: Number(value.pushFeet), confirmedSize: value.confirmedSize } : mastery === 'Topple' && value.topple ? { topple: true } : {};

export function MasteryResultInputs({ mastery, value, onChange }: { mastery?: string | null; value: MasteryResult; onChange: (value: MasteryResult) => void }) {
  if (mastery === 'Topple') return <label className="battle-check"><input type="checkbox" checked={value.topple} onChange={event => onChange({ ...value, topple: event.target.checked })} />Topple: cel wykonuje rzut obronny na Kondycję, przy porażce pada (Prone).</label>;
  if (mastery !== 'Push') return null;
  return <fieldset><legend>Push</legend>
    <label className="battle-check"><input type="checkbox" checked={value.push} onChange={event => onChange({ ...value, push: event.target.checked })} />Odepchnij cel w linii prostej od siebie.</label>
    {value.push && <>
      <label>O ile stóp (1–10)<input required type="number" inputMode="numeric" min={1} max={10} value={value.pushFeet} onChange={event => onChange({ ...value, pushFeet: event.target.value })} /></label>
      <label className="battle-check"><input required type="checkbox" checked={value.confirmedSize} onChange={event => onChange({ ...value, confirmedSize: event.target.checked })} />MG potwierdza: cel ma rozmiar Large lub mniejszy.</label>
    </>}
  </fieldset>;
}

export function GrazeForm({ controller }: { controller: ReturnType<typeof useBattle> }) {
  const [knockOut, setKnockOut] = useState(false);
  const battle = controller.response!.battle!, offer = battle.grazeOffer;
  if (!offer || !controller.response!.controlledIds.includes(offer.actorId)) return null;
  const target = battle.fighters.find(f => f.id === offer.targetId);
  return <form className="card stack-form" aria-label="Graze" onSubmit={event => { event.preventDefault(); void controller.mutate('act', { kind: 'graze', ...(offer.melee && { knockOut }) }); }}>
    <h2>Graze</h2>
    <p>Atak chybił, ale możesz zadać celowi {target?.name} obrażenia równe modyfikatorowi cechy: {offer.amount}. Następne działanie zamyka ten wybór.</p>
    {offer.melee && <KnockOutChoice value={knockOut} onChange={setKnockOut} />}
    <button className="primary-button" disabled={controller.pending}>Zadaj obrażenia Graze</button>
  </form>;
}

export function MasteryStatus({ fighter, fighters }: { fighter: Combatant; fighters: Combatant[] }) {
  const effects = fighter.masteryEffects ?? [fighter.masterySap?.length ? 'Sap' : '', fighter.masterySlow?.length ? 'Slow' : ''];
  const vexed = fighters.filter(target => (fighter.vexTargets?.[target.id] ?? 0) > (fighter.completedTurns ?? 0));
  return <>
    {effects.includes('Sap') && <p>Sap: utrudnienie następnego ataku.</p>}
    {effects.includes('Slow') && <p>Slow: szybkość mniejsza o 10 stóp.</p>}
    {vexed.length > 0 && <p>Vex: ułatwienie następnego ataku na {vexed.map(target => target.name).join(', ')}.</p>}
  </>;
}
