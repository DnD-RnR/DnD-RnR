import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { handleBattles as current } from '../../server/battles.mjs';
import { numbered } from './ids.mjs';

const { handleBattles: earlier } = await import(pathToFileURL(join(process.env.ENGINE_BASELINE, 'server/battles.mjs')));
const counts = {};
process.on('exit', () => writeFileSync(join(process.env.ENGINE_COUNTS, `${process.pid}.json`), JSON.stringify(counts)));
let requests = 0;
// Counters that the earlier version showed elsewhere have since joined the common list.
const { classPools } = await import(pathToFileURL(join(process.env.ENGINE_BASELINE, 'shared/class-pools.mjs')));
const listed = new Set(classPools.map(pool => pool.id));
const plain = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value), (key, part) => key === 'pools' && Array.isArray(part) ? part.filter(pool => listed.has(pool.id)) : part);
// Requests that the two versions answer differently on purpose, with the reason.
const intended = [
  { why: 'Pact of the Blade działa też dla pełnej nazwy klasy Czarnoksiężnik (Warlock)', when: db => db.prepare(`SELECT 1 FROM characters c JOIN character_statistics s ON s.character_id = c.id
    WHERE c.class = 'Czarnoksiężnik (Warlock)' AND s.data LIKE '%pact-of-the-blade%'`).get() },
];
const catalogs = /_catalog$|^sqlite_/;
const contentOf = db => JSON.stringify(Object.fromEntries(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map(({ name }) => name).filter(name => !catalogs.test(name))
  .map(name => [name, db.prepare(`SELECT * FROM ${name}`).all()])));
// Records keep their data as text, where the order of fields does not matter.
const parsed = content => Object.fromEntries(Object.entries(JSON.parse(content)).map(([name, rows]) => [name, rows.map(row => ({ ...row, ...(typeof row.data === 'string' && row.data.startsWith('{') && { data: JSON.parse(row.data) }) }))]));

function observe(engine, db, args, send) {
  const [user, path, method, body, options] = args, answers = [];
  let handled, error;
  const reply = (status, data) => { answers.push(plain({ status, data })); send?.(status, data); };
  try { handled = numbered(requests * 10_000, () => engine(db, user, path, method, body, reply, options)); }
  catch (thrown) { error = thrown; }
  return { handled, error, seen: { handled, answers, error: error && String(error.message) } };
}
function undone(db, work) {
  db.exec('SAVEPOINT comparison');
  try { return work(); } finally { db.exec('ROLLBACK TO comparison; RELEASE comparison'); }
}
// What the GM and the players of the session see.
function views(engine, db, path) {
  const game = Number(path.split('/')[3]);
  const users = db.prepare(`SELECT id, role FROM users WHERE id = (SELECT gm_id FROM games WHERE id = ?)
    OR id IN (SELECT c.user_id FROM characters c JOIN game_members m ON m.character_id = c.id WHERE m.game_id = ?)`).all(game, game);
  return users.map(user => undone(db, () => observe(engine, db, [user, `/api/games/${game}/battle`, 'GET', {}]).seen));
}

export function handleBattles(db, user, path, method, body, send, options) {
  const different = intended.find(entry => entry.when(db, body));
  if (different) { counts[`zmiana: ${different.why}`] = (counts[`zmiana: ${different.why}`] ?? 0) + 1; return current(db, user, path, method, body, send, options); }
  const now = Date.now, moment = Date.now();
  requests++;
  Date.now = () => moment;
  let result;
  try {
    const before = contentOf(db);
    // The views depend only on the data and the time, so a refusal that saved nothing needs no new comparison.
    const look = engine => { const rows = contentOf(db); return { rows, views: rows !== before && views(engine, db, path) }; };
    const expected = undone(db, () => ({ ...observe(earlier, db, [user, path, method, structuredClone(body), options]).seen, ...look(earlier) }));
    result = observe(current, db, [user, path, method, body, options], send);
    const actual = { ...result.seen, ...look(current) };
    if (actual.rows === expected.rows) delete actual.rows, delete expected.rows;
    else for (const each of [actual, expected]) each.rows = parsed(each.rows);
    assert.deepEqual(actual, expected, 'Nowy silnik walki działa inaczej niż poprzedni.');
  } finally { Date.now = now; }
  const kind = `${method} ${path.split('/')[5] ?? ''} ${body?.kind ?? ''}`.trim();
  counts[kind] = (counts[kind] ?? 0) + 1;
  if (result.error) throw result.error;
  return result.handled;
}
