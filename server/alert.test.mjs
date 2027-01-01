import { test } from 'node:test';
import assert from 'node:assert/strict';
import { battleFixture } from './test-fixtures/battle.mjs';
import { resourceState, saveResources } from './spell-resources.mjs';

// Hero has the Alert feat; the ogre is always in the battle.
function fixture({ alert = [1] } = {}) {
  const f = battleFixture({});
  const { db, call } = f;
  const change = (id, work) => {
    const stats = JSON.parse(db.prepare('SELECT data FROM character_statistics WHERE character_id = ?').get(id).data);
    work(stats); db.prepare('UPDATE character_statistics SET data = ? WHERE character_id = ?').run(JSON.stringify(stats), id);
  };
  const learn = id => db.prepare('UPDATE characters SET level = 5 WHERE id = ?').run(id) && change(id, stats => { stats.levelFeats = [{ level: 4, name: 'Alert' }]; });
  alert.forEach(learn);
  const saved = () => JSON.parse(db.prepare('SELECT data FROM session_battles').get().data);
  const start = (hero, other, ogre = 10, more = []) => { const r = call('start', { fighters: [{ memberId: 1, initiative: hero }, { memberId: 2, initiative: other }, { enemyId: 'ogre', initiative: ogre }, ...more] }); assert.equal(r.status, 200, r.error); return r.battle; };
  const id = name => saved().fighters.find(x => x.name === name).id;
  const swap = (decision, user, actor = 'Hero', target) => call('act', { kind: 'initiative-swap', decision, actorId: id(actor), ...(target && { targetId: id(target) }) }, user);
  const order = () => saved().fighters.map(x => [x.name, x.initiative]);
  const third = () => {
    db.exec(`INSERT INTO users (id, username, name, password, role) VALUES (5,'third','Third','unused','player');
      INSERT INTO characters (id,user_id,name,class,level) VALUES (3,5,'Third','Łotrzyk (Rogue)',1);
      INSERT INTO game_members (id,game_id,character_id,status) VALUES (3,1,3,'accepted');
      INSERT INTO session_participants VALUES (1,3,1);
      INSERT INTO character_statistics SELECT 3, data FROM character_statistics WHERE character_id = 2;`);
    return { id: 5, role: 'player' };
  };
  return { ...f, change, learn, saved, start, id, swap, order, third };
}
const refused = (result, reason) => { assert.equal(result.status, 409); assert.match(result.error, reason); };
const ok = result => { assert.equal(result.status, 200, result.error); return result.battle; };

test('the swap needs the consent of the other player and comes before the first turn', () => {
  const f = fixture();
  try {
    assert.deepEqual(f.start(5, 20).initiativeSwaps, [{ actorId: f.id('Hero') }]);
    for (const user of [f.gm, f.player, f.other]) refused(f.call('next', {}, user), /zamianie inicjatywy/);
    refused(f.call('act', { kind: 'dodge' }, f.other), /zamianie inicjatywy/);
    refused(f.call('act', { kind: 'initiative-order', decision: 'gm', initiative: 10, order: [] }), /zamianie inicjatywy/);
    refused(f.swap('propose', f.other, 'Hero', 'Other'), /gracz postaci z atutem/);
    refused(f.swap('accept', f.other), /Nie ma propozycji/);
    refused(f.swap('nic', f.player), /Wybierz decyzję/);
    for (const target of ['Hero', 'Ogre', undefined]) refused(f.swap('propose', f.player, 'Hero', target), /inną postać gracza/);
    refused(f.swap('propose', f.player, 'Other', 'Hero'), /już zdecydowano/);
    ok(f.swap('propose', f.player, 'Hero', 'Other'));
    refused(f.swap('accept', f.player), /musi zgodzić się gracz postaci Other/);
    const battle = ok(f.swap('accept', f.other));
    assert.deepEqual(f.order(), [['Hero', 20], ['Ogre', 10], ['Other', 5]]);
    assert.deepEqual([battle.initiativeSwaps, battle.initiativeTies], [undefined, undefined]);
    assert.ok(battle.log.includes('Hero i Other zamieniają się inicjatywą (Alert).'));
    refused(f.swap('decline', f.player), /./);
    ok(f.call('next', {}, f.player));
    assert.equal(f.saved().fighters[f.saved().turn].name, 'Ogre');
  } finally { f.db.close(); }
});

test('the other player can refuse; the first one can then ask again or stay', () => {
  const f = fixture();
  try {
    f.start(5, 20);
    ok(f.swap('propose', f.player, 'Hero', 'Other'));
    ok(f.swap('refuse', f.other));
    assert.deepEqual(f.saved().initiativeSwaps, [{ actorId: f.id('Hero') }]);
    refused(f.swap('accept', f.other), /Nie ma propozycji/);
    ok(f.swap('propose', f.player, 'Hero', 'Other'));
    ok(f.swap('decline', f.player));
    assert.deepEqual(f.order(), [['Other', 20], ['Ogre', 10], ['Hero', 5]]);
    assert.equal('initiativeSwaps' in f.saved(), false);
  } finally { f.db.close(); }
});

test('nobody is asked without the feat, an ally who can swap or a difference', () => {
  const f = fixture({ alert: [] });
  try {
    assert.equal(f.start(5, 20).initiativeSwaps, undefined);
    f.call('end'); f.learn(1);
    assert.deepEqual(f.start(15, 15).initiativeSwaps, undefined);
    assert.equal(f.call().battle.initiativeTies.length, 1);
    f.call('end');
    const alone = f.call('start', { fighters: [{ memberId: 1, initiative: 5 }, { enemyId: 'ogre', initiative: 10 }] });
    assert.equal(ok(alone).initiativeSwaps, undefined);
  } finally { f.db.close(); }
});

