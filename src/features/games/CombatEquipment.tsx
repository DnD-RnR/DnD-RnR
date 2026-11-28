import { useEffect, useState } from 'react';
import type { InventoryItem } from '../../api';
import { liveInventory } from '../../lib/inventory-live';
import { hasTimedModifier } from '../../../shared/timed-effects.mjs';
import type { Combatant } from './battle-types';
import type { useBattle } from './LiveBattle';

export type EquipmentChange = { itemId: number; change: 'equip' | 'unequip'; slot?: string; grip?: 'one' | 'two'; requiresAction?: boolean };

export function equipmentActions(actor: Combatant) {
  const slow = hasTimedModifier(actor, 'slow');
  const spent = (value: string) => Boolean(value && value !== 'Pominięto');
  return [
    ...(!actor.objectInteractionUsed ? [{ value: 'interact', label: 'Darmowa interakcja' }] : []),
    ...(!actor.action && !(slow && spent(actor.bonus)) ? [{ value: 'utilize', label: 'Użycie (akcja)' }] : []),
    ...(actor.fastHands && !actor.bonus && !(slow && spent(actor.action)) ? [{ value: 'fast-hands', label: 'Fast Hands (akcja dodatkowa)' }] : []),
    ...(!slow && !actor.hasteActionUsed && hasTimedModifier(actor, 'haste') ? [{ value: 'haste', label: 'Użycie (Haste)' }] : []),
    ...(!slow && actor.surgeAction === '' ? [{ value: 'surge', label: 'Użycie (Action Surge)' }] : []),
  ];
}

export function CombatEquipmentFields({ characterId, selected, onChange, weaponsOnly = false }: {
  characterId: number; selected: EquipmentChange | null; onChange: (change: EquipmentChange | null) => void; weaponsOnly?: boolean;
}) {
  const [items, setItems] = useState<InventoryItem[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => liveInventory.subscribe(characterId, (data, error) => {
    if (data) setItems(data.items);
    setError(error instanceof Error ? error.message : error ? 'Nie udało się wczytać ekwipunku.' : '');
  }), [characterId]);

  if (error) return <p role="alert" className="form-error">{error}</p>;
  if (!items) return <p role="status">Wczytywanie ekwipunku…</p>;
  const choices = items.filter(item => item.weapon || (!weaponsOnly && (item.armor ? item.armor.category === 'shield' : item.slot !== 'backpack')));
  const item = choices.find(item => item.id === selected?.itemId);
  const melee = item?.weapon?.type === 'wręczna';
  const twoHands = item?.weapon?.properties.some(property => property.startsWith('dwuręczna'));
  const versatile = item?.weapon?.properties.some(property => property.startsWith('wszechstronna'));
  return <>
    <label>Przedmiot<select value={item?.id ?? ''} onChange={e => {
      const item = choices.find(item => item.id === Number(e.target.value));
      onChange(item ? { itemId: item.id, change: item.equipped ? 'unequip' : 'equip', requiresAction: item.armor?.category === 'shield', slot: item.slot === 'off-hand' ? 'off-hand' : item.slot.startsWith('ring-') ? item.slot : 'main-hand', grip: item.weapon?.properties.some(property => property.startsWith('dwuręczna')) ? 'two' : 'one' } : null);
    }}><option value="">Wybierz przedmiot</option>{choices.map(item => <option key={item.id} value={item.id}>{item.name}{item.equipped ? ' · wyposażony' : ''}{item.armor ? ' · tarcza' : ''}</option>)}</select></label>
    {selected && item && <>
      {Boolean(item.equipped) && <label>Czynność<select value={selected.change} onChange={e => onChange({ ...selected, change: e.target.value === 'equip' ? 'equip' : 'unequip' })}>
        <option value="unequip">Schowaj lub zdejmij</option>
        {(melee || item.slot.startsWith('ring-')) && <option value="equip">Zmień rękę lub chwyt</option>}
      </select></label>}
      {selected.change === 'equip' && melee && !twoHands && <label>Ręka<select value={selected.slot} onChange={e => onChange({ ...selected, slot: e.target.value, grip: e.target.value === 'off-hand' ? 'one' : selected.grip })}><option value="main-hand">Główna</option><option value="off-hand">Druga</option></select></label>}
      {selected.change === 'equip' && versatile && selected.slot !== 'off-hand' && <label>Chwyt<select value={selected.grip} onChange={e => onChange({ ...selected, grip: e.target.value === 'two' ? 'two' : 'one' })}><option value="one">Jedna ręka</option><option value="two">Dwie ręce</option></select></label>}
      {selected.change === 'equip' && item.slot.startsWith('ring-') && <label>Miejsce na pierścień<select value={selected.slot} onChange={e => onChange({ ...selected, slot: e.target.value })}><option value="ring-left">Pierścień I</option><option value="ring-right">Pierścień II</option></select></label>}
    </>}
    {!choices.length && <p>Brak przedmiotów do zmiany w trakcie walki.</p>}
  </>;
}

export function CombatEquipmentForm({ actor, controller }: { actor: Combatant; controller: ReturnType<typeof useBattle> }) {
  const [selected, setSelected] = useState<EquipmentChange | null>(null);
  const actions = equipmentActions(actor);
  return <form className="stack-form" onSubmit={async e => {
    e.preventDefault();
    const button = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    if (!selected || !actions.some(action => action.value === button?.value)) return;
    const useHaste = button?.value === 'haste', useActionSurge = button?.value === 'surge';
    const mode = useHaste || useActionSurge ? 'utilize' : button?.value;
    if (await controller.mutate('act', { kind: 'equipment', mode, slot: undefined, ...selected, ...(useHaste || useActionSurge ? { equipmentSlot: selected.slot, slot: 'action', useHaste, useActionSurge } : {}) })) setSelected(null);
  }}>
    <p>Tarcza wymaga akcji Użycie. Przed dobyciem przedmiotu zwolnij zajęte miejsce. Zmianę pancerza rozlicz poza walką.</p>
    <CombatEquipmentFields characterId={actor.characterId!} selected={selected} onChange={setSelected} />
    <div className="battle-toolbar">
      {actions.map(action => <button key={action.value} className={action.value === 'interact' ? 'primary-button' : 'text-button'} value={action.value}
        disabled={!selected || controller.pending || action.value === 'interact' && selected.requiresAction}>{action.label}</button>)}
    </div>
  </form>;
}
