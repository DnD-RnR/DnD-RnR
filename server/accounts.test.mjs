import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hashPassword, openDatabase } from './db.mjs';
import { createApp } from './index.mjs';
import { exportRows, hydrate } from './firestore.mjs';
import { clientNetwork, loginLimits, memoryAttempts, networkOf } from './login-limits.mjs';

const hour = 60 * 60 * 1000, password = 'haslo-testowe-1', stored = await hashPassword(password);

async function table(run, options, prepare = () => {}) {
  const db = openDatabase(':memory:');
  for (const [id, username, role] of [[1, 'admin', 'admin'], [2, 'ania', 'player'], [3, 'olek', 'player']])
    db.prepare('INSERT INTO users (id, username, name, password, role) VALUES (?, ?, ?, ?, ?)').run(id, username, username, stored, role);
  prepare(db);
  const app = createApp(db, undefined, options);
  await new Promise(resolve => app.listen(0, '127.0.0.1', resolve));
  const request = async (path, cookie = '', body, headers = {}) => {
    const response = await fetch(`http://127.0.0.1:${app.address().port}/api${path}`, {
      headers: { Cookie: cookie, Origin: 'http://127.0.0.1:5173', ...(body && { 'Content-Type': 'application/json' }), ...headers }, ...(body && { method: 'POST', body: JSON.stringify(body) }) });
    return { status: response.status, data: await response.json(), cookie: response.headers.get('set-cookie') };
  };
  const login = (username, value = password, ip) => request('/login', '', { username, password: value }, ip && { 'X-Forwarded-For': ip });
  const signIn = async (...args) => { const result = await login(...args); assert.equal(result.status, 200, result.data.error); return result.cookie.split(';')[0]; };
  try { await run({ db, request, login, signIn }); }
  finally { app.closeAllConnections(); await new Promise(resolve => app.close(resolve)); db.close(); }
}

test('one person guessing does not block others behind the same proxy, and only a trusted proxy names the client', async () => {
  await table(async ({ login }) => {
    for (let i = 0; i < 10; i++) assert.equal((await login('ania', 'zle', '203.0.113.7')).status, 401);
    assert.equal((await login('ania', password, '203.0.113.7')).status, 429);
    assert.equal((await login('olek', password, '203.0.113.7')).status, 200);
    assert.equal((await login('ania', password, '198.51.100.4')).status, 200);
  }, { trustProxy: true });
  await table(async ({ login }) => {
    for (let i = 0; i < 10; i++) assert.equal((await login('ania', 'zle', `203.0.113.${i}`)).status, 401);
    assert.equal((await login('ania', password, '198.51.100.4')).status, 429);
  });
});

test('wider limits stop trying many accounts from one place and one account from many places', async () => {
  const attempts = memoryAttempts(), now = 1_000_000;
  for (let i = 0; i < 50; i++) assert.equal(await attempts.reserve(loginLimits(`konto${i}`, '203.0.113.7'), now), true);
  assert.equal(await attempts.reserve(loginLimits('inne', '203.0.113.7'), now), false);
  assert.equal(await attempts.reserve(loginLimits('inne', '203.0.113.8'), now), true);
  for (let i = 0; i < 100; i++) assert.equal(await attempts.reserve(loginLimits('ania', `10.0.${i}.1`), now), true);
  assert.equal(await attempts.reserve(loginLimits('ania', '10.1.0.1'), now), false);
  assert.equal(await attempts.reserve(loginLimits('ania', '10.1.0.1'), now + 15 * 60 * 1000), true);
});

test('addresses are grouped by household and never taken from an untrusted header', () => {
  assert.equal(networkOf('::ffff:192.0.2.1'), '192.0.2.1');
  assert.equal(networkOf('2001:DB8:0:1:a:b:c:d'), networkOf('2001:db8:0:1::5'));
  assert.notEqual(networkOf('2001:db8:0:1::5'), networkOf('2001:db8:0:2::5'));
  assert.equal(networkOf('::1'), '0:0:0:0::/64');
  for (const value of [undefined, '', 'x', '1.2.3', '1.2.3.4, 5.6.7.8']) assert.equal(networkOf(value), 'unknown');
  const req = { headers: { 'x-forwarded-for': '203.0.113.7, 10.0.0.1' }, socket: { remoteAddress: '127.0.0.1' } };
  assert.deepEqual([clientNetwork(req, true), clientNetwork(req, false)], ['203.0.113.7', '127.0.0.1']);
});

test('a slow password check does not hold up the shared database queue', async () => {
  let active = 0, longest = 0;
  await table(async ({ login }) => {
    const started = performance.now();
    assert.equal((await login('ania')).status, 200);
    // The queue may only be held for queries, not for the whole request.
    assert.ok(longest < (performance.now() - started) / 2, `${longest} ms`);
    assert.equal(active, 0);
  }, undefined, db => {
    db.run = async work => { active++; const from = performance.now(); try { return await work(); } finally { active--; longest = Math.max(longest, performance.now() - from); } };
  });
});

test('a password reset during login wins over the login', async () => {
  let runs = 0;
  await table(async ({ db, login }) => {
    const result = await login('ania');
    assert.deepEqual([result.status, result.cookie], [401, null]);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM sessions').get().n, 0);
  }, undefined, db => { db.run = async work => { if (++runs === 2) db.prepare('UPDATE users SET password = ? WHERE id = 2').run('inny:skrot'); return work(); }; });
});

