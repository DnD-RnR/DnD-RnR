// Complete local application on the Firestore emulator with synthetic data.
// Start it through "npm run local"; .env is deliberately not read here.
process.env.FIREBASE_PROJECT_ID = 'demo-dnd-rnr';
delete process.env.FIRESTORE_DATABASE_ID;
delete process.env.GOOGLE_APPLICATION_CREDENTIALS;
delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;

const { readFile } = await import('node:fs/promises');
const { build, createServer, preview } = await import('vite');
const { connectFirestore } = await import('../../server/firestore.mjs');
const { requireEmulator } = await import('../../server/firestore-target.mjs');
const { createSnapshots } = await import('../../server/snapshots.mjs');
const { createApp } = await import('../../server/index.mjs');
const { seedEmulator, localUsers, localPassword } = await import('./seed.mjs');

requireEmulator();
const apiPort = Number(process.env.LOCAL_API_PORT || 3001);
const webPort = Number(process.env.LOCAL_WEB_PORT || 5173);
const origin = `http://127.0.0.1:${webPort}`;
const firestore = connectFirestore();
const db = await seedEmulator(firestore);
await new Promise((resolve, reject) => createApp(db, origin, { snapshots: createSnapshots(firestore) }).listen(apiPort, '127.0.0.1', resolve).on('error', reject));
const address = { host: '127.0.0.1', port: webPort, strictPort: true, proxy: { '/api': `http://127.0.0.1:${apiPort}` } };
if (process.env.LOCAL_BUILT === '1') {
  // The built application with the response headers that Vercel sends.
  const { headers: [{ headers }] } = JSON.parse(await readFile('vercel.json', 'utf8'));
  const outDir = `node_modules/.cache/dnd-rnr-${webPort}`;
  await build({ logLevel: 'warn', build: { outDir, emptyOutDir: true, chunkSizeWarningLimit: 5000 } });
  await preview({ build: { outDir }, preview: { ...address, headers: Object.fromEntries(headers.map(({ key, value }) => [key, value])) } });
} else await (await createServer({ server: address })).listen();
console.log(`\nAplikacja (emulator, dane testowe): ${origin}`);
console.log(`Konta: ${localUsers.map(user => user.username).join(', ')} · hasło: ${localPassword}\n`);
