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

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const testFiles = [...readdirSync(new URL('.', import.meta.url)).filter(name => name.endsWith('.test.mjs')).map(name => [name.replace(/^reactions-|\.test\.mjs$/g, ''), read(`server/${name}`)]),
  ...readdirSync(new URL('../tests/e2e/', import.meta.url)).filter(name => name.endsWith('.spec.mjs')).map(name => ['e2e', read(`tests/e2e/${name}`)])];

// "It is defined" is no proof. A test has to choose the reaction, not only look for it.
test('every reaction is chosen and settled by some test', () => {
  for (const { id } of reactions) assert.ok(testFiles.some(([, text]) => new RegExp(`(?<![\\w-])${id}'?: \\{|option: '${id}'`).test(text)), id);
});

test('the register lists all 71 rulings with code, tests and limits that exist', () => {
  const rows = read('docs/REACTIONS.md').split('\n').filter(line => /^\| R\d\d \|/.test(line)).map(line => line.slice(2, -2).split(' | '));
  assert.deepEqual(rows.map(([id]) => id), Array.from({ length: 71 }, (_, i) => `R${String(i + 1).padStart(2, '0')}`));
  const code = sources.map(([, text]) => text).join('\n');
  for (const row of rows) {
    assert.equal(row.length, 9, row[0]);
    if (row[0] === 'R13') continue;
    const named = [...row[4].matchAll(/`([^`]+)`/g)].map(found => found[1]), proofs = [...row[7].matchAll(/`([^`]+)`/g)].map(found => found[1]);
    assert.ok(named.length && proofs.length, row[0]);
    for (const name of named) assert.ok(code.includes(name), `${row[0]}: ${name}`);
    for (const { id } of reactions.filter(reaction => reaction.rule === row[0])) assert.ok(named.includes(id), `${row[0]} leaves out ${id}`);
    for (const proof of proofs) {
      const [, file, title] = proof.match(/^([\w-]+): (.+)$/);
      assert.equal(testFiles.filter(([name]) => name === file).flatMap(([, text]) => [...text.matchAll(/^test\('([^']+)'/gm)]).filter(found => found[1].startsWith(title)).length, 1, `${row[0]}: ${proof}`);
    }
  }
});
