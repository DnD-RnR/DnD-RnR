import { test } from 'node:test';
import assert from 'node:assert/strict';
import { battleFixture } from './test-fixtures/battle.mjs';
import { beforeEnd, beforeNextTurn, isWaiting, waiting } from './battle/waiting.mjs';

// The least that makes each entry wait, written into a saved battle.
const zone = { id: 'z', ownerId: 'x', memberIds: [], fires: [] };
const open = {
  initiativeSwap: b => { b.initiativeSwaps = [{ actorId: 'x' }]; },
  initiative: b => { b.initiativeTies = [{ initiative: 20, players: true, gm: false }]; },
  legendary: b => { b.legendaryWindow = { actorIds: [] }; },
  casting: (b, f) => { b.pending = { kind: 'casting', actorId: f.id }; },
  zoneEffect: (b, f) => { b.pending = { kind: 'spell', actorId: f.id, stage: 'effect', zoneId: 'z', targets: [] }; },
  webFire: b => { b.spellZones = [{ ...zone, fires: [{ id: 'f' }] }]; },
  concentration: (b, f) => { f.concentrationDC = 10; },
  retaliation: b => { b.retaliations = [{}]; },
  delayedRoll: (b, f) => { b.pending = { kind: 'spell', actorId: f.id, delayedDamageId: 'd', targets: [] }; },
  delayedDamage: b => { b.delayedSpellDamage = [{}]; },
  heatSave: (b, f) => { b.pending = { kind: 'spell', actorId: f.id, stage: 'heat-save', targets: [] }; },
  heatedMetal: (b, f) => { f.spellConditions = [{ kind: 'heated-metal' }]; },
  falling: (b, f) => { f.falling = true; },
  fearSave: (b, f) => { f.barbarianFears = [{ lastSave: '' }]; },
  conditionSave: (b, f) => { f.spellConditions = [{ kind: 'paralyzed', concentrationKey: 'k' }]; },
};
// These two depend on the data of a real spell; their own tests play them out.
const elsewhere = ['zoneStart', 'zonePosition', 'effectSave'];

test('every entry of the table is recognised, and nothing waits in a new battle', () => {
  const { db, start } = battleFixture({});
  try {
    start();
    const saved = () => JSON.parse(db.prepare('SELECT data FROM session_battles').get().data);
    for (const name of Object.keys(waiting)) assert.equal(isWaiting(saved(), name), false, name);
    for (const [name, change] of Object.entries(open)) {
      const b = saved(); change(b, b.fighters[b.turn]);
      assert.equal(isWaiting(b, name), true, name);
    }
    assert.deepEqual(Object.keys(waiting).filter(name => !open[name]).sort(), [...elsewhere].sort());
    for (const name of [...beforeEnd, ...beforeNextTurn]) assert.ok(waiting[name], name);
    for (const { ask } of Object.values(waiting)) assert.match(ask, /\.$/);
  } finally { db.close(); }
});

test('something that waits refuses other actions but not the ones that settle it', () => {
  for (const [name, settles] of [['legendary', 'condition'], ['casting', 'casting-continue']]) {
    const { db, call, start, player } = battleFixture({});
    try {
      start();
      const saved = JSON.parse(db.prepare('SELECT data FROM session_battles').get().data);
      open[name](saved, saved.fighters[0]);
      db.prepare('UPDATE session_battles SET data = ?').run(JSON.stringify(saved));
      const refused = call('act', { kind: 'dodge' }, player);
      assert.deepEqual([refused.status, refused.error], [409, waiting[name].ask]);
      assert.notEqual(call('act', { kind: settles }).error, waiting[name].ask);
    } finally { db.close(); }
  }
});

test('a defect during an action keeps its own error and saves nothing', () => {
  const { db, call, start, player } = battleFixture({});
  try {
    start();
    const before = db.prepare('SELECT data FROM session_battles').get().data;
    const failing = new Proxy(db, { get: (target, key) => key === 'prepare' ? sql => { if (sql.startsWith('INSERT INTO session_battles ')) throw new TypeError('synthetic defect'); return target.prepare(sql); }
      : typeof target[key] === 'function' ? target[key].bind(target) : target[key] });
    assert.throws(() => call('act', { kind: 'dodge' }, player, failing), /synthetic defect/);
    assert.equal(db.prepare('SELECT data FROM session_battles').get().data, before);
    assert.equal(db.isTransaction, false);
  } finally { db.close(); }
});
