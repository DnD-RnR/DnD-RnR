import { characterById } from '../characters.mjs';
import { bardResources } from '../bard.mjs';
import { defensiveEquipment, equipmentAcBonus } from '../armor-class.mjs';
import { landWard } from '../../shared/druid.mjs';
import { checkPools } from '../../shared/temp-hp.mjs';
import { fighterProfile, clearMasterySource } from '../fighter.mjs';
import { rageProfile } from '../../shared/barbarian.mjs';
import { randomUUID } from 'node:crypto';
import { statisticsSummary } from '../statistics-summary.mjs';
import { characterTraits } from '../../shared/character-traits.mjs';
import { resourceState } from '../spell-resources.mjs';
import { log, readBattleLog } from '../battle-log.mjs';
import { attackSequenceProfile, isMonk } from '../attack-sequences.mjs';
import { applyMonsterDefenses } from '../damage-defenses.mjs';
import { fresh, fastHands, rogueSneakDice, decode, statsFor, refreshCombatGear } from './fighters.mjs';

// Deleting a character is refused during a battle, but older records and
// finished battles can still name one that no longer exists.
function removeDeletedCharacters(db, b) {
  const exists = db.prepare('SELECT 1 FROM characters WHERE id = ?');
  const gone = b.fighters.filter(f => f.characterId && !exists.get(f.characterId));
  if (!gone.length) return;
  const previous = b.fighters, oldTurn = b.turn, ids = new Set(gone.map(f => f.id));
  b.fighters = previous.filter(f => !ids.has(f.id));
  for (const f of gone) clearMasterySource(b, f);
  for (const f of gone) log(b, `${f.name} opuszcza walkę: postać została usunięta.`);
  if (!b.fighters.length) { b.active = false; b.turn = 0; b.pending = null; return; }
  const involved = p => p && (ids.has(p.actorId) || ids.has(p.sourceId) || ids.has(p.targetId) || p.targets?.some(t => ids.has(t.id)));
  if (involved(b.pending)) b.pending = null;
  if (involved(b.retaliationSuspended)) b.retaliationSuspended = null;
  if (!ids.has(previous[oldTurn].id)) { b.turn = b.fighters.findIndex(f => f.id === previous[oldTurn].id); return; }
  let next = (oldTurn + 1) % previous.length;
  while (ids.has(previous[next].id)) next = (next + 1) % previous.length;
  if (next <= oldTurn) b.round++;
  b.turn = b.fighters.findIndex(f => f.id === previous[next].id);
  if (b.active) fresh(b.fighters[b.turn]);
}

