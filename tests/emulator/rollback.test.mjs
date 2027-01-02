import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { unpackRelease } from './old-release.mjs';
import { longRest } from './two-servers.mjs';

// Withdrawing a deployment runs the previous code on data written by the new
// one. This uses the real code of the previous release: the last commit deployed
// to production. Change it after each production deployment.
const previousRelease = '36a6255dc01043fb8cdf074542b8594dea42f18a';
// Before stage 5B.1 the application did not know the further classes of a character
// and the source of Temporary Hit Points. Such a version is the real test of both.
const beforeClassLevels = '9b1708372c2a32ff04818ecfc2b291727cf826e4';
process.env.FIREBASE_PROJECT_ID = 'demo-dnd-rnr';
delete process.env.GOOGLE_APPLICATION_CREDENTIALS;
delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
const { connectFirestore, openFirestoreDatabase, firestoreLayout } = await import('../../server/firestore.mjs');
const { requireEmulator } = await import('../../server/firestore-target.mjs');
const { createApp } = await import('../../server/index.mjs');
const { hashPassword } = await import('../../server/db.mjs');
const { reductionsOf } = await import('../../server/gm-vitals.mjs');
const { resourceState, saveResources } = await import('../../server/spell-resources.mjs');
const { createSnapshots, snapshotStore } = await import('../../server/snapshots.mjs');
const { validateBackup } = await import('../../server/backup-format.mjs');
const { emptyStatistics } = await import('../../server/statistics.mjs');
const { characterById, saveClasses } = await import('../../server/characters.mjs');

requireEmulator();
const firestore = connectFirestore();
const release = unpackRelease(previousRelease, 'rollback'), older = unpackRelease(beforeClassLevels, 'rollback-older');
after(async () => { release.remove(); older.remove(); await firestore.terminate(); });
const versionOf = async release => ({ ...await release.load('server/firestore.mjs'), ...await release.load('server/index.mjs') });
const previous = await versionOf(release), unaware = await versionOf(older);

const origin = 'http://127.0.0.1:5173', hour = 60 * 60 * 1000;
async function run(version, rootId, work) {
  const db = await version.openFirestoreDatabase(firestore, rootId);
  const app = version.createApp(db, origin);
  await new Promise(resolve => app.listen(0, '127.0.0.1', resolve));
  const request = async (path, cookie = '', body, headers = {}) => {
    const response = await fetch(`http://127.0.0.1:${app.address().port}/api${path}`, { headers: { Cookie: cookie, Origin: origin, ...(body && { 'Content-Type': 'application/json' }), ...headers },
      ...(body && { method: 'POST', body: JSON.stringify(body) }) });
    return { status: response.status, data: await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0] };
  };
  const login = (username, password) => request('/login', '', { username, password });
  try { return await work({ db, request, login }); }
  finally { app.closeAllConnections(); await new Promise(resolve => app.close(resolve)); db.close(); }
}
const current = { openFirestoreDatabase, createApp };

test('withdrawing the deployment and deploying it again keeps accounts, sessions and temporary passwords', async t => {
  const rootId = `preview-rollback-${Date.now()}`;
  const { root } = firestoreLayout(firestore, rootId);
  await root.create({ revision: 1, schemaVersion: 1 });
  const password = 'haslo-testowe-1', temporary = 'od-administratora', hashed = await hashPassword(password);

  const cookies = await run(current, rootId, async ({ db, request, login }) => {
    await db.run(() => { for (const [name, role] of [['szef', 'admin'], ['ania', 'player']]) db.prepare('INSERT INTO users (username, name, password, role) VALUES (?, ?, ?, ?)').run(name, name, hashed, role); });
    const admin = (await login('szef', password)).cookie;
    for (const username of ['nowa', 'usuwana', 'zresetowana']) assert.equal((await request('/admin/players', admin, { username, name: username, password: temporary })).status, 201);
    const fresh = await login('nowa', temporary);
    assert.equal(fresh.data.user.mustChangePassword, true);
    return { admin, ania: (await login('ania', password)).cookie, nowa: fresh.cookie };
  });

  await run(previous, rootId, async ({ request, login }) => {
    for (const cookie of Object.values(cookies)) assert.equal((await request('/me', cookie)).status, 200);
    assert.equal((await login('ania', password)).status, 200);
    // Since stage 2 the previous release also asks for a new password.
    assert.equal((await login('nowa', temporary)).data.user.mustChangePassword, true);
    assert.equal((await request('/characters', cookies.nowa)).status, 403);
    const { players } = (await request('/admin/players', cookies.admin)).data;
    const id = username => players.find(player => player.username === username).id;
    assert.equal((await request(`/admin/players/${id('usuwana')}/delete`, cookies.admin, {})).status, 200);
    assert.equal((await request(`/admin/players/${id('zresetowana')}/update`, cookies.admin, { username: 'zresetowana', name: 'Z', password: 'nowsze-haslo-1' })).status, 200);
    assert.equal((await request('/characters', cookies.ania, { name: 'Bohater', characterClass: 'Bard', level: 1, species: 'Elf', background: 'Mędrzec (Sage)', subclass: '' })).status, 201);
  });

  await run(current, rootId, async ({ request, login }) => {
    assert.equal((await request('/characters', cookies.ania)).data.characters.length, 1);
    // The administrator still knows this password, so it still has to be replaced.
    assert.equal((await request('/me', cookies.nowa)).data.user.mustChangePassword, true);
    assert.equal((await request('/characters', cookies.nowa)).status, 403);
    const reset = await login('zresetowana', 'nowsze-haslo-1');
    assert.equal(reset.status, 200);
    assert.equal(reset.data.user.mustChangePassword, true);
    const start = Date.now();
    t.mock.timers.enable({ apis: ['Date'], now: start });
    try {
      // The daily limit is counted from the login, not from the withdrawal.
      for (const at of [7, 14, 21, 23.9]) {
        t.mock.timers.setTime(start + at * hour);
        assert.equal((await request('/me', cookies.ania, undefined, { 'X-Idle-Seconds': '0' })).status, 200, `${at} h`);
      }
      t.mock.timers.setTime(start + 24.1 * hour);
      assert.equal((await request('/me', cookies.ania, undefined, { 'X-Idle-Seconds': '0' })).status, 401);
    } finally { t.mock.timers.reset(); }
  });
});

