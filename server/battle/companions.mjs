import { triggerReady } from '../reactions/ready-triggers.mjs';
import { randomUUID } from 'node:crypto';
import { check } from '../../shared/errors.mjs';
import { damageTypeName } from '../../shared/warlock.mjs';
import { changeCompanion, companionCard, companionsOf } from '../companions.mjs';
import { casterData } from '../spell-resources.mjs';
import { applyMonsterDefenses } from '../damage-defenses.mjs';
import { log } from '../battle-log.mjs';
import { context } from '../reactions/flow.mjs';
import { rollFor } from '../reactions/questions.mjs';
import { fresh } from './fighters.mjs';

// Called creatures as participants of a battle. They are not characters: they
// use the same rules as monsters, but their "ownerId" gives them to a player.
const blockId = id => `companion:${id}`;
export const isCompanionBlock = id => id.startsWith('companion:');
export const ownerOf = (b, f) => f.summon && b.fighters.find(owner => owner.id === f.summon.ownerId);

export function companionFighter(db, b, owner, entry) {
  const c = casterData(db, owner.characterId), card = companionCard(c, entry), { movement = { walk: card.speed }, senses = {} } = card.statBlock ?? {};
  const f = fresh({ id: randomUUID(), name: entry.name, ownerId: owner.ownerId, hp: Math.min(entry.hp, card.hp), maxHp: card.hp, tempHp: entry.tempHp ?? 0, ac: card.ac, speed: movement.walk ?? card.speed ?? 0,
    flySpeed: movement.fly ?? 0, swimSpeed: movement.swim ?? 0, climbSpeed: movement.climb ?? 0, saves: card.saves, notes: '', attacks: [], maxAttacks: card.attacks ?? 1, deathSuccesses: 0, deathFailures: 0,
    creatureType: card.statBlock?.type, size: card.statBlock?.size, darkvision: senses.darkvision ?? 0,
    summon: { ownerId: owner.id, characterId: owner.characterId, companionId: entry.id, kind: entry.kind, form: entry.form, via: entry.via, level: entry.level, ...(entry.boon && { boon: entry.boon }), ...(entry.damageType && { damageType: entry.damageType }),
      ...(entry.concentrationKey && { concentrationKey: entry.concentrationKey }), ...shield(entry) } });
  if (entry.kind === 'homunculus') f.evasion = true;
  if (card.statBlock) {
    f.monsterStatBlockId = blockId(entry.id);
    b.monsterStatBlocks = { ...b.monsterStatBlocks, [f.monsterStatBlockId]: card.statBlock };
    applyMonsterDefenses(f, card.statBlock);
  }
  return { fighter: f, initiativeModifier: card.statBlock?.initiativeModifier ?? Math.floor(((card.statBlock?.abilities?.dex ?? 10) - 10) / 2) };
}
// The reaction of the owner that gives the familiar Resistance.
const shield = entry => entry.boon === 'chain' ? { shield: 'Investment of the Chain Master' } : entry.boon === 'void' && entry.form === 'voidwalker' ? { shield: 'Shadow Shield' } : {};
// A familiar rolls its own Initiative; the others act right after their owner.
export const followsOwner = f => ['homunculus', 'construct', 'spirit'].includes(f.summon?.kind);

function insert(b, f, index) {
  b.fighters.splice(index, 0, f);
  if (index <= b.turn) b.turn++;
}
function placeAfterOwner(b, f) {
  const owner = ownerOf(b, f);
  if (!owner) return;
  f.initiative = owner.initiative;
  insert(b, f, b.fighters.indexOf(owner) + 1);
}
// Once the order of the others is settled.
export function placeFollowers(b) {
  for (const f of b.followers ?? []) placeAfterOwner(b, f);
  delete b.followers;
}
// Called during the battle.
export function joinBattle(db, b, owner, entry, roll = null) {
  const old = b.fighters.find(f => f.summon?.characterId === owner.characterId && f.summon.kind === entry.kind);
  const { fighter: f, initiativeModifier } = companionFighter(db, b, owner, entry);
  if (old) removeCompanion(b, old);
  if (followsOwner(f)) placeAfterOwner(b, f);
  else {
    // The place of the same familiar, when it had one already.
    const known = old || entry.initiative?.startedAt === b.startedAt;
    if (!known && roll == null && context()) roll = rollFor(owner, `Inicjatywa: ${f.name}`, 1, 20);
    check(known || Number.isInteger(roll) && roll >= 1 && roll <= 20, 'Chowaniec ma własną inicjatywę: podaj wynik k20.');
    f.initiative = old?.initiative ?? (entry.initiative?.startedAt === b.startedAt ? entry.initiative.value : roll + initiativeModifier);
    const later = b.fighters.findIndex(other => other.initiative < f.initiative);
    insert(b, f, later < 0 ? b.fighters.length : later);
  }
  log(b, `${f.name} dołącza do walki (${owner.name}).`);
  triggerReady('appears', f);
  return f;
}
// The GM gives a creature of the battle to a player (Primal Companion, another
// summoning spell) or takes it back. Its Hit Points stay in the battle.
export function giveCreature(b, f, owner, follows) {
  check(f && !f.characterId && !f.summon?.companionId, 'Wybierz istotę prowadzoną przez MG.');
  if (!owner) { delete f.ownerId; delete f.summon; return; }
  Object.assign(f, { ownerId: owner.ownerId, summon: { ownerId: owner.id, characterId: owner.characterId, kind: 'other', companionId: null } });
  if (follows && b.fighters[b.turn] !== f) { removeCompanion(b, f); placeAfterOwner(b, f); }
}
export function removeCompanion(b, f) {
  const index = b.fighters.indexOf(f);
  b.fighters.splice(index, 1);
  if (index < b.turn) b.turn--;
}

// Their Hit Points stay with the owner. One that has fallen, or whose spell has
// ended, leaves at the end of the action; see removeDeadMonsters.
// A pool that ends with an effect does not go with the creature: the effect stays behind.
export const ownPool = f => f.tempHpSource?.effectId ? 0 : f.tempHp;
export function syncCompanions(db, b) {
  for (const f of b.fighters.filter(f => f.summon?.companionId)) {
    const { summon } = f, owner = ownerOf(b, f);
    if (summon.concentrationKey && owner?.concentrationKey !== summon.concentrationKey) f.leaves = 'koniec czaru';
    if (f.hp <= 0) f.leaves = '0 PW';
    const now = JSON.stringify([f.hp, f.tempHp, summon.damageType, f.leaves, f.initiative]);
    if (summon.saved === now || !owner) continue;
    summon.saved = now;
    if (!companionsOf(casterStateOf(db, owner)).some(entry => entry.id === summon.companionId)) { f.leaves ??= 'koniec przywołania'; continue; }
    changeCompanion(db, owner.characterId, summon.companionId, entry => {
      if (f.leaves) return false;
      Object.assign(entry, { hp: f.hp, tempHp: ownPool(f), initiative: { startedAt: b.startedAt, value: f.initiative } }, summon.damageType && { damageType: summon.damageType });
    });
  }
}
const casterStateOf = (db, owner) => JSON.parse(db.prepare('SELECT data FROM character_spell_resources WHERE character_id = ?').get(owner.characterId)?.data ?? '{}');

const physical = ['obuchowe', 'kłute', 'cięte'];
// Investment of the Chain Master: the owner can turn physical damage of the
// familiar into another type. The last choice stays.
export function companionAttack(f, attack) {
  const { boon, damageType } = f.summon ?? {};
  return boon === 'chain' && damageType && physical.includes(damageTypeName(attack.type)) ? { ...attack, type: damageType } : attack;
}
