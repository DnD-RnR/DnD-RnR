// SRD 5.2.1, Knocking Out a Creature: the creature stays at exactly 1 Hit Point.
// Any other number means it regained Hit Points or was hit again.
export const knockedOut = fighter => Boolean(fighter?.knockedOut) && fighter.hp === 1;

// Automated spells whose text says "melee spell attack".
export const meleeAttackSpells = ['chill-touch', 'shocking-grasp', 'thorn-whip', 'spiritual-weapon'];

// A pending hit that may leave its target Unconscious instead of dead.
export const canKnockOut = pending => pending?.kind === 'damage' ? pending.hit?.melee === true
  : pending?.kind === 'spell' && pending.spec.mode === 'attack' && !pending.missed && !pending.delayedDamageId && meleeAttackSpells.includes(pending.spellId);
