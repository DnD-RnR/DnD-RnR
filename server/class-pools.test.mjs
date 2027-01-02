import test from 'node:test';
import assert from 'node:assert/strict';
import { classPools, poolLeft, poolMax, poolsOf, restPools } from '../shared/class-pools.mjs';
import options from '../shared/character-options.json' with { type: 'json' };

const className = name => options.classes.find(entry => entry.name.includes(name)).name;
const hero = (name, level, subclass = '') => ({ class: className(name), level, subclass });
const modifiers = { cha: 3, wis: 2 };

test('every counter has one way of being stored and its own field', () => {
  const fields = classPools.flatMap(pool => [pool.spent, pool.left, pool.used].filter(Boolean));
  assert.equal(new Set(fields).size, fields.length);
  assert.equal(new Set(classPools.map(pool => pool.id)).size, classPools.length);
  for (const pool of classPools) assert.ok([pool.spent, pool.left, pool.used].filter(Boolean).length <= 1, pool.id);
});

test('the three ways of storing a counter give the same answer and come back after a rest', () => {
  const fighter = hero('Fighter', 10), paladin = hero('Paladin', 11), monk = hero('Monk', 5);
  const state = { secondWindUses: 1, actionSurgeUses: 0, fighterIndomitableSpent: 1 };
  assert.deepEqual(['second-wind', 'action-surge', 'indomitable'].map(id => poolLeft(id, fighter, state)), [1, 0, 0]);
  restPools(fighter, state, 'short');
  assert.deepEqual(['second-wind', 'action-surge', 'indomitable'].map(id => poolLeft(id, fighter, state)), [2, 1, 0]);
  restPools(fighter, state, 'long');
  assert.deepEqual(['second-wind', 'action-surge', 'indomitable'].map(id => poolLeft(id, fighter, state)), [4, 1, 1]);
  const oath = { layOnHandsSpent: 20, channelDivinitySpent: 3, paladinSmiteUsed: true };
  restPools(paladin, oath, 'short');
  assert.deepEqual(['lay-on-hands', 'paladin-channel', 'paladin-smite'].map(id => poolLeft(id, paladin, oath)), [35, 1, 0]);
  restPools(paladin, oath, 'long');
  assert.deepEqual(['lay-on-hands', 'paladin-channel', 'paladin-smite'].map(id => poolLeft(id, paladin, oath)), [55, 3, 1]);
  const focus = { monkFocusSpent: 4 };
  restPools(monk, focus, 'short');
  assert.equal(poolLeft('focus', monk, focus), 5);
});

test('Bardic Inspiration comes back after a Short Rest from level 5, and dice grow with the level', () => {
  for (const [level, left, die] of [[4, 0, 6], [5, 3, 8]]) {
    const bard = hero('Bard', level), state = { bardicSpent: 3 };
    restPools(bard, state, 'short');
    const pool = poolsOf({ character: bard, modifiers, feats: [] }, state).find(entry => entry.id === 'bardic-inspiration');
    assert.deepEqual([pool.remaining, pool.max, pool.die, pool.rest], [left, 3, die, level === 5 ? 'short' : 'long']);
  }
});

test('uses of Wild Shape gained with a level are available at once', () => {
  assert.equal(poolLeft('wild-shape', hero('Druid', 6), { wildShapeUses: 0, wildShapeMax: 2 }), 1);
  assert.equal(poolMax('wild-shape', hero('Druid', 1)), 0);
  assert.equal(poolMax('cleric-channel', hero('Druid', 20)), 0);
});

test('an unknown number stays full and a rest stores nothing for classes the character lacks', () => {
  const state = {};
  assert.equal(poolLeft('rage', hero('Barbarian', 3), state), 3);
  restPools(hero('Wizard', 3), state, 'long');
  assert.deepEqual(state, {});
});