test('an incapacitated, unconscious or dead character neither offers nor accepts a swap', () => {
  for (const id of [1, 2]) for (const spoil of [
    f => saveResources(f.db, id, { ...resourceState(f.db, id), manualConditions: ['incapacitated'] }),
    f => saveResources(f.db, id, { ...resourceState(f.db, id), manualConditions: ['stunned'] }),
    f => f.change(id, stats => { stats.values.hp = 0; }),
    f => f.change(id, stats => { stats.values.hp = 0; stats.values.deathFailures = 3; }),
  ]) {
    const f = fixture({ alert: [1] });
    try { spoil(f); assert.equal(f.start(5, 20).initiativeSwaps, undefined); } finally { f.db.close(); }
  }
  // With a third character the swap is possible, but not with the stunned one.
  const f = fixture();
  try {
    f.third();
    saveResources(f.db, 2, { ...resourceState(f.db, 2), manualConditions: ['stunned'] });
    f.start(5, 20, 10, [{ memberId: 3, initiative: 12 }]);
    refused(f.swap('propose', f.player, 'Hero', 'Other'), /nie jest obezwładniona/);
    ok(f.swap('propose', f.player, 'Hero', 'Third'));
  } finally { f.db.close(); }
});

test('ties are found only after the swaps, with the new values', () => {
  // The swap makes a tie with the ogre for Other and breaks the one of Hero.
  const f = fixture();
  try {
    f.start(10, 20, 10);
    assert.equal(f.saved().initiativeTies, undefined);
    ok(f.swap('propose', f.player, 'Hero', 'Other'));
    const battle = ok(f.swap('accept', f.other));
    assert.deepEqual(battle.initiativeTies, []);
    assert.deepEqual(f.call().battle.initiativeTies, [{ initiative: 10, players: false, gm: true }]);
    refused(f.call('next'), /remisie/);
    ok(f.call('act', { kind: 'initiative-order', decision: 'gm', initiative: 10, order: [f.id('Ogre'), f.id('Other')] }));
    assert.deepEqual(f.order(), [['Hero', 20], ['Ogre', 10], ['Other', 10]]);
    ok(f.call('next', {}, f.player));
  } finally { f.db.close(); }
});

test('two characters with the feat decide one after another and an accepted swap cancels older offers', () => {
  const f = fixture({ alert: [1, 2] });
  try {
    const third = f.third();
    f.start(5, 12, 10, [{ memberId: 3, initiative: 20 }]);
    const stale = f.saved().version;
    ok(f.swap('propose', f.player, 'Hero', 'Third'));
    ok(f.swap('propose', f.other, 'Other', 'Third'));
    // Two answers sent from the same view: only the first one counts.
    refused(f.call('act', { kind: 'initiative-swap', decision: 'decline', actorId: f.id('Other'), version: stale }, f.other), /zaktualizowana/);
    f.call();
    ok(f.swap('accept', third, 'Hero'));
    assert.deepEqual(f.saved().initiativeSwaps, [{ actorId: f.id('Other') }]);
    refused(f.swap('accept', third, 'Other'), /Nie ma propozycji/);
    ok(f.swap('propose', f.other, 'Other', 'Hero'));
    ok(f.swap('accept', f.player, 'Other'));
    assert.deepEqual(f.order(), [['Other', 20], ['Hero', 12], ['Ogre', 10], ['Third', 5]]);
  } finally { f.db.close(); }
});

test('the GM can stand in for absent players, step by step, and the log says so', () => {
  const f = fixture();
  try {
    f.start(5, 20);
    f.db.exec('DELETE FROM session_participants WHERE member_id = 2');
    ok(f.swap('propose', f.gm, 'Hero', 'Other'));
    assert.equal(f.saved().initiativeSwaps.length, 1);
    assert.equal(f.swap('accept', f.other).status, 404);
    const { log } = ok(f.swap('accept', f.gm));
    assert.ok(log.includes('Hero i Other zamieniają się inicjatywą (Alert). Zapisuje MG.'));
  } finally { f.db.close(); }
});

test('someone who plays both characters swaps at once', () => {
  const f = fixture();
  try {
    f.db.exec('UPDATE characters SET user_id = 2 WHERE id = 2');
    f.start(5, 20);
    ok(f.swap('propose', f.player, 'Hero', 'Other'));
    assert.deepEqual(f.order(), [['Hero', 20], ['Ogre', 10], ['Other', 5]]);
  } finally { f.db.close(); }
});

test('before the decision players do not learn where the monsters are in the order', () => {
  const f = fixture();
  try {
    f.start(5, 20, 10, [{ enemyId: 'ogre', initiative: 30 }]);
    const { battle } = f.call('', {}, f.player);
    assert.deepEqual(battle.fighters.map(x => x.name), ['Other', 'Hero', 'Ogre', 'Ogre']);
    assert.ok(battle.fighters.filter(x => x.hidden).every(x => !('initiative' in x)));
    assert.deepEqual([...battle.fighters.filter(x => x.hidden).map(x => x.id)].sort(), battle.fighters.filter(x => x.hidden).map(x => x.id));
  } finally { f.db.close(); }
});

test('the GM can end the battle during the swaps, and the next one starts afresh', () => {
  const f = fixture();
  try {
    f.start(5, 20);
    refused(f.call('end', {}, f.player), /Tylko GM/);
    assert.equal(ok(f.call('end')).active, false);
    assert.equal('initiativeSwaps' in f.saved(), false);
    assert.equal(f.start(5, 20).initiativeSwaps.length, 1);
  } finally { f.db.close(); }
});
