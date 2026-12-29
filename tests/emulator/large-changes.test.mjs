import test, { after } from 'node:test';
import assert from 'node:assert/strict';

process.env.FIREBASE_PROJECT_ID = 'demo-dnd-rnr';
delete process.env.GOOGLE_APPLICATION_CREDENTIALS;
delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
const { connectFirestore, firestoreLayout, openFirestoreDatabase } = await import('../../server/firestore.mjs');
const { requireEmulator } = await import('../../server/firestore-target.mjs');

requireEmulator();
const firestore = connectFirestore(), rootId = 'preview-large-changes';
after(() => firestore.terminate());

test('deleting an account with over a thousand records is complete, and an oversized change saves nothing', async () => {
  const { root, collection } = firestoreLayout(firestore, rootId);
  await firestore.recursiveDelete(root);
  await root.create({ revision: 1, schemaVersion: 1 });
  const db = await openFirestoreDatabase(firestore, rootId);
  const count = async table => (await collection(table).count().get()).data().count;
  try {
    await db.run(() => {
      db.exec("INSERT INTO users (id, username, name, password, role) VALUES (1, 'owner', 'Owner', 'unused', 'player'), (2, 'other', 'Other', 'unused', 'player')");
      for (let id = 1; id <= 40; id++) {
        db.prepare("INSERT INTO characters (id, user_id, name, class) VALUES (?, ?, 'Hero', 'Bard')").run(id, id === 40 ? 2 : 1);
        for (let item = 0; item < 30; item++) db.prepare("INSERT INTO character_items (character_id, name, quantity, slot) VALUES (?, 'Lina', 1, 'backpack')").run(id);
      }
    });
    assert.equal(await count('character_items'), 1200);
    await db.run(() => { db.exec('DELETE FROM characters WHERE user_id = 1; DELETE FROM users WHERE id = 1'); });
    assert.deepEqual([await count('users'), await count('characters'), await count('character_items')], [1, 1, 30]);
    const revision = (await root.get()).get('revision');
    await assert.rejects(db.run(() => {
      for (let id = 100; id < 200; id++) db.prepare("INSERT INTO characters (id, user_id, name, class) VALUES (?, 2, ?, 'Bard')").run(id, 'x'.repeat(90 * 1000));
    }), /Niczego nie zapisano/);
    assert.equal((await root.get()).get('revision'), revision);
    assert.equal(await db.run(() => db.prepare('SELECT COUNT(*) AS n FROM characters').get().n), 1);
  } finally { db.close(); await firestore.recursiveDelete(root); }
});
