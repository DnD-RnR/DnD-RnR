import { check, RuleError } from '../shared/errors.mjs';
import { resourceState, saveResources } from './spell-resources.mjs';
import { isIncapacitated } from '../shared/conditions.mjs';

export const isBard = character => character?.class === 'Bard';

export function bardResources(character, charismaModifier, state) {
  if (!isBard(character)) return null;
  const level = character.level;
  const max = Math.max(1, charismaModifier ?? 0);
  return {
    max, remaining: Math.max(0, max - (state.bardicSpent ?? 0)),
    die: level >= 15 ? 12 : level >= 10 ? 10 : level >= 5 ? 8 : 6,
    font: level >= 5, countercharm: level >= 7,
    cuttingWords: character.subclass === 'College of Lore' && level >= 3,
    ...(character.subclass === 'College of Valor' && level >= 3 && { combat: true }),
    mantle: character.subclass === 'College of Glamour' && level >= 3,
    peerlessSkill: character.subclass === 'College of Lore' && level >= 14,
  };
}

export function activeInspiration(state, now = Date.now()) {
  return state.bardicInspiration?.expiresAt > now ? state.bardicInspiration : null;
}

export function restoreInitiativeInspiration(fighter, state) {
  if (fighter.level < 18 || !fighter.bard || fighter.bard.remaining >= 2) return;
  state.bardicSpent = Math.max(0, fighter.bard.max - 2);
}

export function recoverInspiration(caster, level) {
  const bard = bardResources(caster.character, caster.ability, caster.state);
  check(bard?.font && bard.remaining < bard.max && caster.slots.some(s => s.source === 'slot' && s.level === level && s.remaining > 0),
    'Font of Inspiration wymaga wydanego użycia Inspiracji i dostępnej komórki czaru.');
  caster.state.spent[level - 1] = (caster.state.spent[level - 1] ?? 0) + 1;
  caster.state.bardicSpent = bard.max - bard.remaining - 1;
}

export function handleBard({ db, b, body, canControl, activeMember, casterData, log }) {
  const { kind } = body;
  if (typeof kind !== 'string' || !kind.startsWith('bard-')) return false;
  const actor = b.fighters.find(f => f.id === (body.actorId ?? b.fighters[b.turn].id));
  check(actor && canControl(actor) && activeMember(db, b.sessionId, actor), 'Nie kontrolujesz tej postaci.');
  const state = actor.characterId ? resourceState(db, actor.characterId) : null;
  const bard = state && actor.bard;
  const remaining = bard ? Math.max(0, bard.max - (state.bardicSpent ?? 0)) : 0;
  const spend = () => {
    check(remaining > 0, 'Brak użyć Bardic Inspiration.');
    state.bardicSpent = (state.bardicSpent ?? 0) + 1;
    saveResources(db, actor.characterId, state);
  };
  if (kind === 'bard-font') {
    check(bard?.font, 'Font of Inspiration jest niedostępna.');
    const caster = casterData(db, actor.characterId);
    recoverInspiration(caster, body.level);
    saveResources(db, actor.characterId, caster.state);
    log(b, `${actor.name}: Font of Inspiration.`);
  } else if (kind === 'bard-inspire') {
    const target = b.fighters.find(f => f.id === body.targetId);
    check(bard && !isIncapacitated(actor) && actor.id === b.fighters[b.turn].id && !b.pending && !actor.bonus &&
      target && target.id !== actor.id && activeMember(db, b.sessionId, target) && target.deathFailures < 3 &&
      body.confirmed === true, 'Wybierz inną postać, która słyszy Barda w 60 stopach i potwierdź warunki z MG.');
    const recipient = target.characterId ? resourceState(db, target.characterId) : target;
    check(!activeInspiration(recipient), 'Cel ma już kość Bardic Inspiration.');
    spend();
    recipient.bardicInspiration = { die: bard.die, expiresAt: Date.now() + 3600000, ...(bard.combat && { combat: true }) };
    if (target.characterId) saveResources(db, target.characterId, recipient);
    actor.bonus = 'Bardic Inspiration';
    log(b, `${actor.name} → ${target.name}: Bardic Inspiration k${bard.die}.`);
  } else throw new RuleError('Nieznana zdolność Barda.');
  return true;
}
