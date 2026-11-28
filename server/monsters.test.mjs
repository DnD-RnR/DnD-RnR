import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from './db.mjs';
import { handleMonsters } from './monsters.mjs';
import { handleBattles } from './battles.mjs';
import { exportRows, hydrate, rowId } from './firestore.mjs';
import { convertMonsters } from '../scripts/build_full_srd_521.mjs';
import { monsterFeatures } from '../shared/monster-usage.mjs';
import samples from '../shared/sample-monsters.json' with { type: 'json' };

test('SRD monster actions spend per-instance uses, check recharge once and enforce legendary windows', () => {
  const db = openDatabase(':memory:');
  const gm = { id: 1, role: 'gm' };
  try {
    db.exec(`INSERT INTO users VALUES (1, 'gm', 'GM', 'unused', 'gm');
      INSERT INTO games (id, gm_id, name) VALUES (1, 1, 'Game');
      INSERT INTO game_sessions (id, game_id, started_at) VALUES (1, 1, 1);
      INSERT INTO game_monster_entries VALUES (1,'dummy','Dummy',50,10,30,'','{}');`);
    const id = 'srd521-adult-black-dragon';
    handleMonsters(db, gm, '/api/games/1/monsters/copy', 'POST', { id }, status => assert.equal(status, 200));
    let version = 0;
    const call = (action, body = {}) => {
      let result;
      handleBattles(db, gm, `/api/games/1/battle/${action}`, 'POST', { sessionId: 1, version, ...body }, (status, data) => { result = { status, ...data }; });
      if (result.battle) version = result.battle.version;
      return result;
    };
    const { battle } = call('start', { fighters: [{ enemyId: id, initiative: 20, inLair: true }, { enemyId: 'dummy', initiative: 15 }, { enemyId: 'dummy', initiative: 10 }] });
    const actorId = battle.fighters[0].id;
    const features = monsterFeatures(battle.monsterStatBlocks[id]);
    const breath = features.find(feature => feature.name === 'Acid Breath').id;
    const legendary = features.find(feature => feature.slot === 'legendary').id;
    const resistance = features.find(feature => feature.name === 'Legendary Resistance').id;
    const use = (featureId, confirmedTrigger = false) => call('act', { kind: 'monster-feature', featureId, actorId, confirmedTrigger });
    const resolve = () => assert.equal(call('act', { kind: 'resolve', note: 'Resolved' }).status, 200);
    const recharge = roll => call('act', { kind: 'monster-recharge', featureId: breath, actorId, roll });

    assert.equal(use(legendary).status, 409);
    assert.equal(use(resistance).status, 409);
    for (let i = 0; i < 4; i++) { assert.equal(use(resistance, true).status, 200); resolve(); }
    assert.equal(use(resistance, true).status, 409);
    assert.equal(use(breath).status, 200);
    const firstTarget = call('act', { kind: 'resolve', note: 'Acid Breath', targetId: battle.fighters[1].id, effect: 'damage', amount: 3, continueMonsterFeature: true });
    assert.equal(firstTarget.battle.pending.monsterFeature, 'Acid Breath');
    assert.equal(firstTarget.battle.fighters[1].hp, 47);
    assert.equal(firstTarget.battle.fighters[0].monsterFeatureUses[breath], 1);
    resolve();
    assert.equal(use(breath).status, 409);
    assert.equal(recharge(6).status, 409);
    assert.equal(call('next').battle.turn, 1);
    assert.equal(use(legendary).status, 409);
    assert.ok(call('next').battle.legendaryWindow);
    assert.equal(use(legendary).status, 200); resolve();
    assert.equal(use(legendary).status, 409);
    assert.equal(call('next').battle.turn, 2);
    assert.ok(call('next').battle.legendaryWindow);
    assert.equal(use(legendary).battle.fighters[0].monsterLegendarySpent, 2); resolve();
    assert.equal(call('next').battle.fighters[0].monsterLegendarySpent, 0);
    assert.equal(recharge(4).status, 200);
    assert.equal(recharge(6).status, 409);
    assert.equal(use(breath).status, 409);
    assert.equal(call('next').battle.turn, 1);
    assert.ok(call('next').battle.legendaryWindow);
    assert.equal(call('next').battle.turn, 2);
    assert.ok(call('next').battle.legendaryWindow);
    assert.equal(call('next').battle.turn, 0);
    assert.equal(recharge(5).status, 200);
    assert.equal(use(breath).status, 200);
  } finally { db.close(); }
});

