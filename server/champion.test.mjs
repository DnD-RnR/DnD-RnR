import { test } from 'node:test';
import assert from 'node:assert/strict';
import { battleFixture } from './test-fixtures/battle.mjs';

// The accepted reading of the rules is written down in docs/HOMEBREW.md: a roll in
// the Champion's extended range is a Critical Hit, so it hits whatever the AC is.
function swing({ subclass, level, roll }) {
  const f = battleFixture({});
  try {
    f.db.prepare('UPDATE characters SET subclass = ?, level = ? WHERE id = 1').run(subclass, level);
    f.db.exec('UPDATE game_monster_entries SET ac = 60');
    const ogre = f.start().battle.fighters[1];
    const { battle, error } = f.call('act', { kind: 'attack', slot: 'action', attackId: '1', targetId: ogre.id, roll }, f.player);
    assert.ok(battle, error);
    return battle.pending ? { hit: true, critical: battle.pending.critical } : { hit: false };
  } finally { f.db.close(); }
}

test('a Champion hits critically with every roll of the extended range, whatever the Armor Class', () => {
  for (const [level, roll, hit] of [[3, 20, true], [3, 19, true], [3, 18, false], [14, 18, false], [15, 18, true], [15, 17, false]])
    assert.deepEqual(swing({ subclass: 'Champion', level, roll }), hit ? { hit, critical: true } : { hit }, `level ${level}, roll ${roll}`);
});

test('other fighters hit any Armor Class only with a 20', () => {
  for (const [level, roll, hit] of [[5, 20, true], [5, 19, false], [15, 18, false]])
    assert.deepEqual(swing({ subclass: 'Battle Master', level, roll }), hit ? { hit, critical: true } : { hit }, `level ${level}, roll ${roll}`);
  assert.deepEqual(swing({ subclass: 'Champion', level: 2, roll: 19 }), { hit: false });
});
