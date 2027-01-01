import { ruleMessage } from '../shared/errors.mjs';
import { activeBattleForCharacter } from './active-battle.mjs';
import { readBattle } from './battle/load.mjs';
import { battleSteps } from './battle/steps.mjs';
import { publicCaster, resourceState } from './spell-resources.mjs';

// The forms of the character sheet while a scene outside a battle is open. They are
// sent as before, and the scene lets others react, see server/battle/sheet.mjs.
export function handleSceneSheet(db, user, path, method, body, send, { reactionsEnabled = true } = {}) {
  const id = Number(path.match(/^\/api\/characters\/([1-9]\d*)\/spell-resources$/)?.[1]);
  if (!id || method !== 'POST' || !db.prepare('SELECT 1 FROM characters WHERE id = ? AND user_id = ?').get(id, user.id)) return false;
  const open = activeBattleForCharacter(db, id);
  if (!open?.scene) return false;
  const reply = (status, data) => { send(status, data); return true; };
  if (body.version !== resourceState(db, id).version) return reply(409, { error: 'Zasoby zmieniły się. Odśwież kartę postaci.' });
  const game = db.prepare('SELECT g.* FROM games g JOIN game_sessions s ON s.game_id = g.id WHERE s.id = ?').get(open.sessionId);
  db.exec('SAVEPOINT scene_sheet');
  try {
    const before = readBattle(db, open.sessionId, reactionsEnabled), result = {};
    const battle = battleSteps({ db, game, sessionId: open.sessionId, reactionsEnabled })(before, { action: 'act', body: { kind: 'sheet', characterId: id, sheet: body }, user, gm: false, result });
    const spellcasting = publicCaster(db, id);
    db.exec('RELEASE scene_sheet');
    // Somebody is thinking about a reaction: nothing has happened yet.
    return reply(200, battle.flow ? { spellcasting, waiting: true } : { ...result.data, spellcasting });
  } catch (error) {
    db.exec('ROLLBACK TO scene_sheet; RELEASE scene_sheet');
    return reply(409, { error: ruleMessage(error) });
  }
}
