import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

// Saving a file in a wrong encoding replaces Polish letters with "?".
// A real question mark is never followed directly by a letter or a lowercase word.
const damaged = [/\p{L}\?+[\p{L}?]/u, /\p{L}\? \p{Ll}/u, /(^|\s)\?\p{L}/u, /\s\?+\s/, /\uFFFD/];
const sql = /^\s*(SELECT|INSERT|UPDATE|DELETE|WHERE|CREATE)\b/;
const query = /^\?\w+=/;
const isDamaged = text => text.trim() !== '?' && !sql.test(text) && !query.test(text.trim()) && damaged.some(pattern => pattern.test(` ${text} `));

function texts(name, source) {
  if (name.endsWith('.json')) {
    const found = [];
    JSON.parse(source, (key, value) => { if (typeof value === 'string' && !/^https?:/.test(value)) found.push([0, value]); return value; });
    return found;
  }
  const file = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true, name.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const found = [];
  const add = (node, text) => found.push([file.getLineAndCharacterOfPosition(node.getStart()).line + 1, text]);
  const visit = node => {
    if (ts.isTemplateExpression(node)) {
      // Judge the whole sentence, with a neutral stand-in for each value.
      add(node, node.head.text + node.templateSpans.map(span => `0${span.literal.text}`).join(''));
    } else if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isJsxText(node)) add(node, node.text);
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

test('the detector tells damaged letters from real question marks', () => {
  for (const text of ['Od?wie? kart?.', 'broni? we w?asnej', 'zdolno??', 'Turn Undead ? pora?ka', 'natychmiastowa ?mier?']) assert.equal(isDamaged(text), true, text);
  for (const text of ['Zakończyć walkę?', 'Zakończyć? Zapisane obrażenia pozostaną.', '?gmGame=1', 'SELECT 1 FROM users WHERE id = ? AND name = ?', 'Usunąć „Miecz”?'])
    assert.equal(isDamaged(text), false, text);
});

test('interface texts and messages contain no damaged Polish letters', () => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const found = [];
  for (const directory of ['server', 'src', 'shared', 'api']) for (const entry of readdirSync(`${root}/${directory}`, { recursive: true })) {
    const name = `${directory}/${entry.replaceAll('\\', '/')}`;
    if (!/\.(mjs|tsx?|json)$/.test(name) || /\.test\.mjs$/.test(name)) continue;
    for (const [line, text] of texts(name, readFileSync(`${root}/${name}`, 'utf8'))) if (isDamaged(text)) found.push(`${name}:${line}: ${text.trim().slice(0, 140)}`);
  }
  assert.deepEqual(found, []);
});