test('game monster catalogs isolate games, validate changes, and survive persistence', () => {
  const db = openDatabase(':memory:');
  db.exec(`INSERT INTO users VALUES (1, 'gm', 'GM', 'unused', 'gm'), (2, 'other', 'Other', 'unused', 'gm');
    INSERT INTO games (id, gm_id, name) VALUES (1, 1, 'First'), (2, 2, 'Second'), (3, 1, 'Third');`);
  const call = (gameId, action = '', body = {}, user = { id: 1, role: 'gm' }) => {
    let result;
    assert.equal(handleMonsters(db, user, `/api/games/${gameId}/monsters${action ? '/' + action : ''}`, action ? 'POST' : 'GET', body, (status, data) => { result = { status, ...data }; }), true);
    return result;
  };
  try {
    assert.equal(call(2).status, 404);
    assert.equal(call(1, '', {}, { id: 1, role: 'player' }).status, 404);
    assert.equal(call(1).monsters.length, 0);
    for (const sample of samples) assert.equal(call(1, 'create', { monster: sample }).status, 200);
    const monster = { ...call(1).monsters[0], id: 'custom', name: 'Custom' };
    const sample = { ...call(1).monsters[0], hp: 33 };
    assert.equal(call(1, 'import', { monster: sample }).monsters[0].hp, 33);
    assert.equal(call(1, 'import', { monster: { ...sample, hp: 34 } }).monsters[0].hp, 33);
    assert.equal(call(1, 'create', { monster: { ...monster, hp: -1 } }).status, 400);
    assert.equal(call(1, 'create', { monster: { ...monster, saves: {} } }).status, 400);
    assert.equal(call(1, 'create', { monster }).monsters.length, 6);
    assert.equal(call(3).monsters.length, 0);
    assert.equal(call(1, 'create', { monster }).status, 409);
    const edited = { ...monster, hp: 44 };
    assert.equal(call(1, 'update', { monster: edited }).monsters.find(m => m.id === 'custom').hp, 44);
    assert.equal(call(1, 'import', { monster }).monsters.find(m => m.id === 'custom').hp, 44);
    const rows = exportRows(db);
    assert.equal(rowId('game_monster_entries', rows.game_monster_entries.find(m => m.id === 'custom')), '1~custom');
    const restored = hydrate(rows);
    try { assert.equal(restored.prepare("SELECT hp FROM game_monster_entries WHERE game_id = 1 AND id = 'custom'").get().hp, 44); }
    finally { restored.close(); }
    for (const m of call(1).monsters) assert.equal(call(1, 'delete', { id: m.id }).status, 200);
    assert.equal(call(1).monsters.length, 0);
    assert.equal(call(1, 'update', { monster }).status, 404);
    assert.equal(call(1, 'delete', { id: 'custom' }).status, 404);
  } finally { db.close(); }
});

test('legacy catalogs migrate once, preserve empty games and keep the same monster IDs', () => {
  const db = openDatabase(':memory:');
  db.exec(`INSERT INTO users VALUES (1, 'gm', 'GM', 'unused', 'gm');
    INSERT INTO games (id, gm_id, name) VALUES (1, 1, 'Legacy'), (2, 1, 'Empty');`);
  const monster = { id: 'legacy', name: 'Legacy monster', hp: 33, ac: 12, speed: 30, notes: 'Notes', saves: { str: 1, dex: 2, con: 0, int: -1, wis: 0, cha: 0 } };
  db.prepare('INSERT INTO game_monsters VALUES (?, ?)').run(1, JSON.stringify([monster]));
  db.prepare('INSERT INTO game_monsters VALUES (?, ?)').run(2, '[]');
  const load = id => {
    let result;
    handleMonsters(db, { id: 1, role: 'gm' }, `/api/games/${id}/monsters`, 'GET', {}, (status, data) => { assert.equal(status, 200); result = data.monsters; });
    return result;
  };
  try {
    assert.deepEqual(load(1), [monster]);
    assert.deepEqual(load(1), [monster]);
    assert.deepEqual(load(2), []);
    assert.equal(db.prepare('SELECT data FROM game_monsters WHERE game_id = 1').get().data, '[]');
    assert.equal(db.prepare('SELECT count(*) AS n FROM game_monster_entries').get().n, 1);
  } finally { db.close(); }
});

test('SRD generator allows movement without walking and rejects data from other rules versions', () => {
  const flier = {
    source: 'SRD 5.2.1', name: 'Test Flier', size: 'Small', type: 'Elemental', speed: { fly: 30, hover: true },
    armor_class: { value: 12 }, initiative_bonus: -1, hit_points: { dice_count: 2, dice_type: 6 },
    ability_scores: { str: { score: 10 }, dex: { score: 9 }, con: { score: 10 }, int: { score: 10 }, wis: { score: 10 }, cha: { score: 10 } },
    challenge: { rating: '1/8', xp: 25 },
  };
  const { ready, extended } = convertMonsters([flier], { allowSample: true });
  assert.equal(ready[0].speed, 0);
  assert.deepEqual(extended[0].movement, { fly: 30, hover: true });
  assert.equal(extended[0].rulesVersion, '2024/2025');
  assert.throws(() => convertMonsters([{ ...flier, source: 'SRD 5.1' }], { allowSample: true }), /Nieprawidłowe źródło/);
  assert.throws(() => convertMonsters([flier, { ...flier, name: 'Test-Flier' }], { allowSample: true }), /zdublowane/);
  assert.throws(() => convertMonsters([flier]), /Oczekiwano 330/);
});

