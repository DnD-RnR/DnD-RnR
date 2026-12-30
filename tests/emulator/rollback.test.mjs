import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { unpackRelease } from './old-release.mjs';

// Withdrawing a deployment runs the previous code on data written by the new
// one. This uses the real code of the previous release: the last commit deployed
// to production. Change it after each production deployment.
const previousRelease = 'cfd7e4b9da63dae30863fdbc06b1fa9936973561';
process.env.FIREBASE_PROJECT_ID = 'demo-dnd-rnr';
delete process.env.GOOGLE_APPLICATION_CREDENTIALS;
delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
const { connectFirestore, openFirestoreDatabase, firestoreLayout } = await import('../../server/firestore.mjs');
const { requireEmulator } = await import('../../server/firestore-target.mjs');
const { createApp } = await import('../../server/index.mjs');
const { hashPassword } = await import('../../server/db.mjs');
const { resourceState, saveResources } = await import('../../server/spell-resources.mjs');
const { emptyStatistics } = await import('../../server/statistics.mjs');

requireEmulator();
const firestore = connectFirestore();
const release = unpackRelease(previousRelease, 'rollback');
after(async () => { release.remove(); await firestore.terminate(); });
const previous = { ...await release.load('server/firestore.mjs'), ...await release.load('server/index.mjs') };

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
    // The previous version knows no masteries of this class, so it refuses to save
    // these choices instead of dropping them.
    const { choices } = (await request('/characters/1/choices', cookie)).data;
    assert.deepEqual(choices.weaponMastery, masteries);
    assert.equal((await request('/characters/1/choices', cookie, choices)).status, 400);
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
