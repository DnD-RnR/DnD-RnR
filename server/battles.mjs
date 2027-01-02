import { check as requireValue, ruleMessage } from '../shared/errors.mjs';
import { applyEquipmentChange, planEquipmentChange } from './inventory-equipment.mjs';
import { controls, refreshCombatGear, takesPart } from './battle/fighters.mjs';
import { readBattle } from './battle/load.mjs';
import { battleView } from './battle/view.mjs';
import { battleSteps } from './battle/steps.mjs';

// The battle of a session: who may do what, one transaction, and the answer.
// The parts of the work are in server/battle, one file each.
export function handleBattles(db, user, path, method, body, send, { reactionsEnabled = true } = {}) {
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
  const owns = f => controls(battle, f, user, gm);
  const view = () => battleView({ db, user, gm, sessionId: session.id, battle, owns });
  if (!action) return reply(200, view());
  if (action === 'equipment-preview') {
    const actor = battle?.fighters[battle.turn];
    if (!battle?.active || !actor?.characterId || actor.wildShape || actor.form || !owns(actor) || !takesPart(db, session.id, actor)) return reply(404, { error: 'Zmiana ekwipunku jest dostępna w turze twojej postaci.' });
    db.exec('SAVEPOINT preview_equipment');
    try {
      const plan = planEquipmentChange(db, actor.characterId, body, { combat: true, weaponOnly: true });
      applyEquipmentChange(db, plan);
      return reply(200, { attacks: refreshCombatGear(db, actor).attacks });
    } catch (error) { return reply(409, { error: ruleMessage(error) }); }
    finally { db.exec('ROLLBACK TO preview_equipment; RELEASE preview_equipment'); }
  }
  // The GM can close a battle that something unresolved keeps open, so the refusal says so.
  let answer, unresolved = false;
  db.exec('SAVEPOINT battle_action');
  try {
    requireValue(body.sessionId === session.id, 'Sesja zmieniła się. Odśwież widok.');
    // People asked at the same time do not wait for each other: the number of the
    // question set tells whether an answer is still current.
    const answering = action === 'act' && body.kind === 'flow-answer' && battle?.flow && body.flowId === battle.flow.id;
    requireValue(answering || body.version === (battle?.version ?? 0), 'Walka została zaktualizowana. Odświeżono widok; powtórz wybór.');
    requireValue(action !== 'act' || typeof body.kind === 'string', 'Wybierz działanie.');
    requireValue([body.damageType, body.attack?.id].every(value => value == null || typeof value === 'string')
      && (body.excludedIds == null || Array.isArray(body.excludedIds)), 'Niepoprawne dane działania.');
    unresolved = action === 'end' && gm && Boolean(battle?.active) && body.discardUnresolved !== true;
    battle = battleSteps({ db, game, sessionId: session.id, reactionsEnabled })(battle, { action, body, user, gm });
    answer = view();
  } catch (error) {
    db.exec('ROLLBACK TO battle_action; RELEASE battle_action');
    return reply(409, { error: ruleMessage(error), ...(unresolved && { unresolved }) });
  }
  db.exec('RELEASE battle_action');
  return reply(200, answer);
}