// Fields added later, for a battle that started before they existed.
function completeActive(db, f) {
  if (f.sneakAttackDice == null || f.fastHands == null) {
    const character = characterById(db, f.characterId);
    f.sneakAttackDice ??= rogueSneakDice(character);
    f.fastHands ??= fastHands(character);
  }
  if (!Object.hasOwn(f, 'attackSpellLevel')) {
    const character = characterById(db, f.characterId);
    const stats = statsFor(db, f.characterId);
    const sequence = attackSequenceProfile(character, stats, resourceState(db, f.characterId));
    const previousMax = f.maxAttacks;
    if (f.wildShape || f.form) sequence.maxAttacks = previousMax;
    else if (isMonk(character) || sequence.canBondPact) refreshCombatGear(db, f);
    Object.assign(f, sequence);
    if (f.action === 'Atak' && sequence.maxAttacks > previousMax) f.attacksLeft += sequence.maxAttacks - previousMax;
  }
  // Equipment belongs to the character under every shape.
  const own = f.form?.original ?? f, wearer = own.wildShape?.original ?? own;
  const bonus = equipmentAcBonus(defensiveEquipment(db, f.characterId));
  const change = bonus - (wearer.equipmentAcBonus ?? 0);
  if (!change) return;
  if (wearer.ac != null) wearer.ac += change;
  wearer.equipmentAcBonus = bonus;
}
function completeOlder(db, f) {
  if (f.rageProfile?.worldTree !== undefined && Object.hasOwn(f, 'species') && Object.hasOwn(f, 'bard') && f.fighter) return;
  const character = characterById(db, f.characterId);
  if (!character) return;
  const stats = statsFor(db, f.characterId);
  if (f.rageProfile?.worldTree === undefined) {
    const summary = statisticsSummary(character, stats), traits = characterTraits(character, stats);
    Object.assign(f, { rageProfile: rageProfile(character), proficiency: summary.proficiency, strengthScore: stats.values.str, strengthModifier: summary.abilities.str.modifier, attackAbilityModifiers: Object.fromEntries(Object.entries(summary.abilities).map(([id, a]) => [id, a.modifier])), epicBoons: traits.feats.filter(name => name.startsWith('Boon of ')), epicOffense: traits.feats.includes('Boon of Irresistible Offense'), epicOffenseScore: stats.values[(stats.levelFeats ?? []).find(e => e.name === 'Boon of Irresistible Offense')?.ability ?? 'str'], epicNightSpirit: traits.feats.includes('Boon of the Night Spirit') });
    if (f.rage && !f.rage.id) f.rage.id = randomUUID();
  }
  if (!Object.hasOwn(f, 'species')) {
    const traits = characterTraits(character, stats);
    Object.assign(f, { species: character.species, speciesCon: stats.values.con == null ? null : Math.floor((stats.values.con - 10) / 2), speciesCha: stats.values.cha == null ? null : Math.floor((stats.values.cha - 10) / 2), damageResistances: traits.damageResistances, poisonConditionImmune: Boolean(landWard(character, stats.spells.choices)), sleepImmune: traits.sleepImmune, carryingCapacity: traits.carryingCapacity, creatureType: traits.creatureType, speciesEffects: resourceState(db, f.characterId).speciesEffects ?? {} });
  }
  if (!Object.hasOwn(f, 'bard')) f.bard = bardResources(character, statisticsSummary(character, stats).abilities.cha.modifier, resourceState(db, f.characterId));
  if (!f.fighter) {
    const ability = stats.values.con;
    for (const attack of f.attacks ?? []) if (!Object.hasOwn(attack, 'mastery') && /^[1-9]\d*$/.test(attack.id)) {
      const weapon = db.prepare('SELECT w.id, w.mastery FROM character_items i JOIN weapon_catalog w ON w.id = i.weapon_id WHERE i.id = ? AND i.character_id = ?').get(Number(attack.id), f.characterId);
      attack.mastery = weapon && stats.choices?.weaponMastery?.includes(weapon.id) ? weapon.mastery : null;
    }
    const profile = fighterProfile(character, resourceState(db, f.characterId));
    f.fighter = profile;
    f.constitutionModifier = ability == null ? null : Math.floor((ability - 10) / 2);
    f.actionSurgeMax = profile.surgeMax;
    f.actionSurgeUses = profile.surgeUses;
  }
}

// The saved battle in the form that the current code expects, or null.
export function readBattle(db, sessionId, reactionsEnabled) {
  const battle = decode(db.prepare('SELECT data FROM session_battles WHERE session_id = ?').get(sessionId));
  if (!battle) return null;
  battle.reactionsEnabled = reactionsEnabled;
  battle.log = readBattleLog(db, battle);
  removeDeletedCharacters(db, battle);
  // An earlier release, put back for a while, went on without settling the order.
  if (battle.round > 1 || battle.turn > 0) { delete battle.initiativeSwaps; delete battle.initiativeTies; }
  for (const fighter of battle.fighters) if (!fighter.characterId) {
    applyMonsterDefenses(fighter, battle.monsterStatBlocks?.[fighter.monsterStatBlockId]);
  }
  checkPools(battle);
  const characters = battle.fighters.filter(f => f.characterId);
  if (battle.active) for (const f of characters) completeActive(db, f);
  for (const f of characters) completeOlder(db, f);
  return battle;
}
