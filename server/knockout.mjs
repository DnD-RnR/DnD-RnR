import { check } from '../shared/errors.mjs';
import { knockedOut } from '../shared/knockout.mjs';
import { understandingOfDeath } from './inspiration.mjs';
import { resourceState, saveResources } from './spell-resources.mjs';
import { handleBarbarian } from './barbarian.mjs';

// SRD 5.2.1, Knocking Out a Creature. The creature starts a Short Rest.
const shortRestSeconds = 3600;
const firstAidDC = 10;

// SRD 5.2.1, Stabilizing a Character: three successes mark a Stable character.
const dying = f => Boolean(f.characterId) && f.hp === 0 && f.deathFailures < 3 && f.deathSuccesses < 3;

export function knockOut(f) {
  f.hp = 1;
  f.knockedOut = { remainingSeconds: shortRestSeconds };
  f.dodge = false;
}

export const storedKnockout = (state, hp) => knockedOut({ hp, knockedOut: state?.knockedOut }) ? state.knockedOut : null;

// Keeps the battle and the character's own record in step after every action.
export function syncKnockouts(db, b, log, persistVitals) {
  // Tactical Mind or Bardic Inspiration may still turn a failed check into a success.
  for (const f of b.fighters) {
    const test = f.lastAbilityCheck;
    const target = test?.firstAidTargetId && test.total >= test.dc && b.fighters.find(t => t.id === test.firstAidTargetId);
    if (target && knockedOut(target)) target.knockedOut = null;
    else if (target && dying(target)) {
      Object.assign(target, { deathSuccesses: 3, deathFailures: 0 });
      persistVitals(db, target);
      log(b, `${target.name}: stan stabilny.`);
    }
  }
  for (const f of b.fighters) {
    if (f.knockedOut && !knockedOut(f)) {
      if (f.hp > 0) log(b, `${f.name} odzyskuje przytomność.`);
      f.knockedOut = null;
    }
    if (!f.characterId) continue;
    const state = resourceState(db, f.characterId);
    if (Boolean(state.knockedOut) === Boolean(f.knockedOut)) continue;
    if (f.knockedOut) state.knockedOut = f.knockedOut; else delete state.knockedOut;
    saveResources(db, f.characterId, state);
  }
}

// Outside combat: an hour of rest ends the state.
export function advanceKnockout(state, seconds) {
  if (!state.knockedOut) return false;
  state.knockedOut = { remainingSeconds: state.knockedOut.remainingSeconds - seconds };
  if (state.knockedOut.remainingSeconds <= 0) delete state.knockedOut;
  return true;
}

// Hit Points typed into the sheet replace the ones left by the knockout.
export function forgetEditedKnockout(db, characterId, before, after) {
  if (before?.hp === after.hp) return;
  const state = resourceState(db, characterId, { persistDefault: false });
  if (!state.knockedOut) return;
  delete state.knockedOut;
  saveResources(db, characterId, state);
}

export function firstAidOutsideCombat(db, characterId, total) {
  check(Number.isInteger(total) && total >= -10 && total <= 50, 'Podaj wynik testu Mądrości (Medycyna) z premią.');
  const row = db.prepare('SELECT data FROM character_statistics WHERE character_id = ?').get(characterId);
  const state = resourceState(db, characterId);
  check(row && storedKnockout(state, JSON.parse(row.data).values.hp), 'Ta postać nie jest ogłuszona.');
  if (total < firstAidDC) return false;
  delete state.knockedOut;
  saveResources(db, characterId, state);
  return true;
}

export function handleFirstAid(context) {
  const { db, b, body, gm, canControl, activeMember, log } = context;
  if (body.kind !== 'first-aid') return false;
  const actor = b.fighters[b.turn], target = b.fighters.find(f => f.id === body.targetId);
  check(!b.pending && activeMember(db, b.sessionId, actor) && canControl(actor) && actor.hp > 0 && !actor.action, 'Pierwsza pomoc wymaga własnej tury i wolnej akcji.');
  check(target && target.id !== actor.id && (knockedOut(target) || dying(target)), 'Wybierz inną istotę, która została ogłuszona albo umiera.');
  const stabilizing = dying(target);
  let total;
  if (actor.characterId) {
    handleBarbarian({ ...context, openDc: true, body: { ...body, kind: 'ability-check', actorId: actor.id, skill: 'medicine', primal: false, dc: firstAidDC } });
    check(actor.lastAbilityCheck, 'Nie udało się wykonać testu Medycyny.');
    actor.lastAbilityCheck.firstAidTargetId = target.id;
    total = actor.lastAbilityCheck.total;
  } else {
    check(gm && Number.isInteger(body.total) && body.total >= -10 && body.total <= 50, 'Podaj wynik testu Mądrości (Medycyna) potwora.');
    total = body.total;
    if (total >= firstAidDC && stabilizing) { Object.assign(target, { deathSuccesses: 3, deathFailures: 0 }); context.persistVitals(db, target); }
    else if (total >= firstAidDC) target.knockedOut = null;
  }
  actor.action = 'Pierwsza pomoc';
  log(b, `${actor.name}: pierwsza pomoc dla ${target.name} — ${total >= firstAidDC ? `sukces, cel jest ${stabilizing ? 'stabilny' : 'przytomny'}` : 'porażka'}.`);
  // Arcane Undertaker: taking the action is enough, whatever the check gives.
  const inspired = stabilizing && actor.characterId && understandingOfDeath(db, actor.characterId);
  if (inspired) log(b, `Understanding of Death: ${inspired}`);
  return true;
}
