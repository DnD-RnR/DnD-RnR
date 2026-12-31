import { createApp } from '../server/index.mjs';
import { connectFirestore, firestoreLayout, openFirestoreDatabase } from '../server/firestore.mjs';
import { resolveDeployment } from '../server/firestore-target.mjs';
import { invokeRequestListener } from '../server/request-listener.mjs';
import { createSnapshots } from '../server/snapshots.mjs';
import { logError } from '../server/log.mjs';

// Reuse the Firestore-backed application within a warm Vercel Function instance.
let listenerPromise;

// Reads one document and never opens the application, which would load the whole
// database after every cold start. Repeated checks share a read, because the
// address is public.
const checkEveryMs = 15_000;
let checkedAt = -Infinity, checking;
async function readMetadata() {
  const { rootId } = resolveDeployment();
  const metadata = await firestoreLayout(connectFirestore({ hosted: true }), rootId).root.get();
  if (!metadata.exists || metadata.get('schemaVersion') !== 1) throw new Error('Firestore metadata is missing or has an unknown version.');
  checkedAt = Date.now();
}
function checkDatabase() {
  if (Date.now() - checkedAt < checkEveryMs) return;
  return checking ??= readMetadata().finally(() => { checking = undefined; });
}

function json(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

export default async function handler(req, res) {
  // The rewrite passes the original API path as a query parameter.
  const suppliedPath = req.query?.apiPath;
  const route = Array.isArray(suppliedPath) ? suppliedPath.join('/') : suppliedPath;
  if (typeof route === 'string' && route && !route.includes('?') && !route.includes('#')) {
    req.url = '/api/' + route.replace(/^\/+/, '');
  }

  // Readiness checks verify that Firestore is configured and accessible.
  // No database content or credentials are included in the response.
  const isHealth = req.method === 'GET' &&
    URL.parse(req.url, 'http://localhost')?.pathname === '/api/health';

  try {
    if (isHealth) {
      await checkDatabase();
      return json(res, 200, { ok: true, database: 'ready' });
    }
    if (!listenerPromise) {
      const { preview, rootId } = resolveDeployment();
      const firestore = connectFirestore({ hosted: true });
      const snapshots = createSnapshots(firestore, { rootId, release: process.env.VERCEL_GIT_COMMIT_SHA });
      listenerPromise = snapshots.beforeRelease().then(() => openFirestoreDatabase(firestore, rootId)).then((db) => {
        // Production has a canonical origin; previews use their assigned Vercel host.
        const origin = preview
          ? 'https://' + (req.headers.host || process.env.VERCEL_URL)
          : (process.env.APP_ORIGIN || 'https://dnd-rnr.vercel.app');
        return createApp(db, origin, { previewGmLogin: preview, trustProxy: true, snapshots }).listeners('request')[0];
      }).catch((error) => {
        listenerPromise = undefined;
        throw error;
      });
    }
    const listener = await listenerPromise;
    return await invokeRequestListener(listener, req, res);
  } catch (error) {
    logError('api_unavailable', error);
    if (!res.headersSent) return json(res, 503, { error: 'API jest chwilowo niedostępne.' });
  }
}
