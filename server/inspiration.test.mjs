import { test } from 'node:test';
import assert from 'node:assert/strict';
import { battleFixture } from './test-fixtures/battle.mjs';
import { completeRest } from './test-fixtures/rest.mjs';
import { saveGameSettings } from './game-settings.mjs';
import { handleGames } from './games.mjs';
import { handleGmVitals } from './gm-vitals.mjs';
import { handleSpellResources, resourceState, saveResources } from './spell-resources.mjs';

// Hero (1), of player 2, and Other (2), Bard (3) and Cid (4), of player 3, in one
// session. Hero is a level 1 Human with both origin feats that touch inspiration.
const human = 'Człowiek (Human)', feats = { hero: 'Arcane Undertaker', bard: 'Arcane Artist' };
function using(check, { heroFeat = feats.hero } = {}) {
  const f = battleFixture({});
  saveGameSettings(f.db, 1, { rationsRequired: false });
  const sheet = (id, traits) => f.db.prepare("UPDATE character_statistics SET data = json_set(data, '$.traits', json(?), '$.values.cha', 16) WHERE character_id = ?").run(JSON.stringify(traits), id);
  for (const [id, name] of [[3, 'Bard'], [4, 'Cid']]) {
    f.db.prepare("INSERT INTO characters (id, user_id, name, class, level) VALUES (?, 3, ?, 'Bard', 1)").run(id, name);
    f.db.prepare('INSERT INTO character_statistics SELECT ?, data FROM character_statistics WHERE character_id = 2').run(id);
    f.db.prepare("INSERT INTO game_members (id, game_id, character_id, status) VALUES (?, 1, ?, 'accepted')").run(id, id);
    f.db.prepare('INSERT INTO session_participants VALUES (1, ?, 1)').run(id);
  }
  f.db.prepare('UPDATE characters SET species = ? WHERE id IN (1, 3)').run(human);
  f.db.prepare("UPDATE characters SET background = 'Artysta (Entertainer)' WHERE id IN (3)").run();
  f.db.exec("INSERT INTO character_items (character_id, name, quantity, slot, source_id) VALUES (3, 'Lutnia', 1, 'backpack', 'lute')");
  sheet(1, { humanFeat: [heroFeat] });
  sheet(3, { humanFeat: [feats.bard], [`origin:${feats.bard}:ability`]: ['cha'], musician: ['Lute', 'Lyre', 'Drum'] });
  const users = { 1: f.player, 2: f.other, 3: f.other, 4: f.other };
  const call = (handler, path, body, user) => { let result; handler(f.db, user, path, body ? 'POST' : 'GET', body, (status, data) => { result = { status, ...data }; }); return result; };
  const state = id => resourceState(f.db, id);
  const give = (id, available) => saveResources(f.db, id, { ...state(id), heroicInspirationAvailable: available });
  for (const id of [1, 2, 3, 4]) give(id, false);
  const own = (id, body, user = users[id]) => call(handleSpellResources, `/api/characters/${id}/spell-resources`, body && { version: state(id).version, ...body }, user);
  const vitals = (id, body, user = f.gm) => call(handleGmVitals, '/api/games/1/vitals', { characterId: id, version: state(id).version, ...body }, user);
  const game = () => call(handleGames, '/api/games/1', undefined, f.gm);
  const rest = (kind = 'long') => { const done = call(completeRest, '/api/games/1/spell-rest', { rest: kind, intervalConfirmed: true, version: game().longRest.version }, f.gm); assert.equal(done.status, 200, done.error); };
  const spare = id => own(id).spellcasting.spareInspiration;
  const pass = (id, targetId, extra, user) => own(id, { kind: 'pass-inspiration', targetId, ...extra }, user);
  const who = () => [1, 2, 3, 4].filter(id => state(id).heroicInspirationAvailable);
  const illusion = () => own(3, { kind: 'cast-outside-combat', spellId: 'minor-illusion', level: 0, source: 'cantrip', confirmed: true });
  const hp = (id, value) => f.db.prepare("UPDATE character_statistics SET data = json_set(data, '$.values.hp', ?) WHERE character_id = ?").run(value, id);
  try { check({ ...f, battleCall: f.call, call, own, vitals, game, rest, spare, pass, who, give, state, illusion, hp }); } finally { f.db.close(); }
}
const ok = result => { assert.equal(result.status, 200, result.error); return result; };
const fight = f => {
  const { battle } = ok(f.battleCall('start', { fighters: [{ memberId: 1, initiative: 20 }, { memberId: 3, initiative: 15 }, { memberId: 2, initiative: 10 }, { enemyId: 'ogre', initiative: 5 }] }));
  const id = characterId => battle.fighters.find(fighter => fighter.characterId === characterId).id;
  const act = (body, user) => f.battleCall('act', body, user);
  return { id, act, hero: response => response.battle.fighters.find(fighter => fighter.characterId === 1) };
};

