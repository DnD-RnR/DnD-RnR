import { useState } from 'react';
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
function forPlayer(controller: Controller, f: Combatant, confirmed: boolean, onDone: () => void): Controller {
  const response = controller.response!, battle = response.battle!;
  return {
    ...controller,
    response: { ...response, controlledIds: [f.id], battle: { ...battle, fighters: battle.fighters.map(t => t.id === f.id ? withoutChoices(t) : t) } },
    mutate: async (action, body = {}) => {
      const done = await controller.mutate(action, { ...body, onBehalf: true, ...(confirmed && { confirmedTakeover: true }) });
      if (done) onDone();
      return done;
    },
  };
}

// Hides optional abilities that only the player may decide to use.
function withoutChoices(f: Combatant): Combatant {
  const warlock = f.spellcasting?.warlock;
  return {
    ...f, psiUses: 0, giantAncestryUses: 0,
    ...(f.rage && { rage: { ...f.rage, fanaticalUsed: true } }),
    ...(f.rageProfile && { rageProfile: { ...f.rageProfile, recklessAttack: false } }),
    ...(warlock && { spellcasting: { ...f.spellcasting!, warlock: { ...warlock, luckRemaining: 0 } } }),
  };
}

function outstanding(own: Controller, id: string) {
  const b = own.response!.battle!, p = b.pending, f = b.fighters.find(t => t.id === id)!;
  if (f.relentlessRagePending) return <RelentlessForm f={f} controller={own} canDecline={false} />;
  if (f.concentrationDC) return <ConcentrationForm key={f.concentrationChecks?.length} actor={f} controller={own} />;
  if (p?.kind === 'spell') {
    if (p.fanaticalTargetId) return p.fanaticalTargetId === f.id
      ? <button type="button" disabled={own.pending} onClick={() => void own.mutate('act', { kind: 'barb-fanatical', actorId: f.id, decline: true })}>Przyjmij nieudany rzut bez przerzutu</button> : null;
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
  // Mounted only while a roll is waiting, so a confirmation never carries over to the next one.
  return <>{battle.fighters.filter(f => f.characterId && !controlledIds.includes(f.id) && outstanding(forPlayer(controller, f, false, () => {}), f.id))
    .map(f => <PlayerRoll key={`${f.id}-${f.concentrationChecks?.length ?? 0}`} f={f} controller={controller} />)}</>;
}

function PlayerRoll({ f, controller }: { f: Combatant; controller: Controller }) {
  const [confirmed, setConfirmed] = useState(false), [open, setOpen] = useState(false);
  const present = !controller.response!.absentIds?.includes(f.id);
  const form = outstanding(forPlayer(controller, f, present && confirmed, () => setConfirmed(false)), f.id);
  // Closing the section also withdraws the confirmation.
  return <details className="card" open={open} onToggle={e => { setOpen(e.currentTarget.open); if (!e.currentTarget.open) setConfirmed(false); }}><summary>Rozstrzygnij za gracza: {f.name}</summary>
    <p>{present ? 'Ten gracz jest w sesji i może rzucić sam.' : 'Tego gracza nie ma w sesji.'} Dziennik walki pokaże, że rzucił MG. O zdolnościach o ograniczonej liczbie użyć decyduje tylko gracz.</p>
    {present && <label className="battle-check"><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />Potwierdzam: gracz odszedł od gry albo prosi, żebym rzucił za niego.</label>}
    {(!present || confirmed) && form}
  </details>;
}
