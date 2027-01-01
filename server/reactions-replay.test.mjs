import assert from 'node:assert/strict';
import test from 'node:test';
import { scene } from './test-fixtures/scene.mjs';

// An action with questions runs again from its beginning after every answer. So
// here each scene is played twice: once quietly, and once with everything that can
// go wrong between the answers. Both must leave exactly the same battle.
function on(options, work) { const s = scene(options); try { return work(s); } finally { s.db.close(); } }
const wizard = (spells, extra = {}) => ({ classId: 'wizard', level: 9, values: { int: 18 }, spells, ...extra });
const uuid = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
function result(s) {
  const names = new Map(), { version, startedAt, ...battle } = s.raw();
  const { log } = s.call('').battle;
  const known = JSON.parse(JSON.stringify({ battle, hero: s.resources('hero'), friend: s.resources('friend') }).replace(uuid, id => names.get(id) ?? names.set(id, `id${names.size}`).get(id)));
  // Two creatures near each other are kept in the order of their random ids.
  const facts = Object.entries(known.battle.facts ?? {}).map(([key, value]) => [key.split(':').sort().join(':'), value]).sort(([a], [b]) => a < b ? -1 : 1);
  return { ...known, battle: { ...known.battle, facts }, log };
}
// The same answers again, late, from others, under another name and with a wrong shape.
function disturbed(s) {
  const sent = [], quiet = s.call;
  let refused = 0;
  const reject = (body, user) => { const before = JSON.stringify(s.raw()), { status } = quiet('act', body, user); assert.equal(status, 409, JSON.stringify(body)); assert.equal(JSON.stringify(s.raw()), before, 'a refused answer changes nothing'); refused++; };
  return { refused: () => refused, call(action, body, user) {
    if (body?.kind !== 'flow-answer') return quiet(action, body, user);
    const { flow, version } = s.raw(), question = flow.questions[0];
    for (const old of sent) for (const change of [{}, { version }, { flowId: flow.id, version }]) if (old.body.key !== question.key || !change.flowId) reject({ ...old.body, ...change }, old.user);
    reject({ ...body, flowId: 'other' }, user);
    reject({ ...body, key: '99:choice:nobody' }, user);
    const stranger = [s.player, s.other].find(other => other !== user);
    reject(body, stranger);
    for (const reader of [s.gm, s.player, s.other]) assert.deepEqual(quiet('', {}, reader).battle.flow, quiet('', {}, reader).battle.flow, 'the same question after a reload');
    assert.equal(s.raw().flow.id, flow.id, 'looking does not renew the question');
    const accepted = quiet(action, body, user);
    if (accepted.status === 200) { sent.push({ body: { ...body, version }, user }); reject({ ...body, version }, user); reject({ ...body, version: s.raw().version }, user); }
    return accepted;
  } };
}
function twice(options, prepare, body, plan, check) {
  const play = noisy => on(options, s => {
    prepare?.(s);
    let refused = () => 1;
    const sent = body(s), started = s.act(sent, sent.by ?? s.gm);
    const plans = typeof plan === 'function' ? plan(s) : plan;
    if (noisy) { const wrapped = disturbed(s); refused = wrapped.refused; s.reactTo(started, plans, sent, wrapped.call); } else s.reactTo(started, plans, sent);
    assert.ok(refused() > 0);
    check?.(s);
    return result(s);
  });
  const quiet = play(false);
  assert.deepEqual(play(true), quiet);
  return quiet;
}

const times = (log, pattern) => log.filter(line => pattern.test(line)).length;

