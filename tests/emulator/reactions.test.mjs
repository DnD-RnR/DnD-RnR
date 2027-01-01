import test from 'node:test';
import assert from 'node:assert/strict';
import { twoServers } from './two-servers.mjs';
const { emptyStatistics } = await import('../../server/statistics.mjs');
const { resourceState } = await import('../../server/spell-resources.mjs');

// Reactions through two servers, as in production: every cost is paid once and
// every effect happens once, whatever the order in which the answers arrive.
test('reactions decided through two servers at once cost once and act once', async t => {
  const { request, login, restart, db } = await twoServers(t, 'reactions', db => {
    db.exec(`INSERT INTO characters (id, user_id, name, class, level) VALUES (1, 2, 'Ania', 'Czarodziej (Wizard)', 9), (2, 3, 'Olek', 'Czarodziej (Wizard)', 9);
      INSERT INTO games (id, gm_id, name) VALUES (1, 1, 'Gra');
      INSERT INTO game_members (id, game_id, character_id, status) VALUES (1, 1, 1, 'accepted'), (2, 1, 2, 'accepted');
      INSERT INTO game_sessions (id, game_id, started_at) VALUES (1, 1, 1);
      INSERT INTO session_participants VALUES (1, 1, 1), (1, 2, 1);`);
    for (const id of [1, 2]) {
      const stats = emptyStatistics();
      Object.assign(stats.values, { str: 10, dex: 14, con: 14, int: 18, wis: 10, cha: 10, hp: 50, maxHp: 50, tempHp: 0, speed: 30 });
      stats.spells.selections = { cantrips: ['fire-bolt'], book: ['shield', 'counterspell', 'fireball'], prepared: ['shield', 'counterspell', 'fireball'] };
      db.prepare('INSERT INTO character_statistics (character_id, data) VALUES (?, ?)').run(id, JSON.stringify(stats));
    }
  });
  const [gm, ania, olek] = await Promise.all(['mg', 'ania', 'olek'].map(name => login(0, name)));
  const look = async (server, cookie = gm) => (await request(server, '/games/1/battle', cookie)).data.battle;
  const act = async (server, cookie, body, action = 'act') => request(server, `/games/1/battle/${action}`, cookie, { sessionId: 1, version: (await look(server))?.version ?? 0, ...body });
  const ok = async promise => { const { status, data } = await promise; assert.equal(status, 200, data.error); return data.battle; };
  const spent = async (id, level) => (await db.run(() => resourceState(db, id))).spent[level - 1] ?? 0;
  const answer = (battle, name, body) => { const to = battle.fighters.find(f => f.name === name).id; return { kind: 'flow-answer', flowId: battle.flow.id, key: battle.flow.questions.find(question => question.to === to).key, version: battle.version, ...body }; };
  const begin = async initiatives => {
    const battle = await look(0);
    if (battle?.active) await ok(act(0, gm, { discardUnresolved: true }, 'end'));
    return ok(act(0, gm, { fighters: [{ memberId: 1, initiative: initiatives[0] }, { memberId: 2, initiative: initiatives[1] }, { enemyId: 'srd521-goblin-boss', enemySource: 'srd', initiative: initiatives[2] }] }, 'start'));
  };
  const fireball = battle => ({ kind: 'monster-cast', actorId: battle.fighters.find(f => f.name.startsWith('Goblin')).id, spellId: 'fireball', slot: 'action', level: 3, confirmedResources: true, usesSlot: true });

  await t.test('two players answer the same moment on different servers', async () => {
    const asked = await ok(act(0, gm, fireball(await begin([10, 5, 20]))));
    assert.equal(asked.flow.questions.length, 2);
    const results = await Promise.all([request(0, '/games/1/battle/act', ania, { sessionId: 1, ...answer(asked, 'Ania', { pass: true }) }), request(1, '/games/1/battle/act', olek, { sessionId: 1, ...answer(asked, 'Olek', { pass: true }) })]);
    assert.deepEqual(results.map(result => result.status), [200, 200], results.map(result => result.data.error).join());
    for (const server of [0, 1]) { const battle = await look(server); assert.deepEqual([battle.flow, battle.pending.spellId], [undefined, 'fireball']); }
  });

  await t.test('one answer sent several times, also through both servers, pays once', async () => {
    const battle = await begin([10, 5, 20]), goblin = battle.fighters.find(f => f.name.startsWith('Goblin')), target = battle.fighters.find(f => f.name === 'Ania');
    const before = await spent(1, 1);
    const asked = await ok(act(1, gm, { kind: 'attack', slot: 'action', actorId: goblin.id, targetId: target.id, roll: 10, attackRange: 'melee', attack: { id: 'monster', name: 'Cios', bonus: target.ac - 10, dice: 1, sides: 6, damageBonus: 2, type: 'obuchowe' } }));
    assert.ok(asked.flow.questions[0].options.some(option => option.id === 'shield'));
    const body = { sessionId: 1, ...answer(asked, 'Ania', { option: 'shield', values: { payment: 'slot:1' } }) };
    const results = await Promise.all([0, 1, 0, 1].map(server => request(server, '/games/1/battle/act', ania, body)));
    assert.deepEqual(results.map(result => result.status).sort(), [200, 409, 409, 409]);
    assert.equal(await spent(1, 1), before + 1);
    assert.equal((await look(1)).fighters.find(f => f.name === 'Ania').hp, 50, 'Shield turned the hit into a miss');
  });

  await t.test('a question outlives a restart, and a nested Counterspell is settled on the other server', async () => {
    const battle = await begin([20, 5, 10]), goblin = battle.fighters.find(f => f.name.startsWith('Goblin'));
    for (const [id, cookie] of [[1, ania], [2, olek]]) await ok(act(0, cookie, { kind: 'reaction-settings', actorId: battle.fighters.find(f => f.name === (id === 1 ? 'Ania' : 'Olek')).id, always: true, muted: [] }));
    const before = [await spent(1, 3), await spent(2, 3)];
    await ok(act(0, ania, { kind: 'cast', slot: 'action', spellId: 'fire-bolt', source: 'cantrip', level: 0, targetIds: [goblin.id] }));
    const asked = await look(1, olek);
    await restart(1);
    assert.deepEqual((await look(1, olek)).flow, asked.flow, 'the same question after the restart');
    // Whoever is asked first answers; then the GM settles the facts and the saves.
    let steps = 0;
    for (let now = await look(1); now.flow; now = await look(steps % 2)) {
      assert.ok(steps++ < 20, 'the questions end');
      const question = now.flow.questions[0], who = now.fighters.find(f => f.id === question.to)?.name, cookie = who === 'Ania' ? ania : who === 'Olek' ? olek : gm;
      const reply = question.kind === 'facts' ? { yes: true } : question.kind === 'save' ? { action: { roll: 1, roll2: 1 } } : question.kind === 'choice' && question.options.some(option => option.id === 'counterspell') ? { option: 'counterspell', values: { payment: 'slot:3' } } : { pass: true };
      await ok(request(steps % 2, '/games/1/battle/act', cookie, { sessionId: 1, version: now.version, kind: 'flow-answer', flowId: now.flow.id, key: question.key, ...reply }));
    }
    const settled = await look(0);
    assert.equal(settled.pending?.spellId, 'fire-bolt', 'the countered Counterspell did not stop the spell');
    // The interrupted Counterspell gives its slot back, and the answer to it was paid once.
    assert.deepEqual([await spent(1, 3), await spent(2, 3)], [before[0] + 1, before[1]]);
  });

  await t.test('the dice after a declaration: two different throws on two servers, one is used', async () => {
    const battle = await begin([10, 5, 20]), goblin = battle.fighters.find(f => f.name.startsWith('Goblin')), target = battle.fighters.find(f => f.name === 'Ania');
    const before = await spent(1, 1);
    const asked = await ok(act(0, gm, { kind: 'attack', slot: 'action', actorId: goblin.id, targetId: target.id, rollLater: true, attackRange: 'melee', attack: { id: 'monster', name: 'Cios', bonus: target.ac - 10, dice: 1, sides: 6, damageBonus: 2, type: 'obuchowe' } }));
    // Nobody reacts before the roll here, so the GM is asked for the dice at once.
    assert.equal(asked.flow.questions[0].kind, 'roll');
    const dice = roll => ({ sessionId: 1, version: asked.version, kind: 'flow-answer', flowId: asked.flow.id, key: asked.flow.questions[0].key, action: { roll, roll2: roll } });
    const thrown = await Promise.all([request(0, '/games/1/battle/act', gm, dice(11)), request(1, '/games/1/battle/act', gm, dice(2))]);
    assert.deepEqual(thrown.map(result => result.status).sort(), [200, 409]);
    const now = await look(1);
    if (now.flow) {
      assert.equal(now.flow.canUndo, false, 'the dice have fallen');
      const undo = { sessionId: 1, version: now.version, kind: 'flow-undo', flowId: now.flow.id };
      assert.deepEqual((await Promise.all([0, 1].map(server => request(server, '/games/1/battle/act', gm, undo)))).map(result => result.status), [409, 409]);
      await ok(request(1, '/games/1/battle/act', ania, { sessionId: 1, ...answer(now, 'Ania', { pass: true }) }));
    }
    assert.equal(await spent(1, 1), before);
    const [first, second] = [await look(0), await look(1)];
    assert.deepEqual(first, second);
    assert.equal(Boolean(first.pending), thrown[0].status === 200, 'the accepted throw decides');
  });

  await t.test('Ready: the trigger seen by one server is answered on both at once', async () => {
    const battle = await begin([20, 5, 10]), goblin = battle.fighters.find(f => f.name.startsWith('Goblin')), me = battle.fighters.find(f => f.name === 'Ania');
    await ok(act(0, ania, { kind: 'ready', trigger: 'enter-reach', response: 'attack' }));
    await ok(act(1, gm, {}, 'next'));
    const asked = await ok(act(1, gm, { kind: 'move', feet: 10, enters: [me.id] }));
    const question = asked.flow.questions.find(one => one.to === me.id);
    assert.equal(question.kind, 'choice');
    const use = { sessionId: 1, ...answer(await look(0, ania), 'Ania', { option: question.options[0].id, values: { target: goblin.id } }) };
    const both = await Promise.all([0, 1].map(server => request(server, '/games/1/battle/act', ania, use)));
    assert.deepEqual(both.map(result => result.status).sort(), [200, 409], both.map(result => result.data.error).join());
    let steps = 0;
    for (let now = await look(0); now.flow; now = await look(steps % 2)) {
      assert.ok(steps++ < 10);
      const one = now.flow.questions[0], cookie = one.to === me.id ? ania : one.to && one.to !== goblin.id ? olek : gm;
      const reply = one.kind === 'facts' ? { yes: true } : one.kind === 'attack' ? { action: { attackId: one.attackIds[0], roll: 2, roll2: 2 } } : one.kind === 'roll' ? { action: { roll: 2, roll2: 2 } } : { pass: true };
      const body = { sessionId: 1, version: now.version, kind: 'flow-answer', flowId: now.flow.id, key: one.key, ...reply };
      assert.deepEqual((await Promise.all([0, 1].map(server => request(server, '/games/1/battle/act', cookie, body)))).map(result => result.status).sort(), [200, 409]);
    }
    const settled = await look(1), log = settled.log.filter(line => /Ready \(reakcja\)/.test(line));
    assert.equal(log.length, 1, 'one attack, one line');
    assert.ok(settled.fighters.find(f => f.id === me.id).reaction);
    assert.equal(settled.fighters.find(f => f.id === me.id).ready ?? null, null);
  });

  await t.test('a spell from the sheet in an open scene, sent twice through two servers, is cast and paid once', async () => {
    const battle = await look(0);
    if (battle?.active) await ok(act(0, gm, { discardUnresolved: true }, 'end'));
    const scene = await ok(act(0, gm, { scene: true, fighters: [{ memberId: 1 }, { memberId: 2 }] }, 'start'));
    for (const [cookie, name] of [[ania, 'Ania'], [olek, 'Olek']]) await ok(act(0, cookie, { kind: 'reaction-settings', actorId: scene.fighters.find(f => f.name === name).id, always: false, muted: [] }));
    const sheet = async () => (await request(1, '/characters/1/spell-resources', ania)).data.spellcasting, before = await spent(1, 1);
    const body = { kind: 'cast-outside-combat', version: (await sheet()).resourceVersion, spellId: 'shield', level: 1, source: 'slot', confirmed: true };
    const sent = await Promise.all([0, 1, 0, 1].map(server => request(server, '/characters/1/spell-resources', ania, body)));
    assert.deepEqual(sent.map(result => result.status).sort(), [200, 409, 409, 409], sent.map(result => result.data.error).join());
    assert.equal(await spent(1, 1), before + 1);
    const [first, second] = [await look(0), await look(1)];
    assert.deepEqual(first, second);
    assert.match(first.fighters.find(f => f.name === 'Ania').reaction, /Shield/);
    assert.equal(first.log.filter(line => /Ania: Shield/.test(line)).length, 1, 'one line');
  });
});
