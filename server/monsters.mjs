import samples from '../shared/sample-monsters.json' with { type: 'json' };
import bestiary from '../shared/monsters_extended_srd521.json' with { type: 'json' };
import { damageTypeName } from '../shared/warlock.mjs';
import { listMark } from './game-settings.mjs';

const bestiaryById = new Map(bestiary.map(card => [card.id, card]));

const legacyId = (gameId, id) => 'legacy:' + gameId + ':' + id;
const integer = (n, min, max) => Number.isInteger(n) && n >= min && n <= max;
const valid = m => m && typeof m === 'object' && typeof m.id === 'string'
  && typeof m.name === 'string' && m.name.trim().length > 0 && m.name.length <= 80
  && integer(m.hp, 1, 9999) && integer(m.ac, 0, 9999) && integer(m.speed, 0, 9999)
  && typeof m.notes === 'string' && m.notes.length <= 5000 && m.saves && typeof m.saves === 'object'
  && ['str', 'dex', 'con', 'int', 'wis', 'cha'].every(a => integer(m.saves[a], -30, 40));
const validId = id => /^[a-zA-Z0-9-]{1,80}$/.test(id);
const clean = m => ({ id: m.id, name: m.name.trim(), hp: m.hp, ac: m.ac, speed: m.speed, notes: m.notes,
  saves: Object.fromEntries(['str', 'dex', 'con', 'int', 'wis', 'cha'].map(a => [a, m.saves[a]])) });

// Damage in the text of a card: "18 (3d8 + 5) Bludgeoning damage plus 7 (2d6) Poison damage".
const damageIn = text => [...text.matchAll(/(\d+)(?: \((\d+)d(\d+)(?: ([+-]) (\d+))?\))? (\w+) damage/g)].map(([, flat, count, sides, sign, modifier, type]) =>
  ({ dice_count: count ? Number(count) : 0, dice_type: sides ? Number(sides) : 0, modifier: count ? Number(modifier ?? 0) * (sign === '-' ? -1 : 1) : Number(flat), damage_type: type.toLowerCase() }));
const attackKinds = { Melee: 'melee_weapon_attack', Ranged: 'ranged_weapon_attack', 'Melee or Ranged': 'melee_or_ranged_weapon_attack' };
// Some cards of the catalogue have an attack only as text, with "Hit:" in the wrong
// place, or other damage under a condition ("or 2 (1d4) ... if the swarm is Bloodied").
// The second case gives two attacks, and the one who attacks picks the right one.
function attacksIn(action, index) {
  const description = action.description.replace(/(Attack Roll: )Hit: ([+-]\d+, (?:reach|range) [^.]*ft\.) /, '$1$2 Hit: '), [head, hit = ''] = description.split('Hit: ');
  const [, kind, bonus] = head.match(/^(Melee or Ranged|Melee|Ranged) Attack Roll: ([+-]\d+)/) ?? [], first = hit.split(/[.;]/, 1)[0];
  const entry = { ...action, description, id: `monster:${index}` };
  const other = first.match(/^(.*?damage)(?:,|—) ?or (.*?damage) if (?:the|it) [^—]*(?:—(plus .*damage))?$/);
  if (other && kind) {
    const [, base, changed, always = ''] = other, attack = action.attack ?? { type: attackKinds[kind], bonus: Number(bonus) };
    return [{ ...entry, attack, damage: damageIn(`${base} ${always}`), clear: true }, { ...entry, attack, id: `${entry.id}:if`, name: `${action.name} (gdy warunek z opisu jest spełniony)`, damage: damageIn(`${changed} ${always}`), clear: true }];
  }
  if (action.attack || !kind || !damageIn(first).length) return [entry];
  return [{ ...entry, attack: { type: attackKinds[kind], bonus: Number(bonus) }, damage: damageIn(first) }];
}
export function monsterAttacks(block) {
  return (block?.actions ?? []).flatMap(attacksIn).flatMap(({ id, name, description, attack, damage, recharge, uses_per_day, clear }) => {
    if (!attack || !damage?.length || damage.length > 2 || recharge || uses_per_day) return [];
    const [attackText, hitText] = description.split('Hit: ');
    const hit = hitText?.split(/[.;]/, 1)[0] ?? '';
    // Some catalog damage entries describe alternatives or conditional riders.
    // Only prefill a second component if it is an unconditional part of the hit.
    if (!clear && /\bdamage\W+or\b|\bdamage of the type\b|\binstead of dealing damage\b/i.test(description) ||
        !clear && damage.length === 2 && (!/\bdamage plus\b/i.test(hit) || /\bif\b/i.test(hit))) return [];
    const [base, extra] = damage;
    const damageType = ({ damage_type: type }) => damageTypeName(type[0].toUpperCase() + type.slice(1));
    const reach = attackText.match(/\breach (\d+)/i);
    const range = attackText.match(/\brange (\d+)(?:\/(\d+))?/i);
    return [{
      id, name, description, bonus: attack.bonus,
      melee: attack.type !== 'ranged_weapon_attack', reach: attack.reach ?? (reach && Number(reach[1])) ?? undefined,
      range: attack.range_normal ?? (range && Number(range[1])) ?? undefined,
      longRange: attack.range_long ?? (range?.[2] ? Number(range[2]) : undefined),
      chooseRange: attack.type === 'melee_or_ranged_weapon_attack',
      dice: base.dice_count, sides: base.dice_type, damageBonus: base.modifier, type: damageType(base), light: false,
      ...(extra && { extraDamage: { dice: extra.dice_count, sides: extra.dice_type, modifier: extra.modifier, type: damageType(extra) } }),
    }];
  });
}