test('Counterspell against Counterspell against Counterspell: each is paid or given back once', () => {
  for (const [fails, spellGoesOn] of [[['hero', 'friend'], false], [['hero', 'ogre'], true]]) {
    const { battle, log, hero, friend } = twice({ hero: wizard(['fireball']), friend: wizard(['counterspell']), foes: 2 },
      s => { for (const who of ['ogre', 'ogre2']) s.act({ kind: 'monster-counterspell-config', actorId: s.ids[who], dc: 15 }); },
      s => ({ kind: 'cast', slot: 'action', spellId: 'fireball', source: 'slot', level: 3, targetIds: [s.ids.ogre], by: s.player }),
      s => ({ use: { ogre: { counterspell: {} }, friend: { counterspell: {} } }, forms: { choice: q => q.to === s.ids.ogre2 && (/Counterspell/.test(q.title) ? { option: 'counterspell' } : { pass: true }), save: q => ({ action: { roll: fails.some(who => s.ids[who] === q.to) ? 1 : 20 } }) } }));
    const [caster, ogre, ally, second] = battle.fighters;
    assert.ok(caster.action, 'the action is used in both cases');
    assert.equal([ogre, ally, second].filter(f => f.reaction).length, 3, 'three reactions, each once');
    assert.equal(battle.pending?.spellId ?? null, spellGoesOn ? 'fireball' : null);
    assert.equal(hero.spent[2] ?? 0, spellGoesOn ? 1 : 0, 'the interrupted spell gives its slot back');
    assert.equal(friend.spent[2] ?? 0, spellGoesOn ? 1 : 0);
    assert.deepEqual([/— reakcja\./, /przerwany\.$/].map(pattern => times(log, pattern)), [3, spellGoesOn ? 1 : 2]);
    assert.equal(times(log, /rzut przeciw Counterspell/), 2);
  }
});

test('a counterattack answered by a reaction of the one who is struck', () => {
  const { battle, log, hero } = twice({ hero: { subclass: 'Battle Master', level: 7, traits: { maneuvers: ['riposte'] }, values: { str: 16 }, weapons: ['longsword'] }, foe: 'srd521-knight', first: 'ogre' }, null,
    s => ({ kind: 'attack', slot: 'action', targetId: s.ids.hero, roll: 2, roll2: 2, attackRange: 'melee', attack: { id: 'sword', name: 'Miecz', bonus: 5, dice: 2, sides: 6, damageBonus: 3, type: 'cięte' } }),
    s => ({ use: { hero: { riposte: {} }, ogre: { 'monster-armor': {} } }, forms: { attack: q => ({ action: { attackId: q.attackIds[0], roll: 12, roll2: 12 } }) } }));
  const [striker, knight] = battle.fighters[0].characterId ? battle.fighters : [battle.fighters[1], battle.fighters[0]];
  assert.equal(striker.reaction, 'Riposte');
  assert.equal(knight.reaction, 'Parry');
  assert.equal(knight.hp, knight.maxHp, '19 against 18 + 2');
  assert.equal(battle.pending, null);
  assert.equal(hero.pools?.superiority ?? hero, 1);
  assert.equal(times(log, /Riposte \(reakcja\)/), 1);
  assert.equal(new Set(log).size, log.length, 'no line is written twice');
});

test('reactions to a move: two opportunity attacks with damage, each once, and the move once', () => {
  const { battle } = twice({ hero: { weapons: ['longsword'], values: { str: 16 } }, friend: { weapons: ['longsword'], values: { str: 16 } }, first: 'ogre' }, null,
    s => ({ kind: 'move', feet: 10, leaves: [s.ids.hero, s.ids.friend] }),
    { use: { hero: { 'opportunity-attack': {} }, friend: { 'opportunity-attack': {} } } },
    s => assert.ok(s.fighter('ogre').hp < s.fighter('ogre').maxHp));
  assert.equal(battle.fighters.filter(f => f.characterId && f.reaction).length, 2);
});

test('a denied fact, whatever else is sent, leaves costs and the log as if nobody had reacted', () => {
  const options = { friend: wizard(['counterspell']), first: 'ogre' }, cast = s => ({ kind: 'monster-cast', actorId: s.ids.ogre, spellId: 'fireball', slot: 'action', level: 3, confirmedResources: true, usesSlot: true });
  const denied = twice(options, null, cast, { use: { friend: { counterspell: {} } }, facts: false });
  assert.equal(denied.friend.spent[2] ?? 0, 0);
  assert.equal(denied.battle.fighters.some(f => f.reaction), false);
  assert.equal(denied.battle.pending.spellId, 'fireball');
});