test('changing a password needs the current one, signs out other devices and rotates the session', () => table(async ({ db, request, login, signIn }) => {
  const phone = await signIn('ania'), laptop = await signIn('ania'), other = await signIn('olek');
  const change = (currentPassword, newPassword, cookie = laptop) => request('/account/password', cookie, { currentPassword, newPassword });
  assert.equal((await change(password, 'nowe-haslo-123', '')).status, 401);
  for (const [current, next] of [[password, 'za-krotkie'.slice(0, 9)], [password, 'x'.repeat(129)], [password, password], [password, 7], [undefined, 'nowe-haslo-123'], ['zle-haslo', 'nowe-haslo-123']])
    assert.equal((await change(current, next)).status, 400);
  assert.equal((await request('/me', phone)).status, 200);
  const changed = await change(password, 'nowe-haslo-123');
  assert.equal(changed.status, 200);
  assert.deepEqual(changed.data, { user: { id: 2, username: 'ania', name: 'ania', role: 'player' } });
  for (const cookie of [phone, laptop]) assert.equal((await request('/me', cookie)).status, 401);
  for (const cookie of [changed.cookie.split(';')[0], other]) assert.equal((await request('/me', cookie)).status, 200);
  assert.equal((await login('ania')).status, 401);
  assert.equal((await login('ania', 'nowe-haslo-123')).status, 200);
  assert.equal(db.prepare('SELECT password FROM users WHERE id = 3').get().password, stored);
}));

test('guessing the current password in an open session is limited', () => table(async ({ request, signIn }) => {
  const cookie = await signIn('ania');
  const change = currentPassword => request('/account/password', cookie, { currentPassword, newPassword: 'nowe-haslo-123' });
  for (let i = 0; i < 10; i++) assert.equal((await change('zle-haslo')).status, 400);
  assert.equal((await change(password)).status, 429);
}));

test('a password set by an administrator must be replaced before the account is used', () => table(async ({ db, request, login, signIn }) => {
  const admin = await signIn('admin'), old = await signIn('ania');
  const update = value => request('/admin/players/2/update', admin, { username: 'ania', name: 'Ania', password: value });
  assert.equal((await update('123456789')).status, 400);
  assert.equal((await update('')).status, 200);
  assert.equal((await request('/characters', old)).status, 200);
  assert.equal((await update('od-administratora')).status, 200);
  assert.equal((await request('/me', old)).status, 401);
  const first = await login('ania', 'od-administratora'), cookie = first.cookie.split(';')[0];
  assert.equal(first.data.user.mustChangePassword, true);
  assert.equal((await request('/me', cookie)).data.user.mustChangePassword, true);
  for (const path of ['/characters', '/games', '/sync/events', '/monsters/srd']) assert.equal((await request(path, cookie)).status, 403, path);
  const changed = await request('/account/password', cookie, { currentPassword: 'od-administratora', newPassword: 'moje-wlasne-haslo' });
  assert.equal(changed.data.user.mustChangePassword, undefined);
  assert.equal((await request('/characters', changed.cookie.split(';')[0])).status, 200);
  assert.equal((await request('/admin/players', admin, { username: 'nowy', name: 'Nowy', password: 'od-administratora' })).status, 201);
  assert.equal((await login('nowy', 'od-administratora')).data.user.mustChangePassword, true);
  // Accounts from before this change have no such mark.
  assert.equal(db.prepare('SELECT must_change_password AS mark FROM users WHERE id = 3').get().mark, null);
}));

test('an account can sign out its other devices only', () => table(async ({ request, signIn }) => {
  const phone = await signIn('ania'), laptop = await signIn('ania'), other = await signIn('olek');
  assert.deepEqual((await request('/account/logout-others', laptop, {})).data, { loggedOut: 1 });
  assert.deepEqual(await Promise.all([phone, laptop, other].map(async cookie => (await request('/me', cookie)).status)), [401, 200, 200]);
}));

test('activity extends a session at most hourly and never past a day', t => table(async ({ db, request, signIn }) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_800_000_000_000 });
  const cookie = await signIn('ania'), start = Date.now();
  const expires = () => (db.prepare('SELECT expires FROM sessions').get().expires - start) / hour;
  const after = async hours => { t.mock.timers.setTime(start + hours * hour); return request('/me', cookie); };
  assert.equal(expires(), 8);
  assert.equal((await after(0.9)).cookie, null);
  assert.match((await after(1)).cookie, /^session=[0-9a-f]{64}; HttpOnly; SameSite=Strict; Path=\/; Max-Age=28800$/);
  assert.equal(expires(), 9);
  for (const [at, until] of [[8.5, 16.5], [16, 24], [23.9, 24]]) { assert.equal((await after(at)).status, 200); assert.equal(expires(), until); }
  assert.equal((await after(24)).status, 401);
}));

test('sessions and accounts saved before this change stay valid and keep their stored form', () => {
  const db = openDatabase(':memory:');
  const session = { token: 'x', user_id: 1, expires: 5 }, user = { id: 1, username: 'ania', name: 'Ania', password: stored, role: 'player' };
  try {
    const opened = hydrate({ ...exportRows(db), users: [user], sessions: [session] });
    try { assert.deepEqual([exportRows(opened).users, exportRows(opened).sessions], [[user], [session]]); } finally { opened.close(); }
  } finally { db.close(); }
});
