import { check as requireValue, ruleMessage } from '../shared/errors.mjs';
import { spareInspirationView } from './inspiration.mjs';
import { applyEquipmentChange, planEquipmentChange } from './inventory-equipment.mjs';
import { resourceState, saveResources } from './spell-resources.mjs';
import { log, saveBattleLog } from './battle-log.mjs';
import { refreshCombatGear, takesPart } from './battle/fighters.mjs';
import { readBattle } from './battle/load.mjs';
import { battleView } from './battle/view.mjs';
import { startBattle, openBattle, endBattle, nextTurn, discardUnresolved } from './battle/turns.mjs';
import { decideOrder } from './battle/initiative.mjs';
import { isWaiting, requireAllowed } from './battle/waiting.mjs';
import { synchronize, settle, beginAction } from './battle/settle.mjs';
import { performAction } from './battle/actions.mjs';

// The battle of a session: who may do what, one transaction, and the answer.
// The parts of the work are in server/battle, one file each.
export function handleBattles(db, user, path, method, body, send, { reactionsEnabled = false } = {}) {
  const route = path.match(/^\/api\/games\/([1-9]\d*)\/battle(?:\/(start|act|next|end|equipment-preview))?$/);
  if (!route) return false;
  const reply = (status, data) => { send(status, data); return true; };
  const gameId = Number(route[1]), action = route[2];
  const game = db.prepare('SELECT * FROM games WHERE id = ?').get(gameId);
  const gm = game && user.role === 'gm' && game.gm_id === user.id;
  const session = db.prepare('SELECT id FROM game_sessions WHERE game_id = ? AND ended_at IS NULL').get(gameId);
  if (!game || !session) return reply(404, { error: 'Ta sesja gry nie jest aktywna.' });
  const participating = db.prepare(`SELECT 1 FROM session_participants p JOIN game_members m ON m.id = p.member_id JOIN characters c ON c.id = m.character_id
    WHERE p.session_id = ? AND c.user_id = ? AND m.status = 'accepted'`).get(session.id, user.id);
  if (!gm && !participating) return reply(404, { error: 'Nie masz dostępu do tej walki.' });
  if ((!action && method !== 'GET') || (action && method !== 'POST')) return reply(405, { error: 'Niedozwolona metoda.' });
  let battle = readBattle(db, session.id, reactionsEnabled);
  const owns = f => f.characterId ? f.ownerId === user.id : gm;
  const view = () => battleView({ db, user, gm, sessionId: session.id, battle, owns });
  if (!action) return reply(200, view());
  if (action === 'equipment-preview') {
    const actor = battle?.fighters[battle.turn];
    if (!battle?.active || !actor?.characterId || actor.wildShape || !owns(actor) || !takesPart(db, session.id, actor)) return reply(404, { error: 'Zmiana ekwipunku jest dostępna w turze twojej postaci.' });
    db.exec('SAVEPOINT preview_equipment');
    try {
      const plan = planEquipmentChange(db, actor.characterId, body, { combat: true, weaponOnly: true });
      applyEquipmentChange(db, plan);
      return reply(200, { attacks: refreshCombatGear(db, actor).attacks });
    } catch (error) { return reply(409, { error: ruleMessage(error) }); }
    finally { db.exec('ROLLBACK TO preview_equipment; RELEASE preview_equipment'); }
  }
  // The GM can close a battle that something unresolved keeps open, so the refusal says so.
  let unresolved = false, answer;
  db.exec('SAVEPOINT battle_action');
  try {
    const before = beginAction(db, battle, action, body);
    requireValue(body.sessionId === session.id, 'Sesja zmieniła się. Odśwież widok.');
    requireValue(body.version === (battle?.version ?? 0), 'Walka została zaktualizowana. Odświeżono widok; powtórz wybór.');
    requireValue(action !== 'act' || typeof body.kind === 'string', 'Wybierz działanie.');
    requireValue([body.damageType, body.attack?.id].every(value => value == null || typeof value === 'string')
      && (body.excludedIds == null || Array.isArray(body.excludedIds)), 'Niepoprawne dane działania.');
    if (battle && ['next', 'end'].includes(action)) delete battle.weaponAfterAttack;
    if (battle?.active && action === 'next') {
      // A surplus is given at once. The GM can decide for a player who is away.
      const undecided = battle.fighters.find(f => f.characterId && spareInspirationView(db, f.characterId));
      requireValue(!undecided, `${undecided?.name} ma nadmiarową heroiczną inspirację. Najpierw trzeba ją oddać albo z niej zrezygnować.`);
      for (const f of battle.fighters.filter(f => f.characterId)) {
        const state = resourceState(db, f.characterId);
        if (state.inspiringMagicOpen) { delete state.inspiringMagicOpen; saveResources(db, f.characterId, state); }
      }
    }
    // Until the order is settled the battle has not begun: nothing runs out and
    // nobody acts. The GM can still close it.
    const ordering = battle?.active && isWaiting(battle, 'initiative');
    let step = action, done = { body, activeMember: takesPart, damageSourceId: before.damageSourceId };
    if (action === 'start') battle = startBattle({ db, user, gm, gameId, sessionId: session.id, body, previous: battle, reactionsEnabled });
    else if (ordering && action !== 'end') {
      requireAllowed(battle, ['initiative'], body);
      decideOrder({ b: battle, gm, body, controls: f => owns(f) && takesPart(db, session.id, f) });
      if (!isWaiting(battle, 'initiative')) openBattle(db, battle);
      step = 'start';
    } else {
      requireValue(battle?.active, 'Walka nie trwa.');
      if (ordering) openBattle(db, battle, { firstTurn: false });
      const discard = action === 'end' && gm && body.discardUnresolved === true;
      unresolved = action === 'end' && gm && !discard;
      if (discard) {
        discardUnresolved(battle);
        log(battle, 'MG kończy walkę mimo nierozliczonych działań. Pominięto oczekujące rzuty i obrażenia.');
      }
      synchronize({ db, b: battle, action, body });
      // The synchronisation may bring some of them back.
      if (discard) discardUnresolved(battle);
      if (action === 'end') endBattle(battle, gm);
      else if (action === 'next') nextTurn({ db, b: battle, gm, user, activeMember: takesPart });
      else done = performAction({ db, user, gm, b: battle, body, before, owns, reactionsEnabled });
    }
    if (!isWaiting(battle, 'initiative')) settle({ db, b: battle, action: step, before, ...done });
    battle.version++;
    const battleState = { ...battle, log: undefined, reactionsEnabled: undefined };
    db.prepare(`INSERT INTO session_battles (session_id, data) VALUES (?, ?) ON CONFLICT(session_id) DO UPDATE SET data = excluded.data`).run(session.id, JSON.stringify(battleState));
    saveBattleLog(db, battle);
    answer = view();
  } catch (error) {
    db.exec('ROLLBACK TO battle_action; RELEASE battle_action');
    return reply(409, { error: ruleMessage(error), ...(unresolved && { unresolved }) });
  }
  db.exec('RELEASE battle_action');
  return reply(200, answer);
}
