import assert from 'node:assert/strict';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { handleBattles as current } from '../../server/battles.mjs';
import { spellById } from '../../shared/spellcasting.mjs';
import { numbered } from './ids.mjs';

const { handleBattles: earlier } = await import(pathToFileURL(join(process.env.ENGINE_BASELINE, 'server/battles.mjs')));
const counts = {};
process.on('exit', () => writeFileSync(join(process.env.ENGINE_COUNTS, `${process.pid}.json`), JSON.stringify({ ...counts, compared })));
let requests = 0, compared = 0;

// Stage 5 brought reactions, summoned creatures and more automatic spells. Both
// engines handle the request aside with reactions switched off; what the two may
// then differ in is named here, and everything else has to be identical.
const { spellEffects: before5 } = await import(pathToFileURL(join(process.env.ENGINE_BASELINE, 'shared/combat-spells.mjs')));
const serverFolder = join(process.env.ENGINE_BASELINE, 'server');
const known = readdirSync(serverFolder, { recursive: true }).filter(name => name.endsWith('.mjs')).map(name => readFileSync(join(serverFolder, name), 'utf8')).join('\n');
// States that only the new rules create, so the earlier engine cannot continue them.
const newBattle = ['flow', 'scene', 'events', 'postponed', 'followers', 'facts'], newFighter = ['marks', 'summon', 'ready', 'leaves', 'orders', 'confused'];
// The old way of asking for reactions, now questions of the server.
const removedKinds = new Set(['protection', 'protective-field', 'fall-water', 'ready', 'monster-counterspell-config', 'wild-companion']);
const present = value => Array.isArray(value) ? value.length > 0 : Boolean(value) && (typeof value !== 'object' || Object.keys(value).length > 0);
function comparable(db, body) {
  if (body?.kind && !known.includes(`'${body.kind}'`)) return false;
  if (body?.slot === 'reaction' || removedKinds.has(body?.kind) || ['scene', 'leaves', 'enters'].some(key => body?.[key]) || body?.spellId && (!before5[body.spellId] || /Reaction/.test(spellById.get(body.spellId)?.castingTime))) return false;
  if (Array.isArray(body?.fighters) && body.fighters.some(entry => entry?.companionOf)) return false;
  return db.prepare('SELECT data FROM session_battles').all().map(row => JSON.parse(row.data))
    .every(b => !(b.pending?.spellId && !before5[b.pending.spellId]) && !newBattle.some(key => present(b[key])) && !b.fighters?.some(f => newFighter.some(key => present(f[key]))));
}
// Fields that exist on one side only: new ones, and the empty ones of the removed way of asking for a reaction.
const oneSided = new Set(['reactionList', 'vow', 'reactionSettings', 'offered', 'facts', 'spellId', 'castingLevel', 'askAlways', 'mutedReactions', 'place', 'pools', 'arcaneWard', 'cosmicOmen', 'hpDebts', 'stolenSpells', 'lostSpells', 'companions', 'invocations', 'maneuvers', 'mantle', 'combat', 'featureCast', 'poleStrike',
  'conditionImmunities', 'hypervigilant', 'concentrationAdvantage', 'charmImmune', 'mindWard', 'castTurn', 'ability', 'attack', 'rollsLater', 'rolled', 'alwaysReactions', 'always', 'orderedBy', 'protectors', 'triggerId', 'closeTogether', 'ward', 'secretDc', 'thrown', 'declared', 'again', 'natural', 'melee', 'lastAbilityCheck', 'lastSavingThrow',
  'reactionDeferred', 'protectionAvailable', 'fallWaterTried', 'aloft', 'rerollModifier', 'rerollDisadvantage', 'rerollAdvantage', 'bardRoll', 'suspendedAction', 'speciesReduction', 'speciesDamageEvent', 'barbarianDamageEvent']);
