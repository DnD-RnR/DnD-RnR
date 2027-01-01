import { check } from '../shared/errors.mjs';
import { characterTraits } from '../shared/character-traits.mjs';
import { restoreReductions } from './gm-vitals.mjs';
import { timedHpBonus } from '../shared/timed-effects.mjs';

// SRD 5.2.1, Rules Glossary: Short Rest, Long Rest, Hit Point Dice, Temporary Hit Points.
// A sheet may lack Hit Points or Hit Dice. Such values stay empty: only the
// player knows them, and the rest reports what has to be filled in.
function vitalsProfile(character, stats, state) {
  const values = stats?.values ?? {}, traits = characterTraits(character, stats ?? {});
  const baseMaxHp = values.maxHp ?? traits.firstLevelMaxHp;
  return { values, die: traits.hitDie, total: traits.hitDiceTotal,
    maxHp: baseMaxHp == null ? null : baseMaxHp + timedHpBonus(state.activeEffects ?? []) };
}

export function missingVitals(character, stats, state = {}) {
  const { values, maxHp } = vitalsProfile(character, stats, state);
  return [values.hp == null && 'aktualne PW', maxHp == null && 'maksymalne PW', values.hitDice == null && 'pozostałe Kości Wytrzymałości'].filter(Boolean);
}

export function finishLongRest(character, stats, state) {
  restoreReductions(stats, state);
  const { values, maxHp, total } = vitalsProfile(character, stats, state);
  if (values.hp != null && maxHp != null) {
    values.hp = Math.max(values.hp, maxHp);
    if (values.deathSuccesses) values.deathSuccesses = 0;
    if (values.deathFailures) values.deathFailures = 0;
  }
  if (values.tempHp) values.tempHp = 0;
  delete stats.tempHpSource;
  if (values.hitDice != null) values.hitDice = Math.max(values.hitDice, total);
  if (values.exhaustion) values.exhaustion--;
}

export function hitDiceStatus(character, stats, state) {
  const { values, maxHp, die, total } = vitalsProfile(character, stats, state);
  return { open: state.hitDiceOpen === true, remaining: values.hitDice ?? null, total, die, hp: values.hp ?? null, maxHp,
    con: values.con == null ? null : Math.floor((values.con - 10) / 2),
    missing: [...missingVitals(character, stats, state), values.con == null && 'Kondycja'].filter(Boolean) };
}

// One die at a time: the player may decide after each roll whether to spend another.
export function spendHitDie(character, stats, state, roll) {
  const { open, remaining, die, maxHp, con, missing } = hitDiceStatus(character, stats, state);
  check(open, 'Kości Wytrzymałości wydasz po krótkim odpoczynku zatwierdzonym przez MG.');
  check(!missing.length, `Najpierw uzupełnij w Statystykach: ${missing.join(', ')}.`);
  check(remaining > 0, 'Nie masz już Kości Wytrzymałości. Odzyskasz je po długim odpoczynku.');
  check(stats.values.hp > 0, 'Krótki odpoczynek wymaga co najmniej 1 PW.');
  check(stats.values.hp < maxHp, 'Masz już pełne PW.');
  check(Number.isInteger(roll) && roll >= 1 && roll <= die, `Podaj wynik k${die} (1–${die}).`);
  const before = stats.values.hp;
  stats.values.hp = Math.min(maxHp, before + Math.max(1, roll + con));
  stats.values.hitDice--;
  return stats.values.hp - before;
}
