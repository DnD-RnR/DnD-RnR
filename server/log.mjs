// Messages of unexpected errors can quote request bodies, records or credentials,
// so only the type, the code and the place in the source are logged.
function describe(error, depth = 0) {
  if (!(error instanceof Error)) return { name: typeof error };
  const frames = String(error.stack ?? '').split('\n').filter(line => /^\s+at /.test(line)).slice(0, 8)
    .map(line => line.trim().replace(/(?:file:\/\/)?(?:[a-z]:)?[\\/].*[\\/]((?:server|shared|api|scripts|node_modules)[\\/])/i, '$1'));
  const code = error.errcode ?? error.code;
  return {
    name: error.constructor?.name ?? 'Error',
    ...(['string', 'number'].includes(typeof code) && { code: String(code).slice(0, 60) }),
    frames,
    ...(error.cause && depth < 2 && { cause: describe(error.cause, depth + 1) }),
  };
}

export function logError(event, error, context = {}) {
  console.error(JSON.stringify({ level: 'error', event, ...context, error: describe(error) }));
}

// Replaces identifiers, so a route groups the same requests and names nobody.
export const routeOf = url => (URL.parse(url, 'http://localhost')?.pathname ?? '/:invalid').replace(/\/\d+(?=\/|$)/g, '/:id').slice(0, 120);