test('withdrawing the deployment keeps weapon masteries, rest state and crafted items', async () => {
  const rootId = `preview-rollback-rules-${Date.now()}`;
  const { root } = firestoreLayout(firestore, rootId);
  await root.create({ revision: 1, schemaVersion: 1 });
  const password = 'haslo-testowe-1', hashed = await hashPassword(password);
  const masteries = ['shortsword', 'dagger'];
  let cookie, before;

  await run(current, rootId, async ({ db, request, login }) => {
    await db.run(() => {
      db.prepare("INSERT INTO users (username, name, password, role) VALUES ('ania', 'Ania', ?, 'player')").run(hashed);
      for (const [name, characterClass] of [['Łotrzyk', 'Łotrzyk (Rogue)'], ['Wojownik', 'Wojownik (Fighter)']]) {
        const id = Number(db.prepare("INSERT INTO characters (user_id, name, class, level, species, background, subclass) VALUES (1, ?, ?, 1, 'Ork (Orc)', 'Rzemieślnik (Artisan)', '')").run(name, characterClass).lastInsertRowid);
        const stats = emptyStatistics();
        Object.assign(stats.values, { str: 10, dex: 16, con: 14, int: 12, wis: 12, cha: 10, hp: 4, maxHp: 10, tempHp: 0, speed: 30, hitDice: 1 });
        stats.traits = { crafter: ["Smith's Tools", "Weaver's Tools", "Mason's Tools"] };
        db.prepare('INSERT INTO character_statistics (character_id, data) VALUES (?, ?)').run(id, JSON.stringify(stats));
        db.prepare(`INSERT INTO character_items (character_id, name, quantity, slot, source_id, catalog_item_id)
          SELECT ?, name, 1, 'backpack', source_id, id FROM item_catalog WHERE source_id = 'smiths-tools'`).run(id);
        saveResources(db, id, { ...resourceState(db, id), hitDiceOpen: true, fastCraftOpen: true });
      }
    });
    cookie = (await login('ania', password)).cookie;
    const { choices } = (await request('/characters/1/choices', cookie)).data;
    assert.equal((await request('/characters/1/choices', cookie, { ...choices, weaponMastery: masteries })).status, 200);
    const version = (await request('/characters/1/choices', cookie)).data.crafting.version;
    const crafted = await request('/characters/1/spell-resources', cookie, { kind: 'fast-craft', option: 'item:bucket', version });
    assert.equal(crafted.status, 200, crafted.data.error);
    before = (await request('/characters/1/inventory', cookie)).data.items.map(item => item.name).sort();
    assert.deepEqual(before, ['Narzędzia kowalskie', 'Wiadro']);
  });

  await run(previous, rootId, async ({ request }) => {
    for (const id of [1, 2]) for (const path of ['statistics', 'choices', 'inventory', 'spell-resources']) {
      const response = await request(`/characters/${id}/${path}`, cookie);
      assert.equal(response.status, 200, `${id}/${path}: ${response.data.error}`);
    }
    assert.deepEqual((await request('/characters/1/inventory', cookie)).data.items.map(item => item.name).sort(), before);
    // Since stage 3 the previous version saves the masteries of this class too.
    const { choices } = (await request('/characters/1/choices', cookie)).data;
    assert.deepEqual(choices.weaponMastery, masteries);
    assert.equal((await request('/characters/1/choices', cookie, choices)).status, 200);
    const rush = await request('/characters/2/spell-resources', cookie, { kind: 'species-outside', ability: 'species-adrenaline', confirmed: true, version: (await request('/characters/2/spell-resources', cookie)).data.spellcasting.resourceVersion });
    assert.equal(rush.status, 200, rush.data.error);
  });

  await run(current, rootId, async ({ request }) => {
    const { choices, crafting } = (await request('/characters/1/choices', cookie)).data;
    assert.deepEqual(choices.weaponMastery, masteries);
    assert.deepEqual([crafting.open, crafting.crafted], [false, 'Wiadro']);
    // The state survives also a write made by the previous version.
    const { spellcasting } = (await request('/characters/2/spell-resources', cookie)).data;
    assert.equal(spellcasting.hitDice.open, true);
    const healed = await request('/characters/2/spell-resources', cookie, { kind: 'spend-hit-die', roll: 4, version: spellcasting.resourceVersion });
    assert.equal(healed.status, 200, healed.data.error);
    assert.equal((await request('/characters/2/statistics', cookie)).data.statistics.values.hp, 10);
  });
});

