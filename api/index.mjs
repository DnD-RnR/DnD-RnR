import { createApp } from '../server/index.mjs';
import { connectFirestore, openFirestoreDatabase } from '../server/firestore.mjs';
import { resolveDeployment } from '../server/firestore-target.mjs';
import { invokeRequestListener } from '../server/request-listener.mjs';
import { logError } from '../server/log.mjs';

// Reuse the Firestore-backed application within a warm Vercel Function instance.
let listenerPromise;

// A warm instance answers long after it opened the database, so the check reads
// it again. Repeated checks share one read, because the address is public.
const checkEveryMs = 15_000;
let database, checkedAt = -Infinity, checking;
function checkDatabase() {
  if (Date.now() - checkedAt < checkEveryMs) return;
  return checking ??= database.run(() => {}).then(() => { checkedAt = Date.now(); }).finally(() => { checking = undefined; });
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
    if (!listenerPromise) {
      const { preview, rootId } = resolveDeployment();
      listenerPromise = openFirestoreDatabase(connectFirestore({ hosted: true }), rootId).then((db) => {
        database = db;
        // Production has a canonical origin; previews use their assigned Vercel host.
        const origin = preview
          ? 'https://' + (req.headers.host || process.env.VERCEL_URL)
          : (process.env.APP_ORIGIN || 'https://dnd-rnr.vercel.app');
        return createApp(db, origin, { previewGmLogin: preview, trustProxy: true }).listeners('request')[0];
      }).catch((error) => {
        listenerPromise = undefined;
        throw error;
      });
    }
    const listener = await listenerPromise;
    if (isHealth) {
      await checkDatabase();
      return json(res, 200, { ok: true, database: 'ready' });
    }
    return await invokeRequestListener(listener, req, res);
  } catch (error) {
    logError('api_unavailable', error);
    if (!res.headersSent) return json(res, 503, { error: 'API jest chwilowo niedostępne.' });
  }
}