// What a player no longer sees: the rolls and the defences of targets, and the DC of a monster.
const hiddenOfTarget = new Set(['total', 'defenses', 'conditionImmune', 'shapeShifted', 'heatHolder', 'heatDamaged', 'canDrop']);
const hides = (a, e, name, parent) => ['dc', 'escapeDC'].includes(name) ? a[name] === null && typeof e[name] === 'number' : parent === 'targets' && hiddenOfTarget.has(name) && a[name] === undefined;
// Counted anew: who has moved away, and the speeds from the cards of monsters.
const recounted = new Set(['place', 'swimSpeed', 'climbSpeed', 'flySpeed']);
// Sentences that were changed on purpose.
const reworded = { move: /^(Podaj długość ruchu w stopach|MG musi określić liczbę stóp)/, 'epic-fate-manual': /^(Improve Fate: p|P)odaj potwierdzony przez MG wynik testu/,
  'condition-source': /^(Mindless Rage: niewrażliwość na Charmed i Frightened|Ta istota jest niewrażliwa na ten stan)\.$/ };
// The same refusal in all rolls; the number of a monster's save left the log.
const twoDice = /^(Podaj (wynik )?k20 i drugą kość przy ułatwieniu|Defy Death wymaga dwóch kości k20)/, rolledOpenly = /(Clairvoyant Combatant — \p{L}+) \(\d+\)/gu;
const unspoken = (seen, kind) => JSON.parse(JSON.stringify(seen).replaceAll(' Przed lądowaniem można użyć Feather Fall.', '').replace(rolledOpenly, '$1'), (key, value) => key === 'error' && (reworded[kind]?.test(value) || twoDice.test(value)) ? 'reworded' : value);
// Leaves in both only what the earlier engine knows.
function align(a, e, key = '', parent = '') {
  if (!a || !e || typeof a !== 'object' || typeof e !== 'object') return;
  // A spell that has become automatic differs only in its description.
  if (key === 'spells') for (const list of [a, e]) if (Array.isArray(list)) for (const spell of list) if (spell?.id && !before5[spell.id]) delete spell.effect;
  for (const name of new Set([...Object.keys(a), ...Object.keys(e)])) {
    if (hides(a, e, name, parent) || recounted.has(name) || oneSided.has(name) && (a[name] === undefined || e[name] === undefined)) { delete a[name]; delete e[name]; }
    else align(a[name], e[name], name, Array.isArray(a) ? key : '');
  }
}
const plain = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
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
function views(engine, db, path, options) {
  const game = Number(path.split('/')[3]);
  const users = db.prepare(`SELECT id, role FROM users WHERE id = (SELECT gm_id FROM games WHERE id = ?)
    OR id IN (SELECT c.user_id FROM characters c JOIN game_members m ON m.character_id = c.id WHERE m.game_id = ?)`).all(game, game);
  return users.map(user => undone(db, () => observe(engine, db, [user, `/api/games/${game}/battle`, 'GET', {}, options]).seen));
}

export function handleBattles(db, user, path, method, body, send, options) {
  const now = Date.now, moment = Date.now();
  requests++;
  Date.now = () => moment;
  let result;
  try {
    const before = contentOf(db);
    // The views depend only on the data and the time, so a refusal that saved nothing needs no new comparison.
    const quiet = { ...options, reactionsEnabled: false };
    const look = engine => { const rows = contentOf(db); return { rows, views: rows !== before && views(engine, db, path, quiet) }; };
    if (comparable(db, body)) {
      const seen = engine => undone(db, () => ({ ...observe(engine, db, [user, path, method, structuredClone(body), quiet]).seen, ...look(engine) }));
      const [expected, actual] = [seen(earlier), seen(current)];
      if (actual.rows === expected.rows) delete actual.rows, delete expected.rows;
      else for (const each of [actual, expected]) each.rows = parsed(each.rows);
      const [a, e] = [actual, expected].map(each => unspoken(each, body?.kind));
      align(a, e);
      assert.deepEqual(a, e, 'Nowy silnik walki działa inaczej niż poprzedni.');
      compared++;
    }
    result = observe(current, db, [user, path, method, body, options], send);
  } finally { Date.now = now; }
  const kind = `${method} ${path.split('/')[5] ?? ''} ${body?.kind ?? ''}`.trim();
  counts[kind] = (counts[kind] ?? 0) + 1;
  if (result.error) throw result.error;
  return result.handled;
}