test('withdrawing the deployment keeps campaign rules, lowered values, knockouts and other items', async () => {
  const rootId = `preview-rollback-decisions-${Date.now()}`;
  const { root } = firestoreLayout(firestore, rootId);
  await root.create({ revision: 1, schemaVersion: 1 });
  const password = 'haslo-testowe-1', hashed = await hashPassword(password);
  const rest = longRest;
  const values = async (request, id, cookie) => (await request(`/characters/${id}/statistics`, cookie)).data.statistics.values;
  let gm, player, bucket;

  await run(current, rootId, async ({ db, request, login }) => {
    await db.run(() => { for (const [name, role] of [['mg', 'gm'], ['ania', 'player']]) db.prepare('INSERT INTO users (username, name, password, role) VALUES (?, ?, ?, ?)').run(name, name, hashed, role); });
    gm = (await login('mg', password)).cookie; player = (await login('ania', password)).cookie;
    assert.equal((await request('/games', gm, { name: 'Nowa kampania' })).status, 201);
    await db.run(() => {
      for (const [id, name, hp] of [[1, 'Rzemieślnik', 10], [2, 'Ogłuszony', 1]]) {
        db.prepare("INSERT INTO characters (id, user_id, name, class, level, species, background, subclass) VALUES (?, 2, ?, 'Łotrzyk (Rogue)', 1, 'Ork (Orc)', 'Rzemieślnik (Artisan)', '')").run(id, name);
        const stats = emptyStatistics();
        Object.assign(stats.values, { str: 10, dex: 16, con: 14, int: 12, wis: 12, cha: 10, hp, maxHp: 10, tempHp: 0, speed: 30, hitDice: 1 });
        stats.traits = { crafter: ["Smith's Tools", "Weaver's Tools", "Mason's Tools"] };
        db.prepare('INSERT INTO character_statistics (character_id, data) VALUES (?, ?)').run(id, JSON.stringify(stats));
        db.prepare("INSERT INTO game_members (id, game_id, character_id, status) VALUES (?, 1, ?, 'accepted')").run(id, id);
      }
      db.exec('INSERT INTO game_sessions (id, game_id, started_at) VALUES (1, 1, 1); INSERT INTO session_participants VALUES (1, 1, 1), (1, 2, 1)');
      db.prepare(`INSERT INTO character_items (character_id, name, quantity, slot, source_id, catalog_item_id)
        SELECT 1, name, 1, 'backpack', source_id, id FROM item_catalog WHERE source_id = 'smiths-tools'`).run();
      saveResources(db, 1, { ...resourceState(db, 1), fastCraftOpen: true });
      saveResources(db, 2, { ...resourceState(db, 2), knockedOut: { remainingSeconds: 3600 } });
    });
    const members = (await request('/games/1', gm)).data.members;
    assert.equal(members[1].knockedOut, true);
    assert.equal((await request('/games/1/vitals', gm, { characterId: 1, version: members[0].resourceVersion, stat: 'maxHp', amount: 4 })).status, 200);
    const { version } = (await request('/characters/1/choices', player)).data.crafting;
    assert.equal((await request('/characters/1/spell-resources', player, { kind: 'fast-craft', option: 'item:bucket', version })).status, 200);
    bucket = (await request('/characters/1/inventory', player)).data.items.find(item => item.name === 'Wiadro').id;
  });

  await run(previous, rootId, async ({ request }) => {
    // The lowered value and the rule of the campaign stay.
    assert.deepEqual([(await values(request, 1, player)).maxHp, (await values(request, 1, player)).hp], [6, 6]);
    assert.deepEqual((await request('/games/1', gm)).data.settings, { rationsRequired: false });
    // The crafted item is thrown away and the GM awards an ordinary one: it gets the same number.
    assert.equal((await request(`/characters/1/inventory/${bucket}/delete`, player, {})).status, 200);
    const { items } = (await request('/games/1/equipment', gm)).data;
    const awarded = await request('/games/1/equipment/batch', gm, { characterIds: [1], items: [{ itemId: items.find(item => item.name === 'Wiadro').id, quantity: 1 }], gold: 0 });
    assert.ok(awarded.status < 300, awarded.data.error);
    assert.equal((await request('/characters/1/inventory', player)).data.items.find(item => item.name === 'Wiadro').id, bucket);
    // A character knocked out before the withdrawal stays unconscious.
    for (const [id, status] of [[1, 200], [2, 409]]) {
      const version = (await request(`/characters/${id}/spell-resources`, player)).data.spellcasting.resourceVersion;
      const rush = await request(`/characters/${id}/spell-resources`, player, { kind: 'species-outside', ability: 'species-adrenaline', confirmed: true, version });
      assert.equal(rush.status, status, rush.data.error);
    }
  });

  await run(current, rootId, async ({ db, request }) => {
    const { settings, members } = (await request('/games/1', gm)).data;
    assert.deepEqual(settings, { rationsRequired: false });
    assert.equal(members[1].knockedOut, true);
    assert.deepEqual(await db.run(() => reductionsOf(resourceState(db, 1))), [{ stat: 'maxHp', label: 'Maksimum PW', amount: 4 }]);
    assert.equal((await request('/characters/1/choices', player)).data.crafting.crafted, null);
    const rested = await rest(request, gm);
    assert.equal(rested.status, 200, rested.data.error);
    assert.deepEqual([(await values(request, 1, player)).hp, (await values(request, 1, player)).maxHp], [10, 10]);
    assert.equal((await request('/games/1', gm)).data.members[1].knockedOut, false);
    // The ordinary item with the reused number stays.
    assert.ok((await request('/characters/1/inventory', player)).data.items.some(item => item.id === bucket));
    assert.deepEqual(await db.run(() => db.prepare('SELECT * FROM crafted_items').all()), []);
  });
});

test('records deleted and created again by the previous version take over nothing from the deleted ones', async () => {
  const rootId = `preview-rollback-reuse-${Date.now()}`;
  const { root } = firestoreLayout(firestore, rootId);
  await root.create({ revision: 1, schemaVersion: 1 });
  const password = 'haslo-testowe-1', hashed = await hashPassword(password);
  const crafter = { name: 'Rzemieślnik', characterClass: 'Łotrzyk (Rogue)', level: 1, species: 'Ork (Orc)', background: 'Rzemieślnik (Artisan)', subclass: '' };
  const complete = async (request, id) => {
    const { statistics, revision } = (await request(`/characters/${id}/statistics`, player)).data;
    Object.assign(statistics.values, { str: 10, dex: 16, con: 14, int: 12, wis: 12, cha: 10, hp: 10, maxHp: 10, tempHp: 0, speed: 30, hitDice: 1 });
    statistics.traits = { crafter: ["Smith's Tools", "Weaver's Tools", "Mason's Tools"] };
    const saved = await request(`/characters/${id}/statistics`, player, { ...statistics, expectedRevision: revision });
    assert.equal(saved.status, 200, saved.data.error);
  };
  const enter = async (request, gm, id) => {
    assert.ok((await request('/games/1/invitations', gm, { characterId: id })).status < 300);
    const { invitations } = (await request('/invitations', player)).data;
    assert.equal((await request(`/invitations/${invitations[0].id}/accept`, player, {})).status, 200);
  };
  const joinSession = async (request, gm, ids) => {
    assert.ok((await request('/games/1/sessions/start', gm, {})).status < 300);
    const { activeSession } = (await request('/games/1', gm)).data;
    for (const id of ids) assert.equal((await request(`/characters/${id}/session/join`, player, { sessionId: activeSession.id })).status, 200);
  };
  const rest = async (request, gm) => {
    const rested = await longRest(request, gm);
    assert.equal(rested.status, 200, rested.data.error);
  };
  const inventory = async (request, id) => (await request(`/characters/${id}/inventory`, player)).data.items;
  let admin, player, bucket;

  await run(current, rootId, async ({ db, request, login }) => {
    await db.run(() => { for (const [name, role] of [['szef', 'admin'], ['ania', 'player'], ['mg', 'gm']]) db.prepare('INSERT INTO users (username, name, password, role) VALUES (?, ?, ?, ?)').run(name, name, hashed, role); });
    admin = (await login('szef', password)).cookie; player = (await login('ania', password)).cookie;
    const gm = (await login('mg', password)).cookie;
    assert.equal((await request('/games', gm, { name: 'Kampania' })).data.id, 1);
    for (const [id, name] of [[1, 'Towarzysz'], [2, 'Rzemieślnik']]) {
      assert.equal((await request('/characters', player, { ...crafter, name })).data.id, id);
      await complete(request, id);
      await enter(request, gm, id);
    }
    const tools = (await request('/games/1/equipment', gm)).data.items.find(item => item.name === 'Narzędzia kowalskie');
    assert.ok((await request('/games/1/equipment/batch', gm, { characterIds: [2], items: [{ itemId: tools.id, quantity: 1 }], gold: 0 })).status < 300);
    await joinSession(request, gm, [1, 2]);
    await rest(request, gm);
    const { version } = (await request('/characters/2/choices', player)).data.crafting;
    assert.equal((await request('/characters/2/spell-resources', player, { kind: 'fast-craft', option: 'item:bucket', version })).status, 200);
    bucket = (await inventory(request, 2)).find(item => item.name === 'Wiadro').id;
    assert.equal((await request(`/characters/2/inventory/${bucket}/transfer`, player, { recipientId: 1, quantity: 1 })).status, 200);
    assert.equal((await request('/games/1/settings', gm, { rationsRequired: true })).status, 200);
  });

  // The same numbers, the same names, other records.
  let gm;
  await run(previous, rootId, async ({ request, login }) => {
    assert.equal((await request('/admin/characters/2/delete', admin, {})).status, 200);
    assert.equal((await request('/admin/players/3/delete', admin, {})).status, 200);
    const created = await request('/admin/players', admin, { username: 'mag', name: 'mg', password, role: 'gm' });
    assert.equal(created.status, 201, created.data.error);
    gm = (await login('mag', password)).cookie;
    const changed = await request('/account/password', gm, { currentPassword: password, newPassword: `${password}-nowe` });
    assert.equal(changed.status, 200, changed.data.error);
    gm = changed.cookie ?? gm;
    assert.equal((await request('/games', gm, { name: 'Kampania' })).data.id, 1);
    assert.equal((await request('/characters', player, crafter)).data.id, 2);
    await complete(request, 2);
  });

  await run(current, rootId, async ({ db, request }) => {
    // The new campaign starts with the default rules, not with the ones chosen for the deleted campaign.
    assert.deepEqual((await request('/games/1', gm)).data.settings, { rationsRequired: false });
    const { crafting } = (await request('/characters/2/choices', player)).data;
    assert.deepEqual([crafting.open, crafting.crafted], [false, null]);
    for (const id of [1, 2]) await enter(request, gm, id);
    await joinSession(request, gm, [1, 2]);
    await rest(request, gm);
    assert.ok((await inventory(request, 1)).some(item => item.id === bucket));
    assert.equal((await db.run(() => db.prepare('SELECT COUNT(*) AS n FROM characters').get())).n, 2);
  });

  // The rule of the new campaign survives another withdrawal.
  await run(previous, rootId, async ({ request }) => assert.equal((await request('/games/1', gm)).status, 200));
  await run(current, rootId, async ({ request }) => assert.deepEqual((await request('/games/1', gm)).data.settings, { rationsRequired: false }));
});

