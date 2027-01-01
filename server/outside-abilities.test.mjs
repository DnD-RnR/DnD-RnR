import assert from 'node:assert/strict';
import test from 'node:test';
import './outside-abilities.mjs';
import { handleSceneSheet } from './scene-sheet.mjs';
import { handleSpellResources, resourceState } from './spell-resources.mjs';
import { scene } from './test-fixtures/scene.mjs';

// The sheet when nobody is fighting: the same abilities and rules as in the battle panel.
const sheet = (s, body = null, { id = 1, user = s.player, version = resourceState(s.db, id).version } = {}) => {
  let answer;
  handleSpellResources(s.db, user, `/api/characters/${id}/spell-resources`, body ? 'POST' : 'GET', body && { version, ...body }, (status, data) => { answer = { status, ...data }; });
  return answer;
};
const open = setup => { const s = scene(setup); assert.equal(s.call('end', {}, s.gm).status, 200); return s; };
const ids = s => sheet(s).spellcasting.abilities.map(entry => entry.id);
const entry = (s, id) => sheet(s).spellcasting.abilities.find(item => item.id === id);
const values = (s, id = 1) => JSON.parse(s.db.prepare('SELECT data FROM character_statistics WHERE character_id = ?').get(id).data).values;
const use = (s, id, fields = {}) => { const answer = sheet(s, { ...entry(s, id).send, ...fields }); assert.equal(answer.status, 200, answer.error); return answer; };
const paladin = { classId: 'paladin', level: 5, values: { str: 16, cha: 16, hp: 20 }, spells: [] };
const cleric = (level = 5, subclass = 'Life Domain') => ({ classId: 'cleric', subclass, level, values: { wis: 16, hp: 20 }, spells: [] });
const druid = (level, subclass = '') => ({ classId: 'druid', subclass, level, values: { wis: 16, con: 12 }, spells: [], traits: { druidForms: ['wolf', 'rat', 'spider', 'riding-horse'] } });

test('Lay on Hands poza walką leczy uczestnika sesji i zużywa pulę', () => {
  const s = open({ hero: paladin, friend: { values: { hp: 7 } } });
  const heal = entry(s, 'lay-on-hands-heal'), friend = heal.fields[0].options.find(option => option.value === 'character:2');
  assert.ok(friend);
  assert.match(use(s, 'lay-on-hands-heal', { targetId: friend.value, amount: 10 }).message, /10 pkt/);
  assert.equal(values(s, 2).hp, 17);
  assert.match(entry(s, 'lay-on-hands-heal').uses, /15\/25/);
  assert.equal(sheet(s, { ...heal.send, targetId: 'character:2', amount: 16 }).status, 409);
  assert.equal(values(s, 2).hp, 17);
});

test('Zdolność z karty sprawdza wersję, właściciela i trwającą walkę', () => {
  const s = scene({ hero: paladin });
  assert.deepEqual(ids(s), []);
  const send = { kind: 'lay-on-hands', mode: 'heal', targetId: 'character:1', amount: 1 };
  assert.match(sheet(s, send).error, /panelu walki/);
  s.call('end', {}, s.gm);
  assert.equal(sheet(s, send, { version: -1 }).status, 409);
  assert.equal(sheet(s, send, { user: s.other }).status, 404);
  assert.equal(values(s).hp, 20);
  assert.equal(sheet(s, send).status, 200);
  assert.equal(values(s).hp, 21);
});

test('Postać bez sesji używa zdolności na sobie', () => {
  const s = open({ hero: paladin });
  s.db.prepare('UPDATE game_sessions SET ended_at = ?').run(new Date().toISOString());
  assert.deepEqual(entry(s, 'lay-on-hands-heal').fields[0].options.map(option => option.value), ['character:1']);
  use(s, 'lay-on-hands-heal', { targetId: 'character:1', amount: 5 });
  assert.equal(values(s).hp, 25);
});

test('Kleryk poza walką leczy, ale nie rani i nie odpędza', () => {
  const s = open({ hero: cleric(), friend: { values: { hp: 7 } } });
  assert.deepEqual(ids(s).filter(id => id.startsWith('cleric')), ['cleric-spark-heal', 'cleric-preserve-life']);
  use(s, 'cleric-preserve-life', { amounts: { 'character:1': 10, 'character:2': 15 } });
  assert.equal(values(s).hp, 30); assert.equal(values(s, 2).hp, 22);
  use(s, 'cleric-spark-heal', { targetIds: ['character:2'], rolls: [4] });
  assert.equal(values(s, 2).hp, 29);
  assert.equal(resourceState(s.db, 1).clericChannelSpent, 2);
  const s2 = open({ hero: cleric() });
  const refused = sheet(s2, { kind: 'cleric-spark', mode: 'damage', confirmed: true, damageType: 'Radiant', targetIds: ['character:2'], rolls: [4] });
  assert.match(refused.error, /w walce/);
  assert.equal(resourceState(s2.db, 1).clericChannelSpent ?? 0, 0);
});

