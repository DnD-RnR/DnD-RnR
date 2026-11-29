import { monsterFeatures, monsterFeatureRemaining } from '../../../shared/monster-usage.mjs';
import { Card } from '../../components/ui/Card';
import type { useBattle } from './LiveBattle';

const slotLabels = { action: 'Akcja', bonus: 'Akcja dodatkowa', reaction: 'Reakcja', legendary: 'Akcja legendarna', trait: 'Cecha' };

export function MonsterUsageControls({ controller }: { controller: ReturnType<typeof useBattle> }) {
  const { response, pending, mutate } = controller;
  const battle = response?.battle;
  if (!response?.gm || !battle || battle.pending) return null;

  const current = battle.fighters[battle.turn];
  const groups = battle.fighters.flatMap(actor => {
    const block = actor.monsterStatBlockId ? battle.monsterStatBlocks?.[actor.monsterStatBlockId] : undefined;
    if (!block || actor.hp <= 0) return [];
    const ownTurn = current.id === actor.id;
    const features = monsterFeatures(block).flatMap(feature => {
      const { slot } = feature;
      if (/^Multiattack\b/i.test(feature.name)) return [];
      if (slot === 'reaction' && !battle.reactionsEnabled) return [];
      const status = monsterFeatureRemaining(feature, actor, block);
      if (battle.legendaryWindow ? slot !== 'legendary' || ownTurn : slot === 'legendary' || !ownTurn && !['trait', 'reaction'].includes(slot)) return [];
      const recharge = !battle.legendaryWindow && status.needsRecharge && ownTurn && !actor.action && !actor.bonus && !actor.moved &&
        !actor.monsterRechargeChecked?.includes(feature.id);
      const blocked = status.remaining === 0 || status.needsRecharge || (slot !== 'trait' && (actor.incapacitated || actor.unconscious)) ||
        (slot === 'legendary' ? !status.legendary || battle.legendaryWindow!.usedIds.includes(actor.id) : slot !== 'trait' && Boolean(actor[slot]));
      return [{ feature, status, recharge, blocked }];
    });
    return features.length ? [{ actor, features, ownTurn }] : [];
  });
  if (!groups.length) return null;

  return <Card title={battle.legendaryWindow ? 'Akcje legendarne po turze' : 'Zdolności potworów'}>
    {groups.map(({ actor, features, ownTurn }) => <details key={actor.id} open={Boolean(battle.legendaryWindow) || ownTurn}>
      <summary>{actor.name}</summary>
      <ul className="monster-features">{features.map(({ feature, status, recharge, blocked }) => <li key={feature.id}>
        <strong>{feature.name}</strong> · {slotLabels[feature.slot]}
        {status.remaining !== null && ` · Pozostało ${status.remaining}`}
        {status.legendary !== null && ` · W puli ${status.legendary}`}
        {status.needsRecharge && ` · Odnowienie ${feature.recharge} na k6`}
        <p lang="en">{feature.description}</p>
        {recharge ? <form className="battle-toolbar" onSubmit={event => {
          event.preventDefault();
          const roll = Number(new FormData(event.currentTarget).get('roll'));
          void mutate('act', { kind: 'monster-recharge', actorId: actor.id, featureId: feature.id, roll });
        }}>
          <label>Wynik k6 <input name="roll" type="number" min={1} max={6} required /></label>
          <button type="submit" className="text-button" disabled={pending}>Sprawdź odnowienie</button>
        </form> : <button type="button" className="text-button" disabled={pending || blocked} onClick={() => {
          const confirmedTrigger = ['trait', 'reaction'].includes(feature.slot);
          if (!confirmedTrigger || window.confirm(`Czy warunki użycia ${feature.name} zostały spełnione?`))
            void mutate('act', { kind: 'monster-feature', actorId: actor.id, featureId: feature.id, confirmedTrigger });
        }}>Użyj {feature.name}</button>}
      </li>)}</ul>
    </details>)}
  </Card>;
}