test('a rest in progress survives a withdrawal and can be finished once by either version', async () => {
  const rootId = `preview-rollback-rest-${Date.now()}`;
  const { root } = firestoreLayout(firestore, rootId);
  await root.create({ revision: 1, schemaVersion: 1 });
  const password = 'haslo-testowe-1', hashed = await hashPassword(password);
  const game = async (request, gm) => (await request('/games/1', gm)).data;
  let gm;
  const { rest, step } = await run(current, rootId, async ({ db, request, login }) => {
    await db.run(() => {
      db.prepare("INSERT INTO users (username, name, password, role) VALUES ('mg', 'mg', ?, 'gm')").run(hashed);
      db.exec(`INSERT INTO games (id, gm_id, name) VALUES (1, 1, 'Gra');
        INSERT INTO characters (id, user_id, name, class, level) VALUES (1, 1, 'Barbarzyńca', 'Barbarzyńca (Barbarian)', 5);
        INSERT INTO game_members (id, game_id, character_id, status) VALUES (1, 1, 1, 'accepted');
        INSERT INTO game_sessions (id, game_id, started_at) VALUES (1, 1, 1);
        INSERT INTO session_participants VALUES (1, 1, 1)`);
      saveResources(db, 1, { ...resourceState(db, 1), rageUses: 0 });
    });
    gm = (await login('mg', password)).cookie;
    const started = await request('/games/1/spell-rest', gm, { rest: 'start', kind: 'short' });
    assert.equal(started.status, 200, started.data.error);
    return { rest: started.data.restId, step: started.data.step };
  });
  await run(previous, rootId, async ({ request }) => assert.equal((await request('/games/1', gm)).status, 200));
  await run(current, rootId, async ({ request }) => assert.equal((await game(request, gm)).rest.id, rest));
  await run(previous, rootId, async ({ request }) => {
    const rested = await request('/games/1/spell-rest', gm, { rest: 'finish', restId: rest, step });
    assert.equal(rested.status, 200, rested.data.error);
  });
  await run(current, rootId, async ({ db, request }) => {
    assert.equal((await game(request, gm)).rest, null);
    assert.equal((await request('/games/1/spell-rest', gm, { rest: 'finish', restId: rest, step })).status, 409);
    assert.equal(await db.run(() => resourceState(db, 1).rageUses), 1);
  });
});

