import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { requireEmulator, resolveDeployment, resolveFirestoreTarget } from './firestore-target.mjs';

const cloud = { FIREBASE_PROJECT_ID: 'example-live' };
const local = { FIREBASE_PROJECT_ID: 'demo-dnd-rnr', FIRESTORE_EMULATOR_HOST: '127.0.0.1:8085' };

test('a cloud project is refused unless it is named on the command line', () => {
  assert.throws(() => resolveFirestoreTarget({ env: cloud, argv: [] }), /Zablokowano/);
  assert.throws(() => resolveFirestoreTarget({ env: cloud, argv: ['--production'] }), /Zablokowano/);
  assert.throws(() => resolveFirestoreTarget({ env: cloud, argv: ['--production=other'] }), /Zablokowano/);
  assert.equal(resolveFirestoreTarget({ env: cloud, argv: ['--production=example-live'] }).mode, 'cloud');
});

test('an environment variable cannot unlock the cloud project', () => {
  assert.throws(() => resolveFirestoreTarget({ env: { ...cloud, npm_config_production: 'example-live', PRODUCTION: 'example-live' }, argv: [] }), /Zablokowano/);
});

test('only a recognised Vercel environment may connect', () => {
  const production = { ...cloud, VERCEL_ENV: 'production' };
  const preview = { ...cloud, VERCEL_ENV: 'preview', FIRESTORE_PREVIEW_ROOT: 'preview-team' };
  assert.deepEqual(resolveDeployment(production), { preview: false, rootId: 'main' });
  assert.deepEqual(resolveDeployment(preview), { preview: true, rootId: 'preview-team' });
  for (const env of [production, preview]) assert.deepEqual(resolveFirestoreTarget({ hosted: true, env, argv: [] }), { mode: 'cloud', projectId: 'example-live' });
  for (const VERCEL_ENV of [undefined, '', 'development', 'staging', 'Production', 'production ']) {
    const env = { ...preview, VERCEL_ENV };
    assert.throws(() => resolveDeployment(env), /Unknown deployment/);
    assert.throws(() => resolveFirestoreTarget({ hosted: true, env, argv: ['--production=example-live'] }), /Unknown deployment/);
  }
  for (const FIRESTORE_PREVIEW_ROOT of [undefined, '', 'main', 'restore-copy', 'preview-', 'preview-a/b']) {
    assert.throws(() => resolveDeployment({ ...preview, FIRESTORE_PREVIEW_ROOT }), /preview root/);
  }
  assert.throws(() => resolveFirestoreTarget({ hosted: true, env: {}, argv: [] }), /FIREBASE_PROJECT_ID/);
});

test('the emulator accepts only local addresses and demo projects', () => {
  assert.equal(requireEmulator({ env: local, argv: [] }).mode, 'emulator');
  assert.throws(() => resolveFirestoreTarget({ env: { ...local, FIREBASE_PROJECT_ID: 'example-live' }, argv: ['--production=example-live'] }), /demo-/);
  assert.throws(() => resolveFirestoreTarget({ env: { ...local, FIRESTORE_EMULATOR_HOST: '10.0.0.5:8085' }, argv: [] }), /tym komputerze/);
  assert.throws(() => resolveFirestoreTarget({ env: { FIREBASE_PROJECT_ID: 'demo-dnd-rnr' }, argv: [] }), /emulatora/);
  assert.throws(() => requireEmulator({ env: cloud, argv: ['--production=example-live'] }), /wyłącznie na emulatorze/);
});

test('scripts reach Firestore only through the guarded connection', () => {
  for (const directory of ['../scripts/', '../scripts/local/', '../scripts/ops/']) {
    for (const file of readdirSync(new URL(directory, import.meta.url)).filter(name => name.endsWith('.mjs'))) {
      const source = readFileSync(new URL(directory + file, import.meta.url), 'utf8');
      if (/firebase-admin/.test(source)) assert.match(source, /resolveFirestoreTarget\(/, file);
      assert.doesNotMatch(source, /hosted:/, file);
    }
  }
});
