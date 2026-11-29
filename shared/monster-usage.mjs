export const draconicOriginDamageTypes = ['kwas', 'zimno', 'ogień', 'błyskawice', 'trucizna'];
export const hasDraconicOrigin = block => Boolean(block?.damageResistances?.includes('Damage type chosen for the Draconic Origin trait below'));

export function monsterFeatures(block) {
  const groups = [
    ['action', block.actions], ['bonus', block.bonusActions], ['reaction', block.reactions],
    ['legendary', block.legendaryActions?.actions], ['trait', block.traits?.filter(feature => feature.uses_per_day || feature.recharge)],
  ];
  return groups.flatMap(([slot, features]) => (features ?? []).map((feature, index) => ({ ...feature, slot, id: `${slot}:${index}` })));
}

export function legendaryMaximum(block, inLair) {
  const description = block.legendaryActions?.description ?? '';
  const uses = description.match(/Legendary Action Uses:\s*(\d+)(?:\s*\((\d+) in Lair\))?/i);
  return Number((inLair && uses?.[2]) || uses?.[1] || 0);
}

export function monsterFeatureRemaining(feature, actor, block) {
  const used = actor.monsterFeatureUses?.[feature.id] ?? 0;
  const pool = feature.uses_per_day;
  const remaining = pool ? Math.max(0, (actor.monsterInLair && pool.uses_lair ? pool.uses_lair : pool.uses) - used) : null;
  const legendary = feature.slot === 'legendary' ? Math.max(0, legendaryMaximum(block, actor.monsterInLair) - (actor.monsterLegendarySpent ?? 0)) : null;
  return { remaining, legendary, needsRecharge: Boolean(feature.recharge && used) };
}