test('a battle waiting for the order of initiative goes on after a withdrawal, and automatic copies stay readable', async () => {
  const rootId = `preview-rollback-order-${Date.now()}`;
  const { root } = firestoreLayout(firestore, rootId);
  await root.create({ revision: 1, schemaVersion: 1 });
  const password = 'haslo-testowe-1', hashed = await hashPassword(password);
  const store = snapshotStore(firestore, rootId), copy = event => createSnapshots(firestore, { rootId }).session(event);
  let gm;
  const act = async (request, action, body = {}) => {
    const { battle } = (await request('/games/1/battle', gm)).data;
    const { status, data } = await request(`/games/1/battle/${action}`, gm, { sessionId: 1, version: battle?.version ?? 0, ...body });
    assert.equal(status, 200, data.error);
    return data.battle;
  };
  const fighters = [{ memberId: 1, initiative: 5 }, { memberId: 2, initiative: 20 }, { enemyId: 'srd521-goblin-boss', enemySource: 'srd', initiative: 10 }];
  await run(current, rootId, async ({ db, request, login }) => {
    await db.run(() => {
      db.prepare("INSERT INTO users (username, name, password, role) VALUES ('mg', 'mg', ?, 'gm')").run(hashed);
      db.exec(`INSERT INTO games (id, gm_id, name) VALUES (1, 1, 'Gra');
        INSERT INTO characters (id, user_id, name, class, level) VALUES (1, 1, 'Czujny', 'Łotrzyk (Rogue)', 5), (2, 1, 'Wolny', 'Bard', 5);
        INSERT INTO game_members (id, game_id, character_id, status) VALUES (1, 1, 1, 'accepted'), (2, 1, 2, 'accepted');
        INSERT INTO game_sessions (id, game_id, started_at) VALUES (1, 1, 1);
        INSERT INTO session_participants VALUES (1, 1, 1), (1, 2, 1)`);
      for (const id of [1, 2]) {
        const stats = emptyStatistics(); Object.assign(stats.values, { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10, hp: 10, maxHp: 10, ac: 12, speed: 30 });
        if (id === 1) stats.levelFeats = [{ level: 4, name: 'Alert' }];
        db.prepare('INSERT INTO character_statistics VALUES (?, ?)').run(id, JSON.stringify(stats));
      }
    });
    gm = (await login('mg', password)).cookie;
    assert.equal((await act(request, 'start', { fighters })).initiativeSwaps.length, 1);
    assert.equal(await copy('start'), true);
  });
  await run(previous, rootId, async ({ request }) => {
    // Since stage 4 the previous release asks about the swap as well.
    const waiting = (await request('/games/1/battle', gm)).data.battle;
    assert.equal(waiting.initiativeSwaps.length, 1);
    await act(request, 'act', { kind: 'initiative-swap', decision: 'decline', actorId: waiting.fighters.find(f => f.name === 'Czujny').id });
    const battle = await act(request, 'next');
    assert.deepEqual(battle.fighters.map(f => f.name), ['Wolny', 'Goblin Boss', 'Czujny']);
    assert.equal(battle.turn, 1);
  });
  await run(current, rootId, async ({ request }) => {
    // The battle that has moved on is not stopped again to settle the order.
    const battle = await act(request, 'next');
    assert.deepEqual([battle.turn, battle.initiativeSwaps, battle.initiativeTies], [2, undefined, undefined]);
    assert.equal(await copy('end'), true);
    const copies = await store.list();
    assert.deepEqual(copies.map(each => each.reason), ['session-end', 'session-start']);
    for (const each of copies) assert.equal(validateBackup(await store.read(each)).characters.length, 2);
    await act(request, 'end', { discardUnresolved: true });
  });
});

test('a withdrawal in the middle of a question about a reaction: the battle and the sheets open, and the GM can go on', async () => {
  const rootId = `preview-rollback-reaction-${Date.now()}`;
  const { root } = firestoreLayout(firestore, rootId);
  await root.create({ revision: 1, schemaVersion: 1 });
  const password = 'haslo-testowe-1', hashed = await hashPassword(password);
  let gm, player;
  const look = async (request, cookie = gm) => { const { status, data } = await request('/games/1/battle', cookie); assert.equal(status, 200, data.error); return data.battle; };
  const act = async (request, action, body = {}, cookie = gm) => {
    const { status, data } = await request(`/games/1/battle/${action}`, cookie, { sessionId: 1, version: (await look(request))?.version ?? 0, ...body });
    assert.equal(status, 200, data.error);
    return data.battle;
  };
  const sheets = async request => { for (const path of ['statistics', 'choices', 'inventory', 'spell-resources']) { const { status, data } = await request(`/characters/1/${path}`, player); assert.equal(status, 200, `${path}: ${data.error}`); } };
  await run(current, rootId, async ({ db, request, login }) => {
    await db.run(() => {
      for (const [name, role] of [['mg', 'gm'], ['ania', 'player']]) db.prepare('INSERT INTO users (username, name, password, role) VALUES (?, ?, ?, ?)').run(name, name, hashed, role);
      db.exec(`INSERT INTO games (id, gm_id, name) VALUES (1, 1, 'Gra');
        INSERT INTO characters (id, user_id, name, class, level) VALUES (1, 2, 'Ania', 'Czarodziej (Wizard)', 5);
        INSERT INTO game_members (id, game_id, character_id, status) VALUES (1, 1, 1, 'accepted');
        INSERT INTO game_sessions (id, game_id, started_at) VALUES (1, 1, 1);
        INSERT INTO session_participants VALUES (1, 1, 1)`);
      const stats = emptyStatistics();
      Object.assign(stats.values, { str: 10, dex: 14, con: 14, int: 18, wis: 10, cha: 10, hp: 30, maxHp: 30, tempHp: 0, speed: 30 });
      stats.spells.selections = { cantrips: [], book: ['shield', 'find-familiar'], prepared: ['shield', 'find-familiar'] };
      db.prepare('INSERT INTO character_statistics VALUES (1, ?)').run(JSON.stringify(stats));
    });
    gm = (await login('mg', password)).cookie; player = (await login('ania', password)).cookie;
    const { spellcasting } = (await request('/characters/1/spell-resources', player)).data;
    const called = await request('/characters/1/spell-resources', player, { kind: 'cast-outside-combat', version: spellcasting.resourceVersion, spellId: 'find-familiar', source: 'ritual', level: 1, confirmed: true, companion: { form: 'owl', spirit: 'Fey', name: 'Puszek' } });
    assert.equal(called.status, 200, called.data.error);
    const [owl] = called.data.spellcasting.companions;
    const battle = await act(request, 'start', { fighters: [{ memberId: 1, initiative: 10 }, { enemyId: 'srd521-goblin-boss', enemySource: 'srd', initiative: 20 }, { companionOf: 1, companionId: owl.id, initiativeRoll: 1 }] });
    const hero = battle.fighters.find(f => f.characterId);
    const asked = await act(request, 'act', { kind: 'attack', slot: 'action', targetId: hero.id, roll: 10, attackRange: 'melee', attack: { id: 'monster', name: 'Cios', bonus: hero.ac - 10, dice: 1, sides: 6, damageBonus: 2, type: 'obuchowe' } });
    assert.equal(asked.flow.questions.length, 1);
  });
  // Since stage 5 the previous release asks the same question, and the GM can close it.
  await run(previous, rootId, async ({ request }) => {
    await sheets(request);
    const waiting = await look(request);
    assert.equal(waiting.fighters.find(f => f.characterId).hp, 30);
    assert.equal(waiting.flow.questions.length, 1);
    await act(request, 'act', { kind: 'flow-skip', flowId: waiting.flow.id });
    const moved = await act(request, 'next');
    assert.equal(moved.turn, 1);
    await act(request, 'act', { kind: 'dodge' }, player);
  });
  // After a new deployment the question stays closed, and the familiar is still there.
  await run(current, rootId, async ({ request }) => {
    await sheets(request);
    const battle = await look(request);
    assert.equal(battle.flow, undefined);
    assert.equal(battle.fighters.find(f => f.characterId).action, 'Unik', 'what was done meanwhile stays');
    await act(request, 'next');
    await act(request, 'end', { discardUnresolved: true });
    assert.equal((await request('/characters/1/spell-resources', player)).data.spellcasting.companions.length, 1);
  });
});

