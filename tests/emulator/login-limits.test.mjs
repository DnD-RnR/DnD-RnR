import test, { after } from 'node:test';
import assert from 'node:assert/strict';

process.env.FIREBASE_PROJECT_ID = 'demo-dnd-rnr';
delete process.env.GOOGLE_APPLICATION_CREDENTIALS;
delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
const { connectFirestore, firestoreLayout } = await import('../../server/firestore.mjs');
const { requireEmulator } = await import('../../server/firestore-target.mjs');
const { firestoreAttempts } = await import('../../server/login-limits.mjs');

requireEmulator();
const firestore = connectFirestore();
after(() => firestore.terminate());

test('login attempts are shared by all instances, exact under parallel use and cleared after expiry', async () => {
  const { collection } = firestoreLayout(firestore, `preview-limits-${Date.now()}`);
  const attempts = collection('login_attempts');
  const instances = [firestoreAttempts(firestore, attempts), firestoreAttempts(firestore, attempts)];
  const limits = [{ key: 'a', max: 5 }, { key: 'b', max: 50 }], now = Date.now();
  const results = await Promise.all(Array.from({ length: 8 }, (_, index) => instances[index % 2].reserve(limits, now)));
  assert.equal(results.filter(Boolean).length, 5);
  assert.equal((await attempts.doc('b').get()).data().count, 5);
  await instances[0].release(limits, now);
  assert.equal(await instances[1].reserve(limits, now), true);
  assert.equal(await instances[1].reserve(limits, now), false);
  const later = now + 15 * 60 * 1000;
  assert.equal(await instances[0].reserve([{ key: 'c', max: 1 }], later), true);
  assert.deepEqual((await attempts.get()).docs.map(doc => doc.id), ['c']);
  await instances[1].release([{ key: 'c', max: 1 }], later);
  assert.equal((await attempts.get()).size, 0);
});
