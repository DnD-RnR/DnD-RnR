import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { battleFixture } from '../../server/test-fixtures/battle.mjs';

// Sends every kind of action that the source names, mostly to be refused. The
// comparison then also covers who may do what, and which refusal comes first.
const sources = readdirSync('server', { recursive: true }).filter(name => name.endsWith('.mjs') && !name.endsWith('.test.mjs')).map(name => readFileSync(`server/${name}`, 'utf8')).join('\n');
const kinds = [...new Set([...sources.matchAll(/'([a-z]+(?:-[a-z]+)*)'/g)].map(([, kind]) => kind))];

const classes = [['Wojownik (Fighter)', 'Psi Warrior'], ['Barbarzyńca (Barbarian)', 'Path of the World Tree'], ['Druid', 'Circle of the Moon'], ['Kleryk (Cleric)', 'War Domain'],
  ['Czarnoksiężnik (Warlock)', 'Fiend Patron'], ['Paladyn (Paladin)', 'Oath of Vengeance'], ['Bard', 'College of Lore'], ['Mnich (Monk)', 'Warrior of the Open Hand']];
for (const [name, subclass] of classes) test(`every kind of action is handled for ${name}`, () => {
  const { db, call, start, gm, player, other } = battleFixture({});
  try {
    db.prepare('UPDATE characters SET class = ?, subclass = ?, level = 15 WHERE id = 1').run(name, subclass);
    const [hero, ogre] = start().battle.fighters;
    const seen = new Set();
    for (const kind of kinds) for (const [user, body] of [[player, {}], [gm, { actorId: ogre.id }], [other, { actorId: hero.id }], [player, { actorId: hero.id, targetId: ogre.id, targetIds: [ogre.id], slot: 'bonus', roll: 12, amount: 3, total: 3, dice: [3] }]]) {
      const { status } = call('act', { kind, ...body }, user);
      seen.add(status);
      // Something waits for a decision: the GM settles it, so that later kinds are not all refused for the same reason.
      if (status === 200 && call().battle.pending) call('act', { kind: 'resolve', note: 'x' });
    }
    assert.deepEqual([...seen].sort(), [200, 409]);
  } finally { db.close(); }
});