test('a withdrawal during a scene outside a battle: the GM can close it, and the choices of stage 5 survive', async () => {
  const rootId = `preview-rollback-scene-${Date.now()}`;
  const { root } = firestoreLayout(firestore, rootId);
  await root.create({ revision: 1, schemaVersion: 1 });
  const password = 'haslo-testowe-1', hashed = await hashPassword(password), maneuvers = ['parry', 'riposte', 'trip-attack'];
  let gm, player;
  const ok = async (request, path, cookie, body) => { const { status, data } = await request(path, cookie, body); assert.equal(status, 200, `${path}: ${data.error}`); return data; };
  const look = async request => (await ok(request, '/games/1/battle', gm)).battle;
  // Saves the sheet as a player does: everything that was read, with one number changed.
  const save = async (request, id, str) => {
    const { statistics, revision } = await ok(request, `/characters/${id}/statistics`, player);
    return (await request(`/characters/${id}/statistics`, player, { ...statistics, values: { ...statistics.values, str }, expectedRevision: revision })).status;
  };
  await run(current, rootId, async ({ db, request, login }) => {
    await db.run(() => {
      for (const [name, role] of [['mg', 'gm'], ['ania', 'player']]) db.prepare('INSERT INTO users (username, name, password, role) VALUES (?, ?, ?, ?)').run(name, name, hashed, role);
      db.exec(`INSERT INTO games (id, gm_id, name) VALUES (1, 1, 'Gra');
        INSERT INTO characters (id, user_id, name, class, subclass, level) VALUES (1, 2, 'Ania', 'Wojownik (Fighter)', 'Battle Master', 5), (2, 2, 'Ola', 'Wojownik (Fighter)', 'Champion', 5);
        INSERT INTO game_members (id, game_id, character_id, status) VALUES (1, 1, 1, 'accepted');
        INSERT INTO game_sessions (id, game_id, started_at) VALUES (1, 1, 1);
        INSERT INTO session_participants VALUES (1, 1, 1)`);
      const stats = emptyStatistics();
      Object.assign(stats.values, { str: 16, dex: 14, con: 14, int: 10, wis: 10, cha: 10, hp: 30, maxHp: 30, tempHp: 0, speed: 30 });
      db.prepare('INSERT INTO character_statistics VALUES (2, ?)').run(JSON.stringify({ ...stats, levelFeats: [{ name: 'Sentinel', level: 4 }] }));
      stats.traits = { ...stats.traits, maneuvers };
      db.prepare('INSERT INTO character_statistics VALUES (1, ?)').run(JSON.stringify(stats));
    });
    gm = (await login('mg', password)).cookie; player = (await login('ania', password)).cookie;
    await ok(request, '/games/1/battle/start', gm, { sessionId: 1, version: 0, scene: true, fighters: [{ memberId: 1 }] });
    assert.equal((await look(request)).scene, true);
  });
  await run(previous, rootId, async ({ request }) => {
    // Since stage 5 the previous release knows the maneuvers and saves the sheet of a Battle Master.
    assert.equal(await save(request, 1, 17), 200);
    assert.equal(await save(request, 2, 17), 200);
    const battle = await look(request);
    await ok(request, '/games/1/battle/end', gm, { sessionId: 1, version: battle.version });
  });
  await run(current, rootId, async ({ request }) => {
    assert.equal((await look(request)).active, false);
    const sheet = async id => (await ok(request, `/characters/${id}/statistics`, player)).statistics;
    assert.deepEqual((await sheet(1)).traits.maneuvers, maneuvers);
    assert.deepEqual((await sheet(2)).levelFeats.map(feat => feat.name), ['Sentinel']);
    assert.equal(await save(request, 1, 17), 200);
  });
});

