import assert from 'node:assert/strict';
import test from 'node:test';
import { scene } from './test-fixtures/scene.mjs';

// The same two characters, but outside a battle.
function outside(options, work) {
  const s = scene(options);
  try {
    assert.equal(s.call('end', { discardUnresolved: true }).status, 200);
    const opened = s.call('start', { scene: true, fighters: [{ memberId: 1 }, { memberId: 2 }] });
    assert.equal(opened.status, 200, opened.error);
    Object.assign(s.ids, { hero: opened.battle.fighters[0].id, friend: opened.battle.fighters[1].id });
    delete s.ids.ogre;
    work(s);
  } finally { s.db.close(); }
}
const caster = { classId: 'wizard', level: 9, values: { int: 18 }, spells: ['feather-fall', 'shield'] };

test('Scene: only the GM opens and closes it, there are no turns and no summary', () => outside({}, s => {
  assert.equal(s.raw().scene, true);
  assert.equal(s.call('next', {}, s.player).status, 409);
  assert.equal(s.call('end', {}, s.player).status, 409);
  assert.match(s.call('act', { kind: 'attack', slot: 'action', targetId: s.ids.friend, roll: 10 }, s.player).error, /nie ma tur/);
  assert.match(s.call('start', { scene: true, fighters: [{ memberId: 1 }] }).error, /ani inna scena/);
  assert.equal(s.call('end').status, 200);
  assert.equal(s.raw().active, false);
  assert.equal(s.raw().summary, undefined);
}));

test('Scene: a trap hurts several people, who are asked together, and the sheet keeps the result', () => outside({ hero: { species: 'Goliath', choices: { goliathAncestry: 'stone' } } }, s => {
  const hits = [{ targetId: s.ids.hero, parts: [{ amount: 10, type: 'kłute' }, { amount: 4, type: 'trucizna' }] }, { targetId: s.ids.friend, parts: [{ amount: 10, type: 'kłute' }] }];
  assert.equal(s.call('act', { kind: 'event-report', event: 'harm', hits }, s.player).status, 409, 'only the GM');
  assert.equal(s.call('act', { kind: 'event-report', event: 'harm', hits: [{ targetId: s.ids.hero, parts: [{ amount: -1 }] }] }).status, 409);
  s.play({ kind: 'event-report', event: 'harm', title: 'Kolce', hits });
  assert.equal(s.fighter('hero').hp, 46);
  assert.equal(s.fighter('friend').hp, 50);
  assert.equal(JSON.parse(s.db.prepare('SELECT data FROM character_statistics WHERE character_id = 1').get().data).values.hp, 46);
}));

test('Scene: a check outside a battle can be improved, and a moment later the reaction is back', () => outside({ hero: { classId: 'bard', level: 5, subclass: 'College of Lore', values: { cha: 18 } } }, s => {
  const result = { kind: 'event-report', event: 'result', roll: 'check', ability: 'dex', dc: 15, results: [{ targetId: s.ids.friend, natural: 10, total: 12, success: false }] };
  const { options } = s.play(result, { use: { hero: { 'peerless-skill': {} } } });
  assert.ok(Array.isArray(options));
  s.edit((b, f) => { f('hero').reaction = 'Cutting Words'; f('hero').marks = [{ kind: 'armor', ownerId: f('friend').id, ac: 2, until: 'start', skip: 0 }]; });
  assert.equal(s.call('next').status, 200);
  assert.equal(s.fighter('hero').reaction, '');
  assert.equal(s.fighter('hero').marks, undefined);
  assert.equal(s.raw().round, 2);
}));

test('Scene: Feather Fall works outside a battle and pays its slot', () => outside({ hero: caster }, s => {
  s.play({ kind: 'fall-start', targetIds: [s.ids.friend] }, { use: { hero: { 'feather-fall': {} } } });
  assert.equal(s.resources('hero').spent[0], 1);
}));

test('Scene: a battle closes it by itself and starts as usual', () => outside({}, s => {
  const refused = s.call('start', { fighters: [{ memberId: 1, initiative: 5 }] });
  assert.equal(refused.status, 409);
  assert.equal(s.raw().scene, true, 'a refused battle leaves the scene open');
  assert.equal(s.raw().active, true);
  const started = s.call('start', { fighters: [{ memberId: 1, initiative: 5 }, { enemyId: 'ogre', initiative: 10 }] });
  assert.equal(started.status, 200, started.error);
  assert.equal(started.battle.scene, undefined);
  assert.equal(started.battle.fighters[0].name, 'Ogre');
}));
