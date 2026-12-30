import { canSeeConditionTarget, isIncapacitated } from '../shared/conditions.mjs';
import { spellSpeed } from './spell-conditions.mjs';

// SRD 5.2.1, Rules Glossary: Dodge gives nothing while the creature is
// Incapacitated or its Speed is 0. The flag itself ends with the next own turn.
export const dodging = fighter => Boolean(fighter?.dodge) && fighter.hp !== 0 && !isIncapacitated(fighter) && spellSpeed(fighter) > 0;
export const dodgeSaveAdvantage = (fighter, ability) => ability === 'dex' && dodging(fighter);
export const dodgeAttackDisadvantage = (target, attacker) => dodging(target) && canSeeConditionTarget(target, attacker);
