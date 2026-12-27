import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';

// Runs the deployed entry point against the emulator with a throwaway key.
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
process.env.FIREBASE_PROJECT_ID = 'demo-dnd-rnr';
process.env.FIREBASE_SERVICE_ACCOUNT_JSON = JSON.stringify({ project_id: 'demo-dnd-rnr', client_email: 'test@demo-dnd-rnr.iam.gserviceaccount.com', private_key: privateKey });
process.env.VERCEL_ENV = 'preview';
delete process.env.FIRESTORE_PREVIEW_ROOT;
const { requireEmulator } = await import('../../server/firestore-target.mjs');
requireEmulator();
const { connectFirestore, firestoreLayout } = await import('../../server/firestore.mjs');
const { default: handler } = await import('../../api/index.mjs');

async function health() {
  const response = { headers: {}, setHeader(name, value) { this.headers[name] = value; }, end(body) { this.body = JSON.parse(body); } };
  await handler({ method: 'GET', url: '/api/health', query: {}, headers: { host: 'preview.example' } }, response);
  return response;
}

test('a preview deployment never opens the main data root', async t => {
  t.mock.method(console, 'error', () => {});
  const firestore = connectFirestore({ hosted: true });
  t.after(() => firestore.terminate());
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
  assert.ok((await preview.get()).get('revision') > 1);
  assert.deepEqual((await main.get()).data(), before);
});
