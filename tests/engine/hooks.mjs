import { registerHooks } from 'node:module';

const engine = new URL('../../server/battles.mjs', import.meta.url).href;
const both = new URL('both.mjs', import.meta.url).href, ids = new URL('ids.mjs', import.meta.url).href;

// Everything that imports the engine gets the comparison instead, and the game
// code of both versions takes identifiers from one replaceable source.
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'node:crypto' && /\/server\/[^/]+(\/[^/]+)*\.mjs$/.test(context.parentURL ?? '') && !context.parentURL.endsWith('.test.mjs')) return { url: ids, shortCircuit: true };
    const resolved = next(specifier, context);
    return resolved.url === engine && context.parentURL !== both ? { ...resolved, url: both } : resolved;
  },
});
