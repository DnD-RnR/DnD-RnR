import { test } from 'node:test';
import assert from 'node:assert/strict';
import { battleFixture } from './test-fixtures/battle.mjs';

const hero = { memberId: 1 }, other = { memberId: 2 }, ogre = { enemyId: 'ogre' }, wolf = { enemyId: 'wolf' };
function fixture() {
  const f = battleFixture({});
  f.db.exec(`INSERT INTO game_monster_entries VALUES (1,'wolf','Wolf',11,13,40,'', '{"str":2,"dex":2,"con":1,"int":-4,"wis":1,"cha":-2}')`);
  const saved = () => JSON.parse(f.db.prepare('SELECT data FROM session_battles').get().data);
  const start = (...fighters) => { const r = f.call('start', { fighters: fighters.map(([entry, initiative]) => ({ ...entry, initiative })) }); assert.equal(r.status, 200, r.error); return r.battle; };
  const names = () => saved().fighters.map(x => x.name);
  const decide = (decision, order, user, initiative = 15) => f.call('act', { kind: 'initiative-order', initiative, decision, order }, user);
  const id = (name, nth = 0) => saved().fighters.filter(x => x.name === name)[nth].id;
  return { ...f, saved, start, names, decide, id };
}
const refused = (result, reason) => { assert.equal(result.status, 409); assert.match(result.error, reason); };

test('without a tie, and with a tie of identical monsters only, the first turn starts at once', () => {
  const f = fixture();
  try {
    assert.equal(f.start([hero, 20], [ogre, 10], [other, 5]).initiativeTies, undefined);
    f.call('end');
    assert.equal(f.start([hero, 20], [ogre, 10], [ogre, 10], [other, 5]).initiativeTies, undefined);
    assert.equal(f.call('next', {}, f.player).status, 200);
    assert.equal('initiativeTies' in f.saved(), false);
  } finally { f.db.close(); }
});

test('the players order tied characters and nobody acts before that', () => {
  const f = fixture();
  try {
    f.start([hero, 15], [other, 15], [ogre, 10]);
    for (const user of [f.gm, f.player, f.other]) refused(f.call('next', {}, user), /ustalcie kolejność/);
    refused(f.call('act', { kind: 'dodge' }, f.player), /ustalcie kolejność/);
    refused(f.call('act', { kind: 'resolve', targetId: f.id('Ogre'), amount: 5 }), /ustalcie kolejność/);
    const order = [f.id('Other'), f.id('Hero')];
    for (const bad of [undefined, 'x', [], [order[0]], [order[0], order[0]], [...order, f.id('Ogre')], [order[0], null]]) refused(f.decide('players', bad, f.player), /Ustaw kolejność wszystkich/);
    refused(f.decide('players', order, f.player, 10), /już ustalona/);
    refused(f.decide('gm', order), /już ustalona/);
    refused(f.decide('all', order), /czyją kolejność/);
    const { battle } = f.decide('players', order, f.player);
    assert.deepEqual(f.names(), ['Other', 'Hero', 'Ogre']);
    assert.equal(battle.initiativeTies, undefined);
    assert.ok(battle.log.includes('Gracze ustalają kolejność przy remisie inicjatywy: Other, Hero.'));
    refused(f.decide('players', order, f.player), /./);
    assert.equal(f.call('next', {}, f.player).status, 409);
    assert.equal(f.call('next', {}, f.other).status, 200);
    assert.equal(f.saved().fighters[f.saved().turn].name, 'Hero');
  } finally { f.db.close(); }
});

test('the GM orders different monsters; players learn nothing about their initiative', () => {
  const f = fixture();
  try {
    f.start([hero, 20], [ogre, 15], [wolf, 15], [other, 5]);
    const order = [f.id('Wolf'), f.id('Ogre')];
    const seen = f.call('', {}, f.player).battle;
    assert.deepEqual(seen.initiativeTies, []);
    assert.ok(seen.fighters.filter(x => x.hidden).every(x => !('initiative' in x)));
    assert.deepEqual(f.call().battle.initiativeTies, [{ initiative: 15, players: false, gm: true }]);
    refused(f.decide('gm', order, f.player), /ustala MG/);
    const { battle } = f.decide('gm', order);
    assert.deepEqual(f.names(), ['Hero', 'Wolf', 'Ogre', 'Other']);
    assert.ok(battle.log.every(entry => !entry.includes('15')));
  } finally { f.db.close(); }
});