const attackCounts = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };

export function monsterMultiattack(block) {
  const feature = block?.actions?.find(action => /^Multiattack\b/i.test(action.name));
  if (!feature) return null;
  const profile = { description: feature.description, groups: null, manual: 0 };
  const known = monsterAttacks(block), idsOf = name => known.filter(attack => attack.name === name || attack.name.startsWith(`${name} (gdy `)).map(attack => attack.id);
  const sentence = feature.description.match(/^The .+? makes (.+?)\.(?: It can replace one attack with (.+)\.)?$/);
  if (!sentence) return profile;
  const combination = sentence[1].match(/^(\w+) attacks, using (.+) in any combination$/);
  const groups = combination
    ? [{ count: attackCounts[combination[1]], ids: combination[2].split(/ (?:or|and) /).map(idsOf) }]
    : sentence[1].split(/, (?:and )?| and /).map(part => {
      const match = part.match(/^(\w+) (.+?) attacks?$/);
      return match && { count: attackCounts[match[1]], ids: match[2].split(' or ').map(idsOf) };
    });
  if (groups.some(group => !group?.count || group.ids.some(ids => !ids.length))) return profile;
  return { ...profile, groups: groups.map(({ count, ids }) => ({ count, ids: ids.flat() })), manual: sentence[2] ? 1 : 0 };
}

export function srdMonster(id) {
  const card = bestiaryById.get(id);
  if (!card) return;
  const { name, hp, ac, movement, savingThrows, id: cardId, ...statBlock } = card;
  return { id: cardId, name, hp, ac, speed: movement.walk ?? 0, notes: '', saves: savingThrows, statBlock: { ...statBlock, movement } };
}

function legacyMonsters(db, gmId) {
  const entries = new Map();
  for (const { game_id: gameId, data } of db.prepare("SELECT g.id AS game_id, l.data FROM game_monsters l JOIN games g ON g.id = l.game_id WHERE g.gm_id = ? AND l.data <> '[]'").all(gmId)) {
    for (const monster of JSON.parse(data)) entries.set(legacyId(gameId, monster.id), { gameId, monster });
  }
  const rows = db.prepare(`SELECT m.*, s.stat_block FROM game_monster_entries m JOIN games g ON g.id = m.game_id
    LEFT JOIN game_monster_stat_blocks s ON s.game_id = m.game_id AND s.id = m.id WHERE g.gm_id = ?`).all(gmId);
  for (const { game_id: gameId, stat_block, ...row } of rows) {
    const monster = { ...row, saves: JSON.parse(row.saves), ...(stat_block ? { statBlock: JSON.parse(stat_block) } : {}) };
    entries.set(legacyId(gameId, row.id), { gameId, monster });
  }
  return entries;
}

function removeLegacy(db, gameId, id) {
  db.prepare('DELETE FROM game_monster_entries WHERE game_id = ? AND id = ?').run(gameId, id);
  const blob = db.prepare("SELECT data FROM game_monsters WHERE game_id = ? AND data <> '[]'").get(gameId);
  if (!blob) return;
  const entries = JSON.parse(blob.data);
  const remaining = entries.filter(monster => monster.id !== id);
  if (remaining.length !== entries.length) db.prepare('UPDATE game_monsters SET data = ? WHERE game_id = ?').run(listMark(blob.data) + JSON.stringify(remaining), gameId);
}

function savePrivate(db, gmId, monster) {
  db.prepare('INSERT INTO gm_monsters (gm_id, id, data) VALUES (?, ?, ?) ON CONFLICT(gm_id, id) DO UPDATE SET data = excluded.data')
    .run(gmId, monster.id, JSON.stringify(monster));
}

