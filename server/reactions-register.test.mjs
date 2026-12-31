import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import './reactions/index.mjs';
import { reactions } from './reactions/window.mjs';
import { classPools } from '../shared/class-pools.mjs';
import { spellById } from '../shared/spellcasting.mjs';
import options from '../shared/character-options.json' with { type: 'json' };

const folder = new URL('./reactions/', import.meta.url);
const sources = readdirSync(folder).map(name => [name, readFileSync(new URL(name, folder), 'utf8')]);
const subclasses = new Map(options.classes.map(entry => [entry.name.match(/\((\w+)\)/)?.[1] ?? entry.name, entry.subclasses.map(subclass => subclass.name ?? subclass)]));

// A misspelt name would silently switch a reaction off.
test('every class and subclass named by a reaction or a pool exists', () => {
  const named = [...sources.flatMap(([file, text]) => [...text.matchAll(/isClass\(\w+, '(\w+)', \d+(?:, '([^']+)')?/g)].map(found => [file, ...found.slice(1)])),
    ...[...readFileSync(new URL('../shared/class-pools.mjs', import.meta.url), 'utf8').matchAll(/\bis\('(\w+)', \d+(?:, '([^']+)')?/g)].map(found => ['pools', ...found.slice(1)])];
  assert.ok(named.length > 30);
  for (const [file, name, subclass] of named) {
    assert.ok(subclasses.has(name), `${file}: ${name}`);
    if (subclass) assert.ok(subclasses.get(name).includes(subclass), `${file}: ${name} / ${subclass}`);
  }
});

test('every spell and pool used by a reaction exists, and no id is defined twice', () => {
  for (const [file, text] of sources) {
    for (const [, id] of text.matchAll(/(?:castable|timed|changeTimed)\(\w+, '([a-z-]+)'/g)) if (id !== 'living-legend') assert.ok(spellById.has(id), `${file}: ${id}`);
    for (const [, id] of text.matchAll(/(?:\bpool|spendPool)\(\w+, '([a-z-]+)'/g)) assert.ok(classPools.some(pool => pool.id === id), `${file}: ${id}`);
  }
  assert.equal(new Set(reactions.map(reaction => reaction.id)).size, reactions.length);
  for (const reaction of reactions) assert.ok(reaction.name && reaction.rule && reaction.on.length && reaction.offer && reaction.use, reaction.id);
});
