import assert from 'node:assert/strict';
import { openDatabase } from '../db.mjs';
import { emptyStatistics } from '../statistics.mjs';
import { handleBattles } from '../battles.mjs';

// One player character, an ogre and a second player in a running session. Reactions
// are on, as in the application; pass { reactionsEnabled: false } to switch them off.
export function battleFixture(options = { reactionsEnabled: true }) {
  const db = openDatabase(':memory:');
  db.exec(`INSERT INTO users (id, username, name, password, role) VALUES (1,'gm','GM','unused','gm'), (2,'hero','Hero','unused','player'), (3,'other','Other','unused','player'), (4,'gm2','GM2','unused','gm');
    INSERT INTO games (id,gm_id,name) VALUES (1,1,'Game'), (2,4,'Other game');
    INSERT INTO game_sessions (id,game_id,started_at) VALUES (1,1,1);
    INSERT INTO characters (id,user_id,name,class,level) VALUES (1,2,'Hero','Fighter',5),(2,3,'Other','Bard',1);
    INSERT INTO game_members (id,game_id,character_id,status) VALUES (1,1,1,'accepted'), (2,1,2,'accepted');
    INSERT INTO session_participants VALUES (1,1,1),(1,2,1);
    INSERT INTO game_monster_entries VALUES (1,'ogre','Ogre',80,12,30,'', '{"str":2,"dex":0,"con":0,"int":0,"wis":0,"cha":0}');
    INSERT INTO character_items (id,character_id,name,quantity,slot,equipped,weapon_id) VALUES (1,1,'Sword',1,'main-hand',1,'longsword');`);
  const stats = emptyStatistics();
  db.prepare('UPDATE characters SET class = ? WHERE id = 1').run('Wojownik (Fighter)');
  Object.assign(stats.values, { str: 16, dex: 12, con: 14, int: 10, wis: 10, cha: 10, hp: 30, maxHp: 30, tempHp: 3, ac: 15, speed: 30 });
  for (const id of [1, 2]) db.prepare('INSERT INTO character_statistics VALUES (?, ?)').run(id, JSON.stringify(stats));
  const gm = { id: 1, role: 'gm' }, player = { id: 2, role: 'player' }, other = { id: 3, role: 'player' };
  let version = 0;
  const call = (action = '', body = {}, user = gm, connection = db) => {
    let result;
    assert.equal(handleBattles(connection, user, `/api/games/1/battle${action ? '/' + action : ''}`, action ? 'POST' : 'GET', { sessionId: 1, version, ...body }, (status, data) => { result = { status, ...data }; }, options), true);
    if (result.battle) version = result.battle.version;
    return result;
  };
  const start = () => call('start', { fighters: [{ memberId: 1, initiative: 20 }, { enemyId: 'ogre', initiative: 10 }, { memberId: 2, initiative: 5 }] });
  return { db, call, start, gm, player, other };
}