function migrateMonsters(db, gmId, legacy) {
  // Each entry can change the private row, the two old rows and the legacy blob.
  for (const [id, { gameId, monster }] of [...legacy].slice(0, 100)) {
    if (!readPrivate(db, gmId, id)) savePrivate(db, gmId, { ...monster, id });
    removeLegacy(db, gameId, monster.id);
    legacy.delete(id);
  }
}

function readPrivate(db, gmId, id) {
  const row = db.prepare('SELECT data FROM gm_monsters WHERE gm_id = ? AND id = ?').get(gmId, id);
  return row && JSON.parse(row.data);
}

// Games in which a character plays, and a private card of a GM found by its name.
export const gamesOf = (db, characterId) => db.prepare("SELECT g.id, g.gm_id FROM game_members m JOIN games g ON g.id = m.game_id WHERE m.character_id = ? AND m.status = 'accepted'").all(characterId);
export function monsterNamed(db, gmId, name) {
  const cards = [...db.prepare('SELECT data FROM gm_monsters WHERE gm_id = ?').all(gmId).map(row => JSON.parse(row.data)), ...[...legacyMonsters(db, gmId).values()].map(entry => entry.monster)];
  return cards.find(card => card.name.trim().toLowerCase() === name.toLowerCase());
}

export function battleMonsterCatalog(db, gmId, gameId) {
  let legacy;
  const privateMonster = id => {
    const stored = readPrivate(db, gmId, id);
    if (stored) return stored;
    legacy ??= legacyMonsters(db, gmId);
    const entry = legacy.get(id);
    return entry && { ...entry.monster, id };
  };
  return (id, source) => {
    if (typeof id !== 'string') return;
    if (source === 'srd') return srdMonster(id);
    if (source === 'private') return privateMonster(id);
    if (source === undefined) return privateMonster(id) ?? privateMonster(legacyId(gameId, id)) ?? srdMonster(id);
  };
}

export function handleMonsters(db, user, path, method, body, send) {
  const reply = (status, data) => { send(status, data); return true; };
  const route = path.match(/^\/api\/monsters\/private(?:\/(create|update|delete|import))?$/);
  if (!route) return false;
  body ??= {};
  const action = route[1];
  const ownsGame = id => Number.isSafeInteger(id) && db.prepare('SELECT id FROM games WHERE id = ? AND gm_id = ?').get(id, user.id);
  if (user.role !== 'gm') return reply(404, { error: 'Nie znaleziono katalogu.' });
  if ((!action && method !== 'GET') || (action && method !== 'POST')) return reply(405, { error: 'Niedozwolona metoda.' });

  const legacy = legacyMonsters(db, user.id);
  const lookup = id => readPrivate(db, user.id, id) ?? legacy.get(id)?.monster;
  if (!action) {
    migrateMonsters(db, user.id, legacy);
  } else if (action === 'delete') {
    if (typeof body.id !== 'string' || !lookup(body.id)) return reply(404, { error: 'Nie znaleziono potwora.' });
    db.prepare('DELETE FROM gm_monsters WHERE gm_id = ? AND id = ?').run(user.id, body.id);
    const previous = legacy.get(body.id);
    if (previous) {
      removeLegacy(db, previous.gameId, previous.monster.id);
      legacy.delete(body.id);
    }
  } else {
    if (!valid(body.monster) || (action !== 'update' && !validId(body.monster.id))) return reply(400, { error: 'Nieprawidłowe dane potwora.' });
    const monster = clean(body.monster);
    if (action === 'import') {
      if (!ownsGame(body.gameId)) return reply(404, { error: 'Nie znaleziono gry.' });
      monster.id = legacyId(body.gameId, monster.id);
    }
    const previous = lookup(monster.id);
    if (action === 'update' && !previous) return reply(404, { error: 'Nie znaleziono potwora.' });
    if (action === 'create' && previous) return reply(409, { error: 'Potwór o tym identyfikatorze już istnieje.' });
    if (action !== 'import' || !previous || samples.some(sample => JSON.stringify(clean(sample)) === JSON.stringify(clean({ ...previous, id: body.monster.id })))) {
      savePrivate(db, user.id, { ...monster, ...(previous?.statBlock ? { statBlock: previous.statBlock } : {}) });
      const old = legacy.get(monster.id);
      if (old) {
        removeLegacy(db, old.gameId, old.monster.id);
        legacy.delete(monster.id);
      }
    }
  }
  const monsters = new Map([...legacy].map(([id, { monster }]) => [id, { ...monster, id }]));
  for (const { id, data } of db.prepare('SELECT id, data FROM gm_monsters WHERE gm_id = ?').all(user.id)) monsters.set(id, JSON.parse(data));
  return reply(200, { monsters: [...monsters.values()].sort((a, b) => a.name.localeCompare(b.name, 'pl') || a.id.localeCompare(b.id)) });
}