// Each source gives inspiration to Hero, who may already have it.
const outside = {
  gm: f => f.vitals(1, { inspiration: true }),
  musician: f => { f.give(3, true); f.rest('short'); return f.own(3, { kind: 'encouraging-song', instrument: 'lute', targetIds: [1] }); },
  'long-rest': f => { f.give(3, true); f.rest(); return f.own(1); },
  'inspiring-magic': f => { ok(f.illusion()); return f.own(3, { kind: 'inspiring-magic', targetId: 1, confirmed: true }); },
  'understanding-of-death': f => f.own(1, { kind: 'species-outside', ability: 'understanding-of-death', confirmed: true }),
};
for (const [source, gain] of Object.entries(outside)) test(`${source}: gives one inspiration, and a second one only as an offer passed on once`, () => {
  using(f => {
    ok(gain(f));
    assert.equal(f.state(1).heroicInspirationAvailable, true);
    assert.equal(f.spare(1), null);
    assert.equal(f.pass(1, 2).status, 409);
  });
  using(f => {
    f.give(1, true); f.give(4, true);
    ok(gain(f));
    const { allies, source: from } = f.spare(1), ids = allies.map(ally => ally.id);
    assert.equal(from, source);
    assert.ok(ids.includes(2) && !ids.includes(1) && !ids.includes(4), String(ids));
    assert.equal(f.game().members.find(member => member.characterId === 1).spareInspiration.source, source);
    for (const target of [1, 4, 99, '2', undefined, [2]]) assert.equal(f.pass(1, target).status, 409, String(target));
    for (const user of [f.other, f.gm]) assert.equal(f.pass(1, 2, {}, user).status, 404);
    const { version } = f.state(1);
    assert.match(ok(f.pass(1, 2)).message, /Dostaje ją Other/);
    assert.equal(f.pass(1, 3, { version }).status, 409);
    assert.match(f.pass(1, 3).error, /nie ma inspiracji do oddania/);
    assert.equal(f.state(1).heroicInspirationAvailable, true);
    assert.equal(f.state(2).heroicInspirationAvailable, true);
    assert.equal(f.spare(2), null);
  });
});

test('with nobody left to take it, the surplus is lost and nothing is kept', () => {
  for (const [source, gain] of Object.entries(outside)) using(f => {
    for (const id of [1, 2, 3, 4]) f.give(id, true);
    const result = gain(f);
    if (source === 'gm') assert.match(result.error, /nikt w sesji/); else ok(result);
    assert.equal(f.spare(1), null, source);
    assert.equal(f.state(1).spareInspiration, undefined, source);
    assert.deepEqual(f.who(), [1, 2, 3, 4]);
  });
});

