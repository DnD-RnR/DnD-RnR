import assert from 'node:assert/strict';
import test from 'node:test';
import { handleSceneSheet } from './scene-sheet.mjs';
import { handleSpellResources, resourceState } from './spell-resources.mjs';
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

// The forms of the character sheet, sent as the page sends them.
function sheet(s, body, { who = 'hero', user = who === 'hero' ? s.player : s.other, version } = {}) {
  const id = who === 'hero' ? 1 : 2, path = `/api/characters/${id}/spell-resources`, sent = { version: version ?? resourceState(s.db, id).version, ...body };
  let answer;
  const send = (status, data) => { answer = { status, ...data }; };
  if (!handleSceneSheet(s.db, user, path, 'POST', sent, send)) handleSpellResources(s.db, user, path, 'POST', sent, send);
  s.call('');
  return answer;
}
const cast = (spellId, level, extra = {}) => ({ kind: 'cast-outside-combat', spellId, level, source: level ? 'slot' : 'cantrip', confirmed: true, ...extra });
const mage = { classId: 'wizard', level: 9, values: { int: 18 }, spells: ['mage-armor', 'shield', 'counterspell', 'longstrider', 'feather-fall'], resources: { reactionSettings: { always: true, muted: [] } } };

test('Scene: spells from the sheet are not blocked, and the scene knows their effect at once', () => outside({ hero: { ...mage, weapons: [] } }, s => {
  const before = s.fighter('hero').ac, done = sheet(s, cast('longstrider', 1));
  assert.equal(done.status, 200, done.error);
  assert.match(done.cast.resolution, /zastosowany do własnej postaci/);
  assert.equal(s.resources('hero').spent[0], 1);
  assert.ok(s.fighter('hero').timedEffects.some(effect => effect.spellId === 'longstrider'));
  assert.equal(s.fighter('hero').ac, before);
  assert.match(s.call('').battle.log.join('\n'), /Hero: Longstrider \(1\. krąg\) z karty postaci/);
  assert.equal(sheet(s, cast('longstrider', 1), { version: 0 }).status, 409, 'an old page');
  assert.equal(sheet(s, cast('longstrider', 1), { user: s.other }).status, 404, 'somebody else');
  assert.equal(s.call('act', { kind: 'sheet', characterId: 1, sheet: cast('longstrider', 1) }, s.other).status, 409);
}));

test('Scene: Counterspell answers a spell from the sheet; the interrupted one gives its slot back', () => outside({ hero: mage, friend: mage }, s => {
  const waiting = sheet(s, cast('mage-armor', 1));
  assert.deepEqual([waiting.status, waiting.waiting, waiting.cast], [200, true, undefined]);
  assert.equal(s.resources('hero').spent[0], 0, 'nothing is paid before the answer');
  assert.match(sheet(s, cast('longstrider', 1)).error, /oczekującą reakcję/);
  const played = s.answer(s.call(''), { use: { friend: { counterspell: {} } }, forms: { save: () => ({ action: { roll: 1 } }) } });
  assert.deepEqual(played.asked.map(question => question.kind), ['choice', 'facts', 'choice', 'save'], 'the caster may defend the spell with a Counterspell of their own');
  assert.deepEqual([s.resources('hero').spent[0], s.resources('friend').spent[2]], [0, 1]);
  assert.equal(s.fighter('hero').timedEffects.length, 0);
  assert.ok(s.fighter('friend').reaction);
  assert.match(s.resources('hero').castHistory.at(-1).resolution, /przerwany/);
  // Passed, the same spell works, and only once.
  sheet(s, cast('mage-armor', 1));
  assert.equal(s.raw().flow, undefined, 'the reaction of the friend is used up');
  assert.equal(s.resources('hero').spent[0], 1);
  assert.equal(s.fighter('hero').timedEffects.length, 1);
}));

test('Scene: a reaction spell from the sheet uses the reaction of this moment', () => outside({ hero: mage }, s => {
  assert.equal(sheet(s, cast('shield', 1)).status, 200);
  assert.equal(s.fighter('hero').reaction, 'Czar: Shield');
  assert.match(sheet(s, cast('shield', 1)).error, /reakcja jest już zużyta/);
  assert.equal(s.call('next').status, 200);
  assert.equal(sheet(s, cast('shield', 1)).status, 200);
  assert.equal(s.resources('hero').spent[0], 2);
}));

test('Scene: the GM tells how much time passes; effects of the sheet, monsters and the scene end together', () => outside({ hero: { ...mage, weapons: [] } }, s => {
  sheet(s, cast('longstrider', 1));
  const remains = () => s.fighter('hero').timedEffects.find(effect => effect.spellId === 'longstrider');
  for (const seconds of [0, 5, 1.5, 90000, '60']) assert.equal(s.call('next', { seconds }).status, 409, String(seconds));
  assert.equal(s.call('next', { seconds: 3540 }).status, 200);
  assert.ok(remains(), '59 minutes of an hour');
  const day = Date.now;
  Date.now = () => day() + 7200000;
  try { assert.equal(s.call('act', { kind: 'block-reactions', fighterId: s.ids.hero, blocked: true }).status, 200); } finally { Date.now = day; }
  assert.ok(remains(), 'the clock of the computer does not count');
  assert.equal(s.call('next', { seconds: 60 }).status, 200);
  assert.equal(remains(), undefined);
  assert.match(s.call('').battle.log.at(-1), /Mija 1 min:/);
  s.play({ kind: 'fall-start', targetIds: [s.ids.friend] });
  assert.match(s.call('next', { seconds: 3600 }).error, /lądowanie/, 'nobody falls for an hour');
  s.act({ kind: 'fall-stop', targetId: s.ids.friend, actorId: s.ids.friend, confirmed: true, note: 'lina' });
  assert.equal(s.call('next', { seconds: 5400 }).status, 200);
  assert.match(s.call('').battle.log.at(-1), /Mija 1,5 godz\.:/);
  assert.equal(s.call('end').status, 200);
  assert.equal((s.resources('hero').activeEffects ?? []).length, 0);
}));

test('Scene: other abilities of the sheet work and the scene keeps its own state', () => outside({ hero: { classId: 'paladin', subclass: 'Oath of Glory', level: 20, values: { cha: 18 }, spells: [] } }, s => {
  s.play({ kind: 'event-report', event: 'harm', hits: [{ targetId: s.ids.hero, parts: [{ amount: 7, type: 'ogień' }] }] });
  s.edit((b, f) => { f('hero').place = 3; f('hero').reaction = 'Atak okazyjny'; });
  const { id, hp } = s.fighter('hero'), used = sheet(s, { kind: 'living-legend' });
  assert.equal(used.status, 200, used.error);
  assert.deepEqual([s.fighter('hero').id, s.fighter('hero').hp, s.fighter('hero').place, s.fighter('hero').reaction], [id, hp, 3, 'Atak okazyjny']);
  assert.equal(hp, 53);
}));