test('a version that knows one class neither loses nor changes the further classes of a character', async () => {
  const rootId = `preview-rollback-classes-${Date.now()}`;
  const { root } = firestoreLayout(firestore, rootId);
  await root.create({ revision: 1, schemaVersion: 1 });
  const password = 'haslo-testowe-1', hashed = await hashPassword(password);
  const first = { class: 'Wojownik (Fighter)', level: 3, subclass: 'Champion' };
  const wizard = { class: 'Czarodziej (Wizard)', level: 2, subclass: '', spells: { choices: {}, selections: { book: ['shield', 'sleep'], prepared: ['shield'] } } };
  const hero = { characterClass: first.class, level: 3, species: 'Ork (Orc)', background: 'Żołnierz (Soldier)', subclass: 'Champion' };
  const storedClass = db => db.run(() => JSON.parse(db.prepare('SELECT data FROM character_classes WHERE character_id = 1').get().data).classes);
  let gm, player, admin;

  await run(current, rootId, async ({ db, request, login }) => {
    await db.run(() => {
      for (const [name, role] of [['mg', 'gm'], ['ania', 'player'], ['szef', 'admin']]) db.prepare('INSERT INTO users (username, name, password, role) VALUES (?, ?, ?, ?)').run(name, name, hashed, role);
    });
    gm = (await login('mg', password)).cookie; player = (await login('ania', password)).cookie; admin = (await login('szef', password)).cookie;
    assert.equal((await request('/games', gm, { name: 'Kampania' })).data.id, 1);
    await db.run(() => {
      for (const id of [1, 2]) {
        db.prepare('INSERT INTO characters (id, user_id, name, class, level, species, background, subclass) VALUES (?, 2, ?, ?, 3, ?, ?, ?)').run(id, `Postać ${id}`, first.class, hero.species, hero.background, first.subclass);
        const stats = emptyStatistics();
        Object.assign(stats.values, { str: 16, dex: 14, con: 14, int: 14, wis: 10, cha: 10, hp: 40, maxHp: 40, tempHp: 0, speed: 30, hitDice: 5 });
        db.prepare('INSERT INTO character_statistics (character_id, data) VALUES (?, ?)').run(id, JSON.stringify(stats));
        db.prepare("INSERT INTO game_members (id, game_id, character_id, status) VALUES (?, 1, ?, 'accepted')").run(id, id);
        saveClasses(db, { ...characterById(db, id), classes: [first, wizard] });
      }
      db.exec('INSERT INTO game_sessions (id, game_id, started_at) VALUES (1, 1, 1); INSERT INTO session_participants VALUES (1, 1, 1)');
    });
    assert.equal(await db.run(() => characterById(db, 1).level), 5);
  });

  await run(unaware, rootId, async ({ request }) => {
    // An ordinary character of the first class, which can be used and changed.
    const listed = (await request('/characters', player)).data.characters.find(entry => entry.id === 1);
    assert.deepEqual([listed.class, listed.level, listed.subclass], [first.class, 3, 'Champion']);
    const sheet = (await request('/characters/1/statistics', player)).data;
    sheet.statistics.values.hp = 31;
    const saved = await request('/characters/1/statistics', player, { ...sheet.statistics, expectedRevision: sheet.revision });
    assert.equal(saved.status, 200, saved.data.error);
    const { spellcasting } = (await request('/characters/1/spell-resources', player)).data;
    const rush = await request('/characters/1/spell-resources', player, { kind: 'species-outside', ability: 'species-adrenaline', confirmed: true, version: spellcasting.resourceVersion });
    assert.equal(rush.status, 200, rush.data.error);
    const rested = await longRest(request, gm);
    assert.equal(rested.status, 200, rested.data.error);
    const edited = await request('/admin/characters/1/update', admin, { ...hero, userId: 2, name: 'Nowe imię', level: 4 });
    assert.equal(edited.status, 200, edited.data.error);
    // The number of the last character is used again after it is deleted.
    assert.equal((await request('/admin/characters/2/delete', admin, {})).status, 200);
    const created = await request('/characters', player, { ...hero, name: 'Następna', level: 1, subclass: '' });
    assert.deepEqual([created.status, created.data.id], [201, 2]);
  });

  await run(current, rootId, async ({ db, request }) => {
    const [kept, other] = await db.run(() => [characterById(db, 1), characterById(db, 2)]);
    // The level given by the previous version belongs to the first class.
    assert.deepEqual([kept.name, kept.level, kept.classes.map(entry => entry.level)], ['Nowe imię', 6, [4, 2]]);
    assert.deepEqual(await storedClass(db), [wizard]);
    assert.deepEqual([other.name, other.level, other.classes], ['Następna', 1, undefined]);
    assert.equal((await request('/characters', player)).data.characters.find(entry => entry.id === 1).level, 6);
    assert.equal((await request('/characters/1/statistics', player)).data.statistics.values.hp, 40);
  });
});

// Spells of the new version that still work when it is withdrawn: the previous one
// must show the sheet and the battle, go on and end them.
test('the previous version can carry on with a character changed into a beast and a called spirit', async () => {
  const rootId = `preview-rollback-effects-${Date.now()}`;
  const { root } = firestoreLayout(firestore, rootId);
  await root.create({ revision: 1, schemaVersion: 1 });
  const password = 'haslo-testowe-1', hashed = await hashPassword(password);
  const spells = { 1: ['summon-beast', 'polymorph'], 2: ['summon-beast', 'polymorph'] };
  let gm, player;
  const fine = ({ status, data }, what) => { assert.ok(status < 400, `${what}: ${status} ${data.error}`); return data; };
  const battle = async request => fine(await request('/games/1/battle', gm), 'walka').battle;
  const act = async (request, cookie, body, action = 'act') => { const { version, sessionId } = await battle(request); return fine(await request(`/games/1/battle/${action}`, cookie, { version, sessionId, ...body }), `${action} ${body.kind ?? ''}`).battle; };

  await run(current, rootId, async ({ db, request, login }) => {
    await db.run(() => { for (const [name, role] of [['mg', 'gm'], ['ania', 'player']]) db.prepare('INSERT INTO users (username, name, password, role) VALUES (?, ?, ?, ?)').run(name, name, hashed, role); });
    gm = (await login('mg', password)).cookie; player = (await login('ania', password)).cookie;
    fine(await request('/games', gm, { name: 'Kampania' }), 'kampania');
    await db.run(() => {
      for (const id of [1, 2]) {
        db.prepare("INSERT INTO characters (id, user_id, name, class, level, species, background, subclass) VALUES (?, 2, ?, 'Druid', 9, 'Ork (Orc)', 'Żołnierz (Soldier)', '')").run(id, `Postać ${id}`);
        const stats = emptyStatistics();
        Object.assign(stats.values, { str: 10, dex: 14, con: 14, int: 10, wis: 18, cha: 10, hp: 40, maxHp: 60, tempHp: 0, speed: 30, hitDice: 9 });
        Object.assign(stats.spells, { choices: { order: 'martial', elementalFury: 'strike' }, selections: { cantrips: [], prepared: spells[id] } });
        db.prepare('INSERT INTO character_statistics (character_id, data) VALUES (?, ?)').run(id, JSON.stringify(stats));
        db.prepare("INSERT INTO game_members (id, game_id, character_id, status) VALUES (?, 1, ?, 'accepted')").run(id, id);
      }
      db.exec('INSERT INTO game_sessions (id, game_id, started_at) VALUES (1, 1, 1); INSERT INTO session_participants VALUES (1, 1, 1), (1, 2, 1)');
    });
    fine(await request('/games/1/battle/start', gm, { sessionId: 1, version: 0, fighters: [{ memberId: 1, initiative: 20 }, { memberId: 2, initiative: 15 }, { enemyId: 'srd521-ogre', enemySource: 'srd', initiative: 5 }] }), 'start');
    const cast = { kind: 'cast', slot: 'action', source: 'slot', confirmed: true, targetIds: [] };
    await act(request, player, { ...cast, spellId: 'summon-beast', level: 3, form: 'land', name: 'Burza' });
    while ((await battle(request)).fighters[(await battle(request)).turn].name !== 'Postać 2') await act(request, gm, {}, 'next');
    const beast = (await battle(request)).fighters.find(f => f.name === 'Postać 2');
    const changed = await act(request, player, { ...cast, spellId: 'polymorph', level: 4, targetIds: [beast.id], effectChoice: 'brown-bear', willing: true });
    assert.equal(changed.fighters.find(f => f.name === 'Postać 2').form.name, 'Brown Bear');
  });

  await run(previous, rootId, async ({ request }) => {
    for (const id of [1, 2]) fine(await request(`/characters/${id}/spell-resources`, player), `karta ${id}`);
    for (const cookie of [gm, player]) fine(await request('/games/1/battle', cookie), 'widok walki');
    for (let turn = 0; turn < 4; turn++) await act(request, gm, {}, 'next');
    await act(request, gm, { discardUnresolved: true }, 'end');
    for (const id of [1, 2]) fine(await request(`/characters/${id}/spell-resources`, player), `karta ${id} po walce`);
    const rested = await longRest(request, gm);
    assert.equal(rested.status, 200, rested.data.error);
  });

  await run(current, rootId, async ({ request }) => {
    for (const id of [1, 2]) {
      const { spellcasting } = fine(await request(`/characters/${id}/spell-resources`, player), `karta ${id}`);
      assert.deepEqual([spellcasting.effectiveStats.hp, spellcasting.companions ?? [], spellcasting.activeEffects ?? []], [60, [], []]);
    }
  });
});