test('an offer is no second inspiration kept for later', () => using(f => {
  const offer = () => { f.give(1, true); ok(f.vitals(1, { inspiration: true })); };
  f.give(4, true); offer();
  assert.match(f.vitals(1, { inspiration: true }).error, /do oddania/);
  // Cid had inspiration at that moment. Spending it later does not make him a receiver.
  f.give(4, false);
  assert.deepEqual(f.spare(1).allies.map(ally => ally.id), [3, 2]);
  assert.equal(f.pass(1, 4).status, 409);
  // Hero cannot keep it either, also after spending the first one.
  f.give(1, false);
  assert.equal(f.pass(1, 1).status, 409);
  assert.match(ok(f.pass(1, null)).message, /przepada/);
  assert.equal(f.spare(1), null);
  assert.deepEqual(f.who(), []);
  // When everyone who lacked it got it elsewhere, the offer is gone.
  offer();
  for (const id of [2, 3, 4]) f.give(id, true);
  assert.equal(f.spare(1), null);
  assert.equal(f.pass(1, 2).status, 409);
}));

test('an offer ends with time, a rest, a battle and the session, also one an earlier release did not close', () => {
  const ends = {
    time: f => ok(f.call(handleSpellResources, '/api/games/1/spell-rest', { rest: 'time', seconds: 60 }, f.gm)),
    rest: f => f.rest('short'),
    battle: f => fight(f),
    session: f => f.db.exec("UPDATE game_sessions SET started_at = started_at + 1"),
    'earlier rest': f => saveResources(f.db, 1, { ...f.state(1), lastRest: Date.now() + 5 }),
    'earlier battle': f => f.db.prepare('INSERT INTO session_battles (session_id, data) VALUES (1, ?)').run(JSON.stringify({ active: false, version: 9, startedAt: Date.now() + 1000, fighters: [] })),
    'left session': f => f.db.exec('DELETE FROM session_participants WHERE member_id = 1'),
  };
  for (const [name, end] of Object.entries(ends)) using(f => {
    f.give(1, true); ok(f.vitals(1, { inspiration: true }));
    assert.ok(f.spare(1), name);
    end(f);
    assert.equal(f.spare(1), null, name);
    if (name !== 'battle') assert.equal(f.pass(1, 2).status, 409, name);
  });
});

test('a rest settles all Humans together, so nobody is offered to who is about to gain their own', () => using(f => {
  f.give(1, true); f.give(2, true); f.give(4, true);
  f.rest();
  assert.equal(f.spare(1), null);
  assert.deepEqual(f.who(), [1, 2, 3, 4]);
}));

test('one song inspires several allies, and those who had inspiration pass the new one on', () => using(f => {
  f.db.exec('UPDATE characters SET level = 9 WHERE id = 3');
  f.give(1, true);
  f.rest('short');
  const { message } = ok(f.own(3, { kind: 'encouraging-song', instrument: 'lute', targetIds: [1, 2] }));
  assert.match(message, /Hero ma już inspirację i może oddać nową\. Other zyskuje/);
  // The musician lacks inspiration too, so may receive it.
  assert.deepEqual(f.spare(1).allies.map(ally => ally.id), [3, 4]);
  ok(f.pass(1, 3));
  assert.deepEqual(f.who(), [1, 2, 3]);
}));

test('the GM awards, takes back and decides for a player who is away; nobody else may', () => using(f => {
  for (const user of [f.player, f.other, { id: 4, role: 'gm' }]) assert.equal(f.vitals(1, { inspiration: true }, user).status, 404);
  for (const inspiration of [false, 'tak', 1, null]) assert.equal(f.vitals(1, { inspiration }).status, 409, String(inspiration));
  assert.equal(f.vitals(1, { inspiration: true, version: -1 }).status, 409);
  assert.deepEqual(f.who(), []);
  ok(f.vitals(1, { inspiration: true })); ok(f.vitals(1, { inspiration: true }));
  assert.equal(f.vitals(1, { passInspirationTo: 2 }, f.other).status, 404);
  assert.equal(f.vitals(1, { passInspirationTo: 1 }).status, 409);
  ok(f.vitals(1, { passInspirationTo: 2 }));
  assert.equal(f.vitals(1, { passInspirationTo: 3 }).status, 409);
  assert.deepEqual(f.who(), [1, 2]);
  ok(f.vitals(1, { inspiration: false }));
  assert.deepEqual(f.who(), [2]);
}));

