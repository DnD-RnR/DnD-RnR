import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Withdrawing a deployment runs the previous code on data written by the new
// one. This uses that real code, from the last commit deployed before stage 2.
const previousRelease = '40ec3aac80618bb56f7cc7f707071d7cce9cbee4';
process.env.FIREBASE_PROJECT_ID = 'demo-dnd-rnr';
delete process.env.GOOGLE_APPLICATION_CREDENTIALS;
delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
const { connectFirestore, openFirestoreDatabase, firestoreLayout } = await import('../../server/firestore.mjs');
const { requireEmulator } = await import('../../server/firestore-target.mjs');
const { createApp } = await import('../../server/index.mjs');
const { hashPassword } = await import('../../server/db.mjs');

requireEmulator();
const firestore = connectFirestore();
const repository = fileURLToPath(new URL('../../', import.meta.url));
// Inside node_modules, so the old code finds the installed packages.
const folder = fileURLToPath(new URL('../../node_modules/.cache/previous-release/', import.meta.url));
rmSync(folder, { recursive: true, force: true });
mkdirSync(folder, { recursive: true });
after(async () => { rmSync(folder, { recursive: true, force: true }); await firestore.terminate(); });
execFileSync('tar', ['-xf', '-'], { cwd: folder, input: execFileSync('git', ['archive', '--format=tar', previousRelease, 'server', 'shared', 'package.json'], { cwd: repository, maxBuffer: 1e8 }) });
const previous = {
  ...await import(pathToFileURL(`${folder}server/firestore.mjs`)),
  ...await import(pathToFileURL(`${folder}server/index.mjs`)),
};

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
    assert.equal((await login('nowa', temporary)).status, 200);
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
    assert.equal((await login('zresetowana', 'nowsze-haslo-1')).status, 200);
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
