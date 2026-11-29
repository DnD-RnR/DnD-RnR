const limit = 2000;
const chunkSize = 100;

export function log(battle, message) {
  battle.log.push(message);
  if (battle.log.length > limit) {
    const removed = battle.log.length - limit;
    battle.log.splice(0, removed);
    battle.logOffset = (battle.logOffset ?? 0) + removed;
  }
}

export function readBattleLog(db, battle) {
  if (battle.log) return battle.log;
  return db.prepare('SELECT data FROM session_battle_logs WHERE session_id = ? ORDER BY chunk').all(battle.sessionId)
    .flatMap(({ data }) => JSON.parse(data));
}

export function saveBattleLog(db, battle) {
  const offset = battle.logOffset ?? 0;
  const start = Math.floor(offset / chunkSize);
  const end = offset + battle.log.length;
  const upsert = db.prepare(`INSERT INTO session_battle_logs (session_id, chunk, data) VALUES (?, ?, ?)
    ON CONFLICT(session_id, chunk) DO UPDATE SET data = excluded.data WHERE data <> excluded.data`);
  for (let position = offset; position < end;) {
    const chunk = Math.floor(position / chunkSize);
    const next = (chunk + 1) * chunkSize;
    upsert.run(battle.sessionId, chunk, JSON.stringify(battle.log.slice(position - offset, next - offset)));
    position = next;
  }
  db.prepare('DELETE FROM session_battle_logs WHERE session_id = ? AND (chunk < ? OR chunk > ?)')
    .run(battle.sessionId, start, Math.floor((end - 1) / chunkSize));
}

export function reconcileAttackMiss(battle) {
  const roll = battle.lastRoll;
  if (!roll?.missMessage) return;
  const offset = battle.logOffset ?? 0;
  const index = roll.missLogIndex - offset;
  if (roll.hit) {
    if (index >= 0 && battle.log[index] === roll.missMessage) battle.log.splice(index, 1);
    delete roll.missLogIndex;
  } else if (roll.missLogIndex == null) {
    log(battle, roll.missMessage);
    roll.missLogIndex = (battle.logOffset ?? 0) + battle.log.length - 1;
  }
}