// Temporary Hit Points of Polymorph, when an earlier version changes them and does
// not know where they come from: the new version takes back only what is surely left
// of the pool of the spell.
for (const { name, fighting, points, left, source } of [
  { name: 'damage in a battle that goes on', fighting: true, points: [10], left: 0 },
  { name: 'nothing but a look at the sheet', fighting: false, points: [], left: 0 },
  { name: 'another pool won in a battle of that version', fighting: false, points: [22], left: 4, source: 'źródło nieustalone' },
]) test(`after a version that does not know the source, Polymorph takes only its own Temporary Hit Points: ${name}`, async () => {
  const rootId = `preview-rollback-pool-${Date.now()}`;
  const { root } = firestoreLayout(firestore, rootId);
  await root.create({ revision: 1, schemaVersion: 1 });
  const password = 'haslo-testowe-1', hashed = await hashPassword(password);
  let gm, player;
  const fine = ({ status, data }, what) => { assert.ok(status < 400, `${what}: ${status} ${data.error}`); return data; };
  const battle = async request => fine(await request('/games/1/battle', gm), 'walka').battle;
  const act = async (request, cookie, body, action = 'act') => { const { version, sessionId } = await battle(request); return fine(await request(`/games/1/battle/${action}`, cookie, { version, sessionId, ...body }), `${action} ${body.kind ?? ''}`).battle; };
  const start = async (request, first) => fine(await request('/games/1/battle/start', gm, { sessionId: 1, version: (await battle(request))?.version ?? 0, fighters: [{ memberId: first, initiative: 20 }, { memberId: 3 - first, initiative: 15 }, { enemyId: 'srd521-ogre', enemySource: 'srd', initiative: 5 }] }), 'start');
  const target = b => b.fighters.find(f => f.name === 'Postać 2');
  const sheet = async request => fine(await request('/characters/2/statistics', player), 'karta').statistics;
  const pool = ({ values, tempHpSource }) => [values.tempHp, tempHpSource?.name];

  await run(current, rootId, async ({ db, request, login }) => {
    await db.run(() => { for (const [login, role] of [['mg', 'gm'], ['ania', 'player']]) db.prepare('INSERT INTO users (username, name, password, role) VALUES (?, ?, ?, ?)').run(login, login, hashed, role); });
    gm = (await login('mg', password)).cookie; player = (await login('ania', password)).cookie;
    fine(await request('/games', gm, { name: 'Kampania' }), 'kampania');
    await db.run(() => {
      for (const id of [1, 2]) {
        db.prepare("INSERT INTO characters (id, user_id, name, class, level, species, background, subclass) VALUES (?, 2, ?, 'Druid', 9, 'Ork (Orc)', 'Żołnierz (Soldier)', '')").run(id, `Postać ${id}`);
        const stats = emptyStatistics();
        Object.assign(stats.values, { str: 10, dex: 14, con: 14, int: 10, wis: 18, cha: 10, hp: 60, maxHp: 60, tempHp: 0, speed: 30, hitDice: 9 });
        Object.assign(stats.spells, { choices: { order: 'martial', elementalFury: 'strike' }, selections: { cantrips: [], prepared: ['polymorph'] } });
        db.prepare('INSERT INTO character_statistics (character_id, data) VALUES (?, ?)').run(id, JSON.stringify(stats));
        db.prepare("INSERT INTO game_members (id, game_id, character_id, status) VALUES (?, 1, ?, 'accepted')").run(id, id);
      }
      db.exec('INSERT INTO game_sessions (id, game_id, started_at) VALUES (1, 1, 1); INSERT INTO session_participants VALUES (1, 1, 1), (1, 2, 1)');
    });
    await start(request, 1);
    const changed = await act(request, player, { kind: 'cast', slot: 'action', source: 'slot', confirmed: true, spellId: 'polymorph', level: 4, targetIds: [target(await battle(request)).id], effectChoice: 'brown-bear', willing: true });
    assert.deepEqual([target(changed).tempHp, target(changed).tempHpSource.name], [22, 'Polymorph']);
    if (!fighting) { await act(request, gm, { discardUnresolved: true }, 'end'); assert.deepEqual(pool(await sheet(request)), [22, 'Polymorph']); }
  });

  await run(unaware, rootId, async ({ request }) => {
    fine(await request('/characters/2/spell-resources', player), 'karta');
    if (!points.length) return;
    if (!fighting) await start(request, 2);
    for (const amount of points) await act(request, gm, { kind: 'resolve', targetId: target(await battle(request)).id, effect: 'damage', amount, damageType: 'ogień', note: 'Ogień' });
    if (fighting) { assert.equal(target(await battle(request)).tempHp, 12); return; }
    await act(request, player, { kind: 'adrenaline-rush', slot: 'bonus' });
    assert.equal(target(await battle(request)).tempHp, 4);
    await act(request, gm, { discardUnresolved: true }, 'end');
  });

  await run(current, rootId, async ({ request }) => {
    if (fighting) {
      const b = await battle(request);
      assert.deepEqual([target(b).tempHp, target(b).tempHpSource.name, target(b).form.name], [12, 'Polymorph', 'Brown Bear']);
      const ended = target(await act(request, player, { kind: 'end-concentration', actorId: b.fighters.find(f => f.name === 'Postać 1').id }));
      assert.deepEqual([ended.form, ended.tempHp], [null, 0]);
    } else {
      const { version } = fine(await request('/games/1', gm), 'kampania').longRest;
      fine(await request('/games/1/spell-rest', gm, { rest: 'time', seconds: 3600, version }), 'czas');
    }
    const saved = await sheet(request);
    assert.deepEqual([...pool(saved), saved.values.hp], [left, source, 60]);
  });
});