test('in a mixed tie the GM places monsters and the players keep the order of characters, whoever decides first', () => {
  for (const gmFirst of [true, false]) {
    const f = fixture();
    try {
      f.start([hero, 15], [other, 15], [ogre, 15], [ogre, 15]);
      assert.deepEqual(f.call('', {}, f.other).battle.initiativeTies, [{ initiative: 15, players: true }]);
      const [h, o, first, second] = [f.id('Hero'), f.id('Other'), f.id('Ogre'), f.id('Ogre', 1)];
      refused(f.decide('gm', [first, o, h, second]), /postaci ustalają gracze/);
      const steps = [() => f.decide('gm', gmFirst ? [first, h, second, o] : [first, o, second, h]), () => f.decide('players', [o, h], f.other)];
      if (!gmFirst) steps.reverse();
      assert.equal(steps[0]().status, 200);
      refused(f.call('next'), /ustalcie kolejność/);
      assert.equal(steps[1]().status, 200);
      assert.deepEqual(f.saved().fighters.map(x => x.id), [first, o, second, h]);
      assert.equal(f.call('next').status, 200);
    } finally { f.db.close(); }
  }
});

test('separate ties are settled separately; an uninvolved player has no say and the GM can stand in', () => {
  const f = fixture();
  try {
    f.db.exec(`INSERT INTO users (id, username, name, password, role) VALUES (5,'third','Third','unused','player');
      INSERT INTO characters (id,user_id,name,class,level) VALUES (3,5,'Third','Łotrzyk (Rogue)',1);
      INSERT INTO game_members (id,game_id,character_id,status) VALUES (3,1,3,'accepted');
      INSERT INTO session_participants VALUES (1,3,1);
      INSERT INTO character_statistics SELECT 3, data FROM character_statistics WHERE character_id = 2;`);
    f.start([hero, 15], [other, 15], [{ memberId: 3 }, 8], [ogre, 8]);
    const order = [f.id('Other'), f.id('Hero')];
    refused(f.decide('players', order, { id: 5, role: 'player' }), /gracze, których postacie/);
    // The player has left the session, so the GM writes down what was agreed.
    f.db.exec('DELETE FROM session_participants WHERE member_id = 1');
    assert.equal(f.decide('players', order, f.player).status, 404);
    const { battle } = f.decide('players', order);
    assert.ok(battle.log.includes('MG zapisuje kolejność graczy przy remisie inicjatywy: Other, Hero.'));
    assert.deepEqual(battle.initiativeTies, [{ initiative: 8, players: false, gm: true }]);
    assert.equal(f.decide('gm', [f.id('Ogre'), f.id('Third')], f.gm, 8).battle.initiativeTies, undefined);
    assert.deepEqual(f.names(), ['Other', 'Hero', 'Ogre', 'Third']);
  } finally { f.db.close(); }
});

test('what happens at the start of a turn and times that are counted wait for the order', () => {
  const f = fixture();
  try {
    // A Champion of level 18 heals at the start of the turn.
    f.db.exec("UPDATE characters SET level = 18, subclass = 'Champion' WHERE id = 1");
    const stats = JSON.parse(f.db.prepare('SELECT data FROM character_statistics WHERE character_id = 1').get().data);
    stats.values.hp = 5;
    f.db.prepare('UPDATE character_statistics SET data = ? WHERE character_id = 1').run(JSON.stringify(stats));
    const hp = () => f.saved().fighters.find(x => x.name === 'Hero').hp;
    f.start([hero, 15], [other, 15], [ogre, 1]);
    assert.equal(hp(), 5);
    f.decide('players', [f.id('Other'), f.id('Hero')], f.player);
    assert.equal(hp(), 5);
    assert.equal(f.call('next', {}, f.other).status, 200);
    assert.equal(hp(), 12);
  } finally { f.db.close(); }
});

test('the GM can end a battle whose order was never settled, and start another', () => {
  const f = fixture();
  try {
    f.start([hero, 15], [other, 15], [ogre, 10]);
    refused(f.call('end', {}, f.player), /Tylko GM/);
    const { status, battle } = f.call('end');
    assert.equal(status, 200);
    assert.equal(battle.active, false);
    assert.equal(battle.initiativeTies, undefined);
    assert.equal(battle.summary.rounds, 1);
    f.start([hero, 20], [ogre, 10], [other, 5]);
    f.call('end', { discardUnresolved: true });
    f.start([hero, 15], [other, 15], [ogre, 10]);
    assert.equal(f.call('end', { discardUnresolved: true }).status, 200);
  } finally { f.db.close(); }
});