test('Inspiring Magic follows an Illusion spell, once per Long Rest', () => using(f => {
  const inspire = (targetId, extra) => f.own(3, { kind: 'inspiring-magic', targetId, confirmed: true, ...extra });
  assert.match(inspire(1).error, /Iluzji/);
  f.hp(4, 0);
  saveResources(f.db, 2, { ...f.state(2), manualConditions: ['blinded'] });
  ok(f.illusion());
  assert.deepEqual(f.own(3).spellcasting.inspiringMagic.allies.map(({ id, reason }) => [id, reason]), [[4, 'nie widzi rzucającego'], [1, null], [2, 'nie widzi rzucającego']]);
  for (const target of [2, 3, 4, 99, null]) assert.equal(inspire(target).status, 409, String(target));
  assert.equal(inspire(1, { confirmed: false }).status, 409);
  assert.equal(f.own(3, { kind: 'inspiring-magic', targetId: 1, confirmed: true }, f.player).status, 404);
  ok(inspire(1));
  ok(f.illusion());
  assert.equal(f.own(3).spellcasting.inspiringMagic, null);
  assert.equal(inspire(1).status, 409);
  f.hp(4, 5); f.rest('short'); ok(f.illusion());
  assert.equal(inspire(1).status, 409);
  f.rest(); f.give(1, false); ok(f.illusion());
  ok(inspire(1));
}));

test('Understanding of Death works once per Long Rest and needs the feat', () => {
  const use = f => f.own(1, { kind: 'species-outside', ability: 'understanding-of-death', confirmed: true });
  using(f => {
    assert.equal(f.own(1, { kind: 'species-outside', ability: 'understanding-of-death' }).status, 409);
    ok(use(f)); f.give(1, false);
    assert.equal(use(f).status, 409);
    assert.deepEqual(f.who(), []);
    f.rest(); f.give(1, false);
    ok(use(f));
  });
  using(f => { assert.equal(use(f).status, 409); assert.equal(f.own(1).spellcasting.understandingOfDeath, false); }, { heroFeat: 'Alert' });
});

test('in a battle the surplus is settled before the next turn, by the player or the GM', () => using(f => {
  const { id, act } = fight(f), award = (targetId, user) => act({ kind: 'award-inspiration', targetId, available: true }, user);
  assert.equal(award(id(1), f.player).status, 409);
  ok(award(id(1)));
  assert.equal(f.spare(1), null);
  ok(award(id(1)));
  assert.match(f.battleCall('next', {}, f.player).error, /Hero ma nadmiarową heroiczną inspirację/);
  const pass = (targetId, user) => act({ kind: 'pass-inspiration', actorId: id(1), targetId }, user);
  assert.equal(pass(2, f.other).status, 409);
  assert.equal(f.pass(1, 2).status, 409);
  const given = ok(pass(2, f.player));
  assert.ok(given.battle.log.some(entry => /Dostaje ją Other/.test(typeof entry === 'string' ? entry : JSON.stringify(entry))));
  assert.equal(pass(3, f.player).status, 409);
  assert.deepEqual(f.who(), [1, 2]);
  ok(award(id(1)));
  ok(pass(null, f.gm));
  assert.deepEqual(f.who(), [1, 2]);
  ok(f.battleCall('next', {}, f.player));
  assert.equal(act({ kind: 'award-inspiration', targetId: id(1), available: 1 }).status, 409);
  ok(act({ kind: 'award-inspiration', targetId: id(1), available: false }));
  assert.deepEqual(f.who(), [2]);
}));

