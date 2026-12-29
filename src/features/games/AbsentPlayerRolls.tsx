import { DamageForm, type useBattle } from './LiveBattle';
import type { Combatant } from './battle-types';
import { strongestEffects } from '../../../shared/timed-effects.mjs';
import { ConcentrationForm, SpellConditionControls, SpellResolution } from './CombatSpellForms';
import { HeatMetalSaveForm } from './RepeatSpellControls';
import { RelentlessForm } from './BarbarianControls';
import { PendingBarbarianSave } from './BarbarianFeatures';
import { SanctuaryForm } from './SanctuaryForm';
import { DispelMagicForm } from './DispelMagicForm';
import { CastingControls } from './CastingControls';
import { BondSave } from './WarlockControls';

type Controller = ReturnType<typeof useBattle>;

// The player's own forms, sent by the GM. The server accepts only outstanding rolls.
function forPlayer(controller: Controller, id: string): Controller {
  return {
    ...controller,
    response: { ...controller.response!, controlledIds: [id] },
    mutate: (action, body = {}) => controller.mutate(action, { ...body, onBehalf: true }),
  };
}

function outstanding(controller: Controller, f: Combatant) {
  const b = controller.response!.battle!, p = b.pending, own = forPlayer(controller, f.id);
  if (f.relentlessRagePending) return <RelentlessForm f={f} controller={own} />;
  if (f.concentrationDC) return <>
    <ConcentrationForm key={f.concentrationChecks?.length} actor={f} controller={own} />
    <p>Możesz też rozstrzygnąć bez rzutu:</p>
    <div className="battle-toolbar">{([['keep', 'Utrzymana'], ['break', 'Przerwana']] as const).map(([decision, label]) =>
      <button type="button" key={decision} disabled={controller.pending} onClick={() => void own.mutate('act', { kind: 'concentration', actorId: f.id, decision })}>{label}</button>)}</div>
  </>;
  if (p?.kind === 'spell') {
    if (p.fanaticalTargetId) return p.fanaticalTargetId === f.id ? <PendingBarbarianSave actor={f} controller={own} /> : null;
    if (p.stage === 'heat-save') return p.heatSaves?.some(t => t.id === f.id && !t.resolved) ? <HeatMetalSaveForm controller={own} /> : null;
    if (p.stage === 'save') return p.targets.some(t => t.id === f.id && t.saved === undefined) ? <SpellResolution controller={own} /> : null;
    // The GM already sees the form for automatic damage.
    return p.actorId === f.id && !p.delayedDamageId && !p.zoneEvent && !p.reactive ? <SpellResolution key={p.stage} controller={own} /> : null;
  }
  if (p?.kind === 'damage') return p.actorId === f.id ? <DamageForm controller={own} /> : null;
  if (p?.kind === 'sanctuary') return p.actorId === f.id ? <SanctuaryForm key={p.stage} controller={own} /> : null;
  if (p?.kind === 'dispel') return p.actorId === f.id ? <DispelMagicForm key={p.effects[0]?.key} controller={own} /> : null;
  if (p?.kind === 'casting') return p.actorId === f.id && p.stage === 'save' ? <CastingControls controller={own} /> : null;
  if (p?.kind === 'request') return p.warlockBond && p.targetId === f.id ? <BondSave controller={own} /> : null;
  if (p || b.fighters[b.turn].id !== f.id) return null;
  if (f.barbarianFears?.some(e => e.lastSave !== `${b.round}:${b.turn}`)) return <PendingBarbarianSave actor={f} controller={own} />;
  const repeats = strongestEffects(f.timedEffects).some(e => e.modifiers.repeatSave && e.lastSaveRound !== b.round)
    || f.spellConditions?.some(e => e.concentrationKey && e.lastSaveRound !== b.round);
  return repeats ? <SpellConditionControls controller={own} actor={f} /> : null;
}

export function AbsentPlayerRolls({ controller }: { controller: Controller }) {
  const { gm, controlledIds, battle } = controller.response!;
  if (!gm || !battle) return null;
  return <>{battle.fighters.filter(f => f.characterId && !controlledIds.includes(f.id)).map(f => {
    const form = outstanding(controller, f);
    return form && <details key={f.id} className="card"><summary>Rozstrzygnij za gracza: {f.name}</summary>
      <p>Użyj, gdy gracz jest nieobecny. Dziennik walki pokaże, że zrobił to MG.</p>
      {form}
    </details>;
  })}</>;
}