test('SRD stat blocks are read-only and copy into a selected campaign with their full rules', () => {
  const db = openDatabase(':memory:');
  const gm = { id: 1, role: 'gm' };
  const player = { id: 2, role: 'player' };
  const id = 'srd521-aboleth';
  db.exec(`INSERT INTO users VALUES (1, 'gm', 'GM', 'unused', 'gm'), (2, 'player', 'Player', 'unused', 'player'), (3, 'gm2', 'GM 2', 'unused', 'gm');
    INSERT INTO games (id, gm_id, name) VALUES (1, 1, 'First'), (2, 1, 'Second'), (3, 3, 'Other GM');
    INSERT INTO game_sessions (id, game_id, started_at) VALUES (1, 1, 1);
    INSERT INTO characters (id, user_id, name, class) VALUES (1, 2, 'Hero', 'Fighter');
    INSERT INTO game_members (id, game_id, character_id, status) VALUES (1, 1, 1, 'accepted');
    INSERT INTO session_participants (session_id, member_id, joined_at) VALUES (1, 1, 1);`);
  const call = (path, { user = gm, method = 'GET', body = {}, database = db } = {}) => {
    let result;
    assert.equal(handleMonsters(database, user, `/api${path}`, method, body, (status, data) => { result = { status, ...data }; }), true);
    return result;
  };
  const update = (path, body) => call(path, { method: 'POST', body });
  const fight = (path, user = gm, body) => {
    let result;
    assert.equal(handleBattles(db, user, `/api/games/1/battle${path}`, body ? 'POST' : 'GET', body ?? {}, (status, data) => { result = { status, ...data }; }), true);
    return result;
  };
  try {
    const catalog = '/monsters/srd';
    const campaign = '/games/1/monsters';
    const index = call(catalog).monsters;
    assert.equal(index.length, 330);
    assert.equal(new Set(index.map(monster => monster.id)).size, 330);
    assert.deepEqual(index.find(monster => monster.id === 'srd521-knight'), {
      id: 'srd521-knight', name: 'Knight', size: 'Medium or Small', type: 'Humanoid', challengeRating: '3',
    });
    assert.equal(call(catalog, { user: player }).status, 404);
    assert.equal(update(catalog, {}).status, 405);
    assert.equal(update('/games/3/monsters/copy', { id }).status, 404);
    assert.equal(update(`${campaign}/copy`, { id: 'srd521-missing' }).status, 404);
    assert.deepEqual(call(campaign).monsters, []);

    const { monster: aboleth } = call(`${catalog}/${id}`);
    assert.deepEqual([aboleth.hp, aboleth.ac, aboleth.challengeRating, aboleth.xp, aboleth.xpInLair], [150, 17, '10', 5900, 7200]);
    assert.ok(aboleth.traits.some(trait => trait.name === 'Mucus Cloud' && trait.description));
    assert.ok(aboleth.actions.some(action => action.name === 'Tentacle' && action.description.includes('+9')));
    assert.ok(aboleth.legendaryActions.actions.some(action => action.name === 'Psychic Drain'));
    assert.ok(call(`${catalog}/srd521-unicorn`).monster.bonusActions.some(action => action.name.startsWith('Unicorn’s Blessing')));
    const { monsters: [copied] } = update(`${campaign}/copy`, { id, monster: { hp: 3 } });
    assert.deepEqual(copied.statBlock.actions, aboleth.actions);
    assert.deepEqual([copied.id, copied.hp, copied.speed, copied.statBlock.source, copied.statBlock.rulesVersion], [id, 150, 10, 'SRD 5.2.1', '2024/2025']);
    assert.deepEqual(call('/games/2/monsters').monsters, []);
    const { statBlock, ...base } = copied;
    const edited = update(`${campaign}/update`, { monster: { ...base, hp: 125, notes: 'GM note' } }).monsters[0];
    assert.deepEqual(edited.statBlock, statBlock);
    assert.equal(edited.hp, 125);
    assert.deepEqual(update(`${campaign}/copy`, { id }).monsters, [edited]);
    const rows = exportRows(db);
    const restored = hydrate(rows);
    try {
      assert.equal(rowId('game_monster_stat_blocks', rows.game_monster_stat_blocks[0]), `1~${id}`);
      assert.deepEqual(call(campaign, { database: restored }).monsters, [edited]);
    } finally { restored.close(); }

    const { battle } = fight('/start', gm, { sessionId: 1, version: 0, fighters: [
      { enemyId: id, initiative: 0, initiativeRoll: 10 },
      { enemyId: id, initiative: 12 },
    ] });
    assert.deepEqual(battle.fighters.map(f => [f.initiative, f.hp, f.monsterStatBlockId]), [[17, 125, id], [12, 125, id]]);
    assert.deepEqual(battle.monsterStatBlocks, { [id]: statBlock });
    assert.equal(fight('', player).battle.monsterStatBlocks, undefined);
    assert.ok(fight('', player).battle.fighters.every(f => f.hidden && !f.monsterStatBlockId));
    assert.deepEqual(update(`${campaign}/delete`, { id }).monsters, []);
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM game_monster_stat_blocks').get().count, 0);
    assert.deepEqual(fight('').battle.monsterStatBlocks, { [id]: statBlock });
    assert.equal(call(`${catalog}/${id}`).monster.hp, 150);
  } finally { db.close(); }
});