test('first aid stabilizes a dying character, and the action itself inspires an Arcane Undertaker', () => {
  for (const roll of [15, 2]) using(f => {
    f.hp(2, 0); f.give(1, true);
    const { id, act } = fight(f);
    const aid = targetId => act({ kind: 'first-aid', targetId, roll }, f.player);
    assert.equal(aid(id(3)).status, 409);
    const other = ok(aid(id(2))).battle.fighters.find(fighter => fighter.characterId === 2);
    assert.deepEqual([other.hp, other.deathSuccesses, other.deathFailures], [0, roll === 15 ? 3 : 0, 0]);
    assert.equal(JSON.parse(f.db.prepare('SELECT data FROM character_statistics WHERE character_id = 2').get().data).values.deathSuccesses ?? 0, roll === 15 ? 3 : 0);
    assert.equal(f.spare(1).source, 'understanding-of-death');
    ok(act({ kind: 'pass-inspiration', actorId: id(1), targetId: 3 }, f.player));
    assert.deepEqual(f.who(), [1, 3]);
    assert.equal(f.own(1).spellcasting.understandingOfDeath, false);
  });
});

test('Knowledge from the Dead adds 1d4 only to History and Medicine checks of an Arcane Undertaker', () => {
  using(f => {
    const { id, act } = fight(f), total = response => ok(response).battle.log.at(-1);
    const roll = (skill, extra, character = 1, user = f.player) => act({ kind: 'ability-check', actorId: id(character), skill, ability: 'str', roll: 10, ...extra }, user);
    assert.equal(f.own(1).spellcasting.knowledgeFromTheDead, true);
    assert.equal(f.own(2).spellcasting.knowledgeFromTheDead, false);
    for (const skill of ['medicine', 'history']) {
      const value = entry => Number(JSON.stringify(entry).match(/: (-?\d+)\./)[1]);
      assert.equal(value(total(roll(skill, { knowledgeRoll: 4 }))) - value(total(roll(skill))), 4);
    }
    for (const knowledgeRoll of [0, 5, 1.5, '2']) assert.equal(roll('medicine', { knowledgeRoll }).status, 409, String(knowledgeRoll));
    assert.equal(roll('arcana', { knowledgeRoll: 2 }).status, 409);
    assert.equal(roll('medicine', { knowledgeRoll: 2 }, 2, f.other).status, 409);
  });
  // The die can turn failed first aid into a success.
  for (const [knowledgeRoll, successes] of [[undefined, 0], [4, 3]]) using(f => {
    f.hp(2, 0);
    const { id, act } = fight(f);
    const aid = ok(act({ kind: 'first-aid', targetId: id(2), roll: 6, knowledgeRoll }, f.player));
    assert.equal(aid.battle.fighters.find(fighter => fighter.characterId === 2).deathSuccesses, successes);
  });
});

test('Inspiring Magic works right after casting in a battle', () => using(f => {
  const { id, act } = fight(f);
  ok(f.battleCall('next', {}, f.player));
  const cast = () => ok(act({ kind: 'cast', spellId: 'minor-illusion', level: 0, source: 'cantrip', slot: 'action', targetIds: [], confirmed: true }, f.other));
  assert.equal(act({ kind: 'inspiring-magic', actorId: id(3), targetId: 1, confirmed: true }, f.other).status, 409);
  assert.ok(cast().battle.fighters.find(fighter => fighter.id === id(3)).spellcasting.inspiringMagic);
  const inspire = targetId => act({ kind: 'inspiring-magic', actorId: id(3), targetId, confirmed: true }, f.other);
  assert.equal(act({ kind: 'inspiring-magic', actorId: id(3), targetId: 1, confirmed: true }, f.player).status, 409);
  ok(inspire(1));
  assert.deepEqual(f.who(), [1]);
}));

test('an unused Inspiring Magic closes with the turn', () => using(f => {
  const { act } = fight(f);
  ok(f.battleCall('next', {}, f.player));
  ok(act({ kind: 'cast', spellId: 'minor-illusion', level: 0, source: 'cantrip', slot: 'action', targetIds: [], confirmed: true }, f.other));
  assert.equal(f.state(3).inspiringMagicOpen, true);
  const pending = f.battleCall().battle.pending;
  if (pending) ok(act({ kind: 'resolve', note: 'Iluzja', effect: 'none' }));
  ok(f.battleCall('next', {}, f.other));
  assert.equal(f.state(3).inspiringMagicOpen, undefined);
}));