test('Druid poza walką zmienia się i wraca do postaci', () => {
  const s = open({ hero: druid(5) });
  use(s, 'wild-shape', { formId: 'wolf', equipment: 'merge' });
  assert.equal(values(s).tempHp, 5);
  assert.equal(sheet(s).spellcasting.druid.wildShape.formId, 'wolf');
  assert.ok(ids(s).includes('wild-shape-end'));
  use(s, 'wild-shape-end');
  assert.equal(sheet(s).spellcasting.druid.wildShape, null);
  assert.equal(sheet(s).spellcasting.druid.uses, 1);
});

test('Land’s Aid poza walką leczy jedną istotę bez pytania o obrażenia', () => {
  const s = open({ hero: druid(5, 'Circle of the Land'), friend: { values: { hp: 7 } } });
  assert.deepEqual(entry(s, 'lands-aid').fields.map(field => field.id), ['healTargetId', 'healRolls']);
  use(s, 'lands-aid', { healTargetId: 'character:2', healRolls: [3, 4] });
  assert.equal(values(s, 2).hp, 14);
});

test('Wojownik używa Second Wind z karty; klasa bez takich zdolności ma pustą listę', () => {
  const s = open({ hero: { values: { hp: 20 } } });
  assert.deepEqual(entry(s, 'second-wind').fields.map(field => field.id), ['roll']);
  use(s, 'second-wind', { roll: 6 });
  assert.equal(values(s).hp, 31);
  assert.deepEqual(ids(open({ hero: { classId: 'wizard', spells: [] } })), []);
});

test('Nieprzytomna postać nie używa zdolności z karty', () => {
  const s = open({ hero: { ...paladin, values: { hp: 0, cha: 16 } } });
  assert.deepEqual(ids(s), []);
  assert.equal(sheet(s, { kind: 'lay-on-hands', mode: 'heal', targetId: 'character:1', amount: 1 }).status, 409);
});

test('W scenie bez tur karta daje te same zdolności i leczy uczestnika sceny', () => {
  const s = open({ hero: paladin, friend: { values: { hp: 7 } } });
  const opened = s.call('start', { scene: true, fighters: [{ memberId: 1 }, { memberId: 2 }] });
  assert.equal(opened.status, 200, opened.error);
  let answer;
  const body = { ...entry(s, 'lay-on-hands-heal').send, targetId: 'character:2', amount: 8, version: resourceState(s.db, 1).version };
  assert.equal(handleSceneSheet(s.db, s.player, '/api/characters/1/spell-resources', 'POST', body, (status, data) => { answer = { status, ...data }; }), true);
  assert.equal(answer.status, 200, answer.error);
  assert.match(answer.spellcasting.abilities[0].uses, /17\/25/);
  assert.equal(values(s, 2).hp, 15);
  assert.equal(s.raw().fighters[1].hp, 15);
});

test('Divine Intervention: lista czarów z serwera zgadza się z tym, co wolno rzucić', () => {
  const list = (s, user = s.player) => { let answer; handleSpellResources(s.db, user, '/api/characters/1/intervention-spells', 'GET', null, (status, data) => { answer = { status, ...data }; }); return answer; };
  const s = open({ hero: cleric(10) }), { spells } = list(s);
  assert.ok(spells.length > 50);
  assert.ok(spells.every(spell => spell.level >= 1 && spell.level <= 5 && !/^Reaction/.test(spell.castingTime) && spell.action === 'action' && !/\bM\b/.test(spell.components)));
  assert.ok(spells.find(spell => spell.id === 'healing-word').effect);
  assert.equal(list(s, s.other).status, 404);
  const cast = { kind: 'cast-outside-combat', spellId: 'raise-dead', source: 'divine-intervention', level: 5, confirmed: true };
  assert.equal(sheet(s, { ...cast, spellId: 'wish', level: 9, interventionRolls: [1, 1] }).status, 409);
  const done = sheet(s, cast);
  assert.equal(done.status, 200, done.error);
  assert.deepEqual(list(s).spells, []);
  assert.equal(sheet(s, cast).status, 409);
  const high = open({ hero: cleric(20) });
  assert.ok(list(high).spells.some(spell => spell.id === 'wish'));
  assert.equal(sheet(high, { ...cast, spellId: 'wish', level: 9, interventionRolls: [2, 3] }).status, 200);
  assert.equal(resourceState(high.db, 1).divineInterventionRests, 5);
});
