import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { handleBattles as current } from '../../server/battles.mjs';
import { numbered } from './ids.mjs';

const { handleBattles: earlier } = await import(pathToFileURL(join(process.env.ENGINE_BASELINE, 'server/battles.mjs')));
const counts = {};
process.on('exit', () => writeFileSync(join(process.env.ENGINE_COUNTS, `${process.pid}.json`), JSON.stringify(counts)));
const counted = why => { counts[`zmiana: ${why}`] = (counts[`zmiana: ${why}`] ?? 0) + 1; };
let requests = 0;
// Counters that the earlier version showed elsewhere have since joined the common list.
const { classPools } = await import(pathToFileURL(join(process.env.ENGINE_BASELINE, 'shared/class-pools.mjs')));
const listed = new Set(classPools.map(pool => pool.id));
const plain = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value), (key, part) => key === 'pools' && Array.isArray(part) ? part.filter(pool => listed.has(pool.id)) : part);
// Every place where two results differ. "inside" holds the objects around it, the outermost first, as they are now.
const differences = (now, before, path = '', inside = []) => {
  if (Object.is(now, before)) return [];
  if (!now || !before || typeof now !== 'object' || typeof before !== 'object') return [{ path, before, now, inside }];
  return [...new Set([...Object.keys(now), ...Object.keys(before)])].flatMap(key => differences(now[key], before[key], `${path}.${key}`, [...inside, now]));
};
// For the entries below: a field of a fighter, the end of a path, a changed refusal.
const fighter = String.raw`\.fighters\.\d+(\.wildShape\.original)?`;
const ends = (place, { path }) => new RegExp(`${place}$`).test(path);
const errors = changes => ({ path, before, now }) => /^\.answers\.\d+\.data\.error$/.test(path) && changes.some(([old, text]) => before === old && (text instanceof RegExp ? text.test(now) : now === text));
// Differences that are meant to be there. Every request is still compared whole: "when" says for which requests an
// entry counts, judged before the request, "after" what the earlier version must have answered, "allows" which
// single difference the entry explains. Anything else fails the comparison.
// For example: { why: 'nowe pole', allows: d => d.before === undefined && ends(`${fighter}\\.aura`, d) }.
// Emptied after each production deployment, when the baseline moves.
const intended = [];
const shown = ({ path, before, now }) => `${path}: ${JSON.stringify(before)?.slice(0, 200)} -> ${JSON.stringify(now)?.slice(0, 200)}`;
const catalogs = /_catalog$|^sqlite_/;
const contentOf = db => JSON.stringify(Object.fromEntries(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map(({ name }) => name).filter(name => !catalogs.test(name))
  .map(name => [name, db.prepare(`SELECT * FROM ${name}`).all()])));
// Records keep their data as text, where the order of fields does not matter.
const parsed = content => Object.fromEntries(Object.entries(JSON.parse(content)).map(([name, rows]) => [name, rows.map(row => ({ ...row, ...(typeof row.data === 'string' && /^[[{]/.test(row.data) && { data: JSON.parse(row.data) }) }))]));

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
  const possible = intended.filter(entry => !entry.when || entry.when(db, body));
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
    const found = differences(actual, expected);
    if (found.length && expected.answers[0]?.data?.error === 'Nieznane działanie.') counted('działanie, którego poprzednia wersja nie znała');
    else if (found.length) {
      const reasons = possible.filter(entry => !entry.after || entry.after(expected)), used = new Set();
      const left = found.filter(difference => { const reason = reasons.find(entry => entry.allows(difference)); used.add(reason); return !reason; });
      assert.equal(left.length, 0, `Nowy silnik walki działa inaczej niż poprzedni (${method} ${path.split('/')[5] ?? ''} ${body?.kind ?? ''}). Wcześniej -> teraz:\n${left.slice(0, 12).map(shown).join('\n')}`);
      for (const { why } of used) counted(why);
    }
  } finally { Date.now = now; }
  const kind = `${method} ${path.split('/')[5] ?? ''} ${body?.kind ?? ''}`.trim();
  counts[kind] = (counts[kind] ?? 0) + 1;
  if (result.error) throw result.error;
  return result.handled;
}