test('the sheet changes before the answers are used: the question is put again and nothing is paid with the old choice', () => on({ hero: wizard(['counterspell']), first: 'ogre' }, s => {
  s.act({ kind: 'monster-cast', actorId: s.ids.ogre, spellId: 'fireball', slot: 'action', level: 3, confirmedResources: true, usesSlot: true });
  const flow = () => s.raw().flow, reply = (body, user) => { const { id, questions: [question] } = flow(), sent = s.call('act', { kind: 'flow-answer', flowId: id, key: question.key, ...body }, user); assert.equal(sent.status, 200, sent.error); };
  const first = flow().questions[0];
  reply({ option: 'counterspell', values: { payment: 'slot:3' } }, s.player);
  assert.equal(flow().questions[0].kind, 'facts');
  s.set('hero', state => { state.spent[2] = 3; });
  reply({ yes: true });
  const again = flow().questions[0];
  assert.deepEqual([again.kind, again.to, again.key], ['choice', s.ids.hero, first.key]);
  assert.doesNotMatch(JSON.stringify(again.options), /slot:3/, 'the slot is gone');
  assert.equal(s.fighter('hero').reaction, '');
  reply({ option: 'counterspell', values: { payment: 'slot:4' } }, s.player);
  assert.equal(flow().questions[0].kind, 'facts', 'the GM confirms the new choice, the old consent is gone');
  reply({ yes: true });
  reply({ action: { roll: 1 } });
  assert.equal(flow(), undefined);
  assert.deepEqual(s.resources('hero').spent.slice(2, 4), [3, 1]);
}));

test('an action that stopped being possible while a question waited ends without any cost', () => on({ hero: wizard(['fireball']), foes: 1 }, s => {
  s.act({ kind: 'monster-counterspell-config', actorId: s.ids.ogre, dc: 15 });
  s.act({ kind: 'cast', slot: 'action', spellId: 'fireball', source: 'slot', level: 3, targetIds: [s.ids.ogre] }, s.player);
  const reply = (body, user) => { const { id, questions: [question] } = s.raw().flow; return s.call('act', { kind: 'flow-answer', flowId: id, key: question.key, ...body }, user); };
  assert.equal(reply({ option: 'counterspell' }).status, 200);
  assert.equal(reply({ action: { roll: 99 } }, s.player).status, 409, 'a wrong die is only refused');
  assert.equal(s.raw().flow.questions[0].kind, 'save');
  s.set('hero', state => { state.spent[2] = 3; });
  const answered = reply({ action: { roll: 1 } }, s.player);
  assert.equal(answered.status, 200, answered.error);
  assert.match(answered.battle.log.at(-1), /nie da się dokończyć.*Nic nie zostało zużyte/);
  assert.equal(s.raw().flow, undefined);
  assert.deepEqual([s.fighter('hero').action, s.fighter('ogre').reaction, s.resources('hero').spent[2]], ['', '', 3]);
}));

test('an action cannot be withdrawn after dice, also when the question that follows was put again', () => on({ hero: wizard(['shield']), friend: { classId: 'cleric', subclass: 'Light Domain', level: 5, values: { wis: 16 } }, first: 'ogre' }, s => {
  const undo = () => s.call('act', { kind: 'flow-undo', flowId: s.raw().flow.id }), reply = (body, user) => { const { id, questions: [question] } = s.raw().flow, sent = s.call('act', { kind: 'flow-answer', flowId: id, key: question.key, ...body }, user); assert.equal(sent.status, 200, sent.error); };
  s.act({ kind: 'attack', slot: 'action', targetId: s.ids.hero, rollLater: true, attackRange: 'melee', attack: { id: 'club', name: 'Maczuga', bonus: 6, dice: 2, sides: 8, damageBonus: 4, type: 'obuchowe' } });
  assert.equal(s.call('').battle.flow.canUndo, true, 'only declared so far');
  reply({ pass: true }, s.other);
  assert.equal(s.raw().flow.questions[0].kind, 'roll');
  assert.equal(s.call('').battle.flow.canUndo, true, 'the dice are still on the table');
  reply({ action: { roll: 12 } });
  assert.equal(s.raw().flow?.rolled ?? true, true);
  if (s.raw().flow) { assert.equal(s.call('').battle.flow.canUndo, false); assert.equal(undo().status, 409); } else assert.equal(s.raw().pending.kind, 'damage');
}));
