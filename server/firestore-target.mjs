// Decides which Firestore a process may use. Everything outside the deployed
// API must use the emulator or name the cloud project on the command line, so
// a forgotten .env file cannot point a script or a test at live data.
export function resolveFirestoreTarget({ hosted = false, env = process.env, argv = process.argv } = {}) {
  const projectId = env.FIREBASE_PROJECT_ID;
  if (!projectId) throw new Error('Set FIREBASE_PROJECT_ID and Google server credentials. Local database fallback is disabled.');
  if (hosted) return { mode: 'cloud', projectId };
  const emulator = env.FIRESTORE_EMULATOR_HOST;
  if (emulator) {
    if (!/^(127\.0\.0\.1|localhost|\[::1\]):\d+$/.test(emulator)) throw new Error('Emulator Firestore musi działać na tym komputerze.');
    if (!projectId.startsWith('demo-')) throw new Error('Z emulatorem używaj wyłącznie projektu o nazwie „demo-…”.');
    return { mode: 'emulator', projectId };
  }
  if (projectId.startsWith('demo-')) throw new Error('Projekt „demo-…” wymaga emulatora. Uruchom: npm run local');
  if (!argv.includes(`--production=${projectId}`)) {
    throw new Error(`Zablokowano połączenie z chmurową bazą „${projectId}”. Do pracy lokalnej użyj: npm run local. `
      + `Jeśli świadomie chcesz użyć prawdziwych danych, dodaj argument --production=${projectId}`);
  }
  return { mode: 'cloud', projectId };
}

export function requireEmulator(options) {
  const target = resolveFirestoreTarget(options);
  if (target.mode !== 'emulator') throw new Error('Ta operacja jest dozwolona wyłącznie na emulatorze Firestore.');
  return target;
}
