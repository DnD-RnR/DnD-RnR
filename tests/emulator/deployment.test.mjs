import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { createServer } from 'node:http';

// Runs the deployed entry point against the emulator with a throwaway key.
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
process.env.FIREBASE_PROJECT_ID = 'demo-dnd-rnr';
process.env.FIREBASE_SERVICE_ACCOUNT_JSON = JSON.stringify({ project_id: 'demo-dnd-rnr', client_email: 'test@demo-dnd-rnr.iam.gserviceaccount.com', private_key: privateKey });
process.env.VERCEL_ENV = 'preview';
delete process.env.FIRESTORE_PREVIEW_ROOT;
const { requireEmulator } = await import('../../server/firestore-target.mjs');
requireEmulator();
const { connectFirestore, firestoreLayout } = await import('../../server/firestore.mjs');
const { default: previewHandler } = await import('../../api/index.mjs');

const firestore = connectFirestore();
after(() => firestore.terminate());

async function health(handler = previewHandler) {
  const response = { headers: {}, setHeader(name, value) { this.headers[name] = value; }, end(body) { this.body = JSON.parse(body); } };
  await handler({ method: 'GET', url: '/api/health', query: {}, headers: { host: 'preview.example' } }, response);
  return response;
}

// Any other address opens the application and with it the database.
async function open(handler = previewHandler) {
  const server = createServer(handler);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try { return (await fetch(`http://127.0.0.1:${server.address().port}/api/me`)).status; }
  finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
}

test('a preview deployment never opens the main data root', async t => {
  t.mock.method(console, 'error', () => {});
  const main = firestoreLayout(firestore).root;
  const before = (await main.get()).data();
  assert.equal((await health()).statusCode, 503);
  process.env.FIRESTORE_PREVIEW_ROOT = 'main';
  assert.equal((await health()).statusCode, 503);
  process.env.FIRESTORE_PREVIEW_ROOT = 'preview-deployment-test';
  const preview = firestoreLayout(firestore, 'preview-deployment-test').root;
  await preview.create({ revision: 1, schemaVersion: 1 });
  const ready = await health();
  assert.equal(ready.statusCode, 200);
  assert.deepEqual(ready.body, { ok: true, database: 'ready' });
  // The check reads one document. Opening the application would write to the database.
  assert.equal((await preview.get()).get('revision'), 1);
  assert.equal(await open(), 401);
  assert.ok((await preview.get()).get('revision') > 1);
  assert.deepEqual((await main.get()).data(), before);

  // A database that stops working later is noticed, and so is its return.
  const meta = (await preview.get()).data(), now = Date.now();
  t.mock.timers.enable({ apis: ['Date'], now });
  try {
    await preview.update({ schemaVersion: 99 });
    assert.equal((await health()).statusCode, 200);
    t.mock.timers.setTime(now + 20_000);
    assert.equal((await health()).statusCode, 503);
    await preview.set(meta);
    assert.equal((await health()).statusCode, 200);
  } finally { t.mock.timers.reset(); }
});

test('an unknown Vercel environment is refused and production opens main', async t => {
  t.mock.method(console, 'error', () => {});
  const { root } = firestoreLayout(firestore);
  if (!(await root.get()).exists) await root.create({ revision: 1, schemaVersion: 1 });
  const before = (await root.get()).data();
  process.env.FIRESTORE_PREVIEW_ROOT = 'preview-deployment-test';
  // A separate module instance, because a warm instance keeps its connection.
  const { default: handler } = await import('../../api/index.mjs?unknown-environment');
  for (const environment of [undefined, '', 'development', 'staging']) {
    if (environment === undefined) delete process.env.VERCEL_ENV; else process.env.VERCEL_ENV = environment;
    const refused = await health(handler);
    assert.equal(refused.statusCode, 503);
    assert.equal(await open(handler), 503);
    assert.deepEqual(refused.body, { error: 'API jest chwilowo niedostępne.' });
  }
  assert.deepEqual((await root.get()).data(), before);
  process.env.VERCEL_ENV = 'production';
  assert.equal((await health(handler)).statusCode, 200);
  assert.equal(await open(handler), 401);
});
