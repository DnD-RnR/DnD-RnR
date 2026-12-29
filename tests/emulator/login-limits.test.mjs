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
  await instances[0].release(results.find(Boolean));
  const last = await instances[1].reserve(limits, now);
  assert.ok(last);
  assert.equal(await instances[1].reserve(limits, now), null);
  const later = now + 15 * 60 * 1000;
  const other = await instances[0].reserve([{ key: 'c', max: 1 }], later);
  assert.deepEqual((await attempts.get()).docs.map(doc => doc.id), ['c']);
  await instances[1].release(other);
  assert.equal((await attempts.get()).size, 0);
});

test('logins that finish after their window ended never free places in the next window', async () => {
  const attempts = firestoreLayout(firestore, `preview-window-${Date.now()}`).collection('login_attempts');
  const instances = [firestoreAttempts(firestore, attempts), firestoreAttempts(firestore, attempts)];
  const limits = [{ key: 'a', max: 5 }], now = Date.now(), end = now + 15 * 60 * 1000;
  const slow = await Promise.all(Array.from({ length: 5 }, (_, i) => instances[i % 2].reserve(limits, now)));
  // At the very end of the window the old places are released while new attempts arrive.
  const [fresh] = await Promise.all([
    Promise.all(Array.from({ length: 9 }, (_, i) => instances[i % 2].reserve(limits, end))),
    ...slow.map((reservation, i) => instances[(i + 1) % 2].release(reservation)),
  ]);
  assert.equal(fresh.filter(Boolean).length, 5);
  assert.deepEqual((await attempts.doc('a').get()).data(), { count: 5, until: end + 15 * 60 * 1000 });
  await Promise.all(fresh.filter(Boolean).map((reservation, i) => instances[i % 2].release(reservation)));
  assert.equal((await attempts.get()).size, 0);
});
