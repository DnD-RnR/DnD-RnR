import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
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
const has = (db, text) => db.prepare('SELECT 1 FROM session_battles WHERE instr(data, ?)').get(text);
const fighter = String.raw`\.fighters\.\d+(\.wildShape\.original)?`;
const ends = (place, { path }) => new RegExp(`${place}$`).test(path);
const errors = changes => ({ path, before, now }) => /^\.answers\.\d+\.data\.error$/.test(path) && changes.some(([old, text]) => before === old && (text instanceof RegExp ? text.test(now) : now === text));
// The reaction that the earlier version offered against an attacker who cannot be seen.
const flare = question => question.options?.length && question.options.every(option => option.name === 'Warding Flare');
const waitsForFlare = expected => expected.rows?.session_battles?.some(row => row.data.flow?.questions?.some(flare));
// Differences that are meant to be there. Every request is still compared whole: "when" says for which requests an
// entry counts, judged before the request, "after" what the earlier version must have answered, "allows" which
// single difference the entry explains. Anything else fails the comparison.
const intended = [
  { why: 'nowe pole, którego poprzednia wersja nie podawała', allows: d => d.before === undefined && (
    ends(`${fighter}\\.(untrainedArmor|stealthDisadvantage|aura|auraSave|auraCourage|radiantStrikes|cunningAction|evasion|keenSight)`, d)
    || ends(`${fighter}\\.attacks\\.\\d+\\.monk`, d) || ends(String.raw`\.spellcasting\.(level|pools\.\d+\.regain)`, d)
    || ends(String.raw`\.pending\.riders`, d) || ends(String.raw`\.answers\.\d+\.data\.abilities`, d)) },
  { why: 'czar, który aplikacja rozlicza teraz sama', allows: d => d.before === null && ends(String.raw`\.spellcasting\.spells\.\d+\.effect`, d)
    && ['guidance', 'enhance-ability', 'pass-without-trace', 'faerie-fire', 'blur', 'polymorph'].includes(d.inside.at(-1).id) },
  { why: 'tymczasowe PW mają zapisane źródło', allows: d => ends(String.raw`\.tempHpSource(\.(name|effectId|seal))?`, d)
    && (d.now === undefined || d.inside.some(part => (part.values ?? part).tempHp > 0)) },
  { why: 'zapisy zasobów tej wersji są liczone', allows: d => ends(String.raw`\.character_spell_resources\.\d+\.data\.saved`, d)
    && Number.isInteger(d.now) && d.now > (d.before ?? 0) && d.now <= d.inside.at(-1).version },
  { why: 'aplikacja pamięta, gdzie stał wróg Wilka albo Lwa i kto stał w sanktuarium', allows: d => d.before === undefined && ends(String.raw`\.(rage|natureSanctuaries\.\d+)\.standing`, d)
    && Object.values(d.now).every(stands => Object.values(stands).every(entry => typeof entry.inside === 'boolean'))
    // Once saved, the earlier version leaves the place as it was.
    || ends(String.raw`\.(rage|natureSanctuaries\.\d+)\.standing\.(wolfTargets|lionTargets|members)\.[^.]+\.(at|inside)`, d) },
  { why: 'Pact of the Blade działa też dla klasy zapisanej jako Czarnoksiężnik (Warlock)', when: (db, body) => [undefined, 'pact-weapon'].includes(body?.kind)
      && db.prepare(`SELECT 1 FROM characters c JOIN character_statistics s ON s.character_id = c.id WHERE c.class = 'Czarnoksiężnik (Warlock)' AND s.data LIKE '%pact-of-the-blade%'`).get(),
    allows: d => {
      const owner = d.inside.findLast(part => part.characterId), attack = d.inside.at(-1);
      if (!owner?.canBondPact) return false;
      if (ends(`${fighter}\\.canBondPact`, d)) return d.before === false;
      if (ends(`${fighter}\\.pactAttackLimit`, d)) return d.before === 1 && d.now > 1 && d.now <= (owner.level >= 12 ? 3 : 2);
      if (ends(`${fighter}\\.attacks\\.\\d+\\.(pactEligible|pact)`, d)) return d.before === undefined;
      // Only the bonded weapon changes: it uses Charisma.
      return attack.pact === true && ends(`${fighter}\\.attacks\\.\\d+\\.(finesse|strengthBonus|bonus)`, d) && (d.now === true || d.now > d.before);
    } },
  { why: 'Ukrycie jest ogólną akcją, a osoby w aurze wskazuje MG', when: (db, body) => ['hide-end', 'species-hide', 'aura-members'].includes(body?.kind),
    allows: errors([['Potwierdź z MG zasięg, widoczność i warunki zdolności.', /^Ukrywasz się teraz zwykłą akcją Ukrycie/], ['Nie możesz sterować tym uczestnikiem.', 'Ta istota nie jest w ukryciu.'], ['Nie możesz sterować tym uczestnikiem.', 'Osoby w aurze wskazuje MG.']]) },
  { why: 'po ataku z ukrycia nie zostaje już osobny znacznik', when: (db, body) => ['attack', 'flow-answer'].includes(body?.kind) && has(db, '"speciesHide":true'),
    allows: d => d.before === false && d.now === undefined && ends(`${fighter}\\.hidden`, d) },
  { why: 'Warding Flare nie jest proponowane wobec ukrytego napastnika', when: (db, body) => ['attack', 'flow-answer'].includes(body?.kind) && has(db, '"speciesHide":true'), after: waitsForFlare,
    // The attack goes on instead of waiting, so only what the attacker did may differ, never the target.
    allows: d => ends(String.raw`\.battle\.(flow|pending)(\..+)?`, d) || ends(String.raw`\.rows\.session_battles\.\d+\.data\.(flow|pending|facts|lastRoll)(\..+)?`, d)
      || d.before === undefined && ends(String.raw`(\.battle\.log|\.session_battle_logs\.\d+\.data)\.\d+`, d) && /^Ogre → Hero: (1 \+ 6: )?pudło\.$/.test(d.now)
      || ends(`${fighter}\\.(action|usedWeapons\\.\\d+|attackRollMade|conditionSources\\.\\d+|visibleConditions|epicBlinkReady|mockery|moonlightStepAdvantage|masterySap)`, d) },
  { why: 'Radiant Strikes dolicza się samo', when: (db, body) => ['attack', 'flow-answer'].includes(body?.kind) && db.prepare("SELECT 1 FROM characters WHERE class LIKE '%Paladin%' AND level >= 11").get(),
    allows: d => d.before === undefined && ends(String.raw`\.pending\.bonusDice`, d) && isDeepStrictEqual(d.now, [{ id: 'radiant-strikes', label: 'Radiant Strikes', count: 1, sides: 8, type: 'promieniste' }]) },
  { why: 'odpowiedź z kośćmi Radiant Strikes, której poprzednia wersja nie przyjmowała', when: (db, body) => body?.kind === 'flow-answer' && JSON.stringify(body).includes('"radiant-strikes"'),
    after: expected => expected.answers[0]?.data?.battle?.flow?.again === true, allows: () => true },
  { why: 'Tactical Mind zapisuje zasoby raz, a nie dwa razy', when: (db, body) => body?.kind === 'tactical-mind',
    allows: d => d.now === d.before - 1 && (ends(String.raw`\.spellcasting\.resourceVersion`, d) || ends(String.raw`\.character_spell_resources\.\d+\.data\.version`, d)) },
  { why: 'Moonbeam cofa także Polymorph, więc komunikat nie odsyła już do MG', when: (db, body) => body?.kind === 'spell-effect' && has(db, '"wildShape":{') && has(db, 'moonbeam'),
    allows: d => ends(String.raw`(\.battle\.log|\.session_battle_logs\.\d+\.data)\.\d+`, d) && d.now === d.before?.replace('Inne formy niż Wild Shape aktualizuje MG.', 'Inne formy niż Wild Shape i Polymorph aktualizuje MG.') },
  { why: 'Dodatek do trafienia podaje, ilu kości brakuje', when: (db, body) => body?.kind === 'damage' && body.divineStrikeRolls,
    allows: errors([['Divine Strike wymaga trafienia bronią we własnej turze, właściwych kości i typu obrażeń.', /^Divine Strike: podaj \dk8\.$/]]) },
];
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
