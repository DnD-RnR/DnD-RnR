import { classKey, characterClasses, proficiencyBonus } from './class-levels.mjs';
import { epicBoons, epicBoonForName } from './epic-boons.mjs';
import { eligibleGeneralFeats, generalFeatForName } from './general-feats.mjs';
import { characterTraits } from './character-traits.mjs';
import { eligibleOriginFeats } from './origin-feats.mjs';

export const advancementSource = 'https://www.dndbeyond.com/sources/dnd/br-2024/creating-a-character#LevelAdvancement';
// Feats that raise one ability score by 1: general feats to 20, epic boons to 30.
export const featIncrease = name => { const feat = epicBoonForName(name); return feat ? { feat, max: 30 } : generalFeatForName(name) ? { feat: generalFeatForName(name), max: 20 } : null; };
export function hasLevelFeat(character) {
  const { class: name, level } = characterClasses(character)[0];
  return [4, 8, 12, 16, 19].includes(level)
    || classKey(name) === 'Fighter' && [6, 14].includes(level)
    || classKey(name) === 'Rogue' && level === 10;
}
export function levelFeatOptions(character, statistics) {
  const owned = new Set(characterTraits(character, statistics).feats);
  return [...eligibleOriginFeats(character), ...eligibleGeneralFeats(character, statistics), ...(characterClasses(character)[0].level >= 19 ? epicBoons : [])].filter(feat => !owned.has(feat.name) && !feat.list && !(feat.spells?.length) && !feat.cantrips?.length);
}
export function advancementPreview(character, statistics, draft) {
  const [first, ...others] = characterClasses(character);
  const gained = { ...first, level: first.level + 1, subclass: first.level === 2 ? draft.subclass || '' : first.subclass };
  const next = { ...character, level: character.level + 1, subclass: gained.subclass, ...(others.length && { classes: [gained, ...others] }) };
  const stats = structuredClone(statistics);
  const before = characterTraits(character, statistics);
  const increases = draft.increases ?? {};
  if (hasLevelFeat(next) && (draft.featMode !== 'feat' || featIncrease(draft.feat))) {
    for (const id of ['str', 'dex', 'con', 'int', 'wis', 'cha']) {
      if (Number.isInteger(stats.values[id])) stats.values[id] += Number(increases[id]) || 0;
    }
  }
  if (hasLevelFeat(next) && draft.featMode === 'feat' && draft.feat) {
    stats.levelFeats = [...(stats.levelFeats ?? []), { name: draft.feat, level: next.level, ...(featIncrease(draft.feat) ? { ability: Object.keys(increases).find(id => increases[id]) } : {}) }];
  }
  if (gained.level === 20) {
    const ids = { Barbarian: ['str', 'con'], Monk: ['dex', 'wis'] }[classKey(gained.class)] ?? [];
    for (const id of ids) if (Number.isInteger(stats.values[id])) stats.values[id] = Math.max(stats.values[id], Math.min(25, stats.values[id] + 4));
  }
  stats.traits = draft.traits ?? stats.traits;
  stats.spells = draft.spells ?? stats.spells;
  stats.choices = draft.choices ?? stats.choices;
  const after = characterTraits(next, stats);
  const oldCon = Number.isInteger(statistics.values.con) ? Math.floor((statistics.values.con - 10) / 2) : null;
  const newCon = Number.isInteger(stats.values.con) ? Math.floor((stats.values.con - 10) / 2) : null;
  const previousMaxHp = statistics.values.maxHp ?? before.firstLevelMaxHp;
  let hpStatsError = null;
  if (oldCon === null) hpStatsError = 'Przed awansem uzupełnij Kondycję w zakładce Statystyki.';
  else if (!Number.isInteger(previousMaxHp) || previousMaxHp < 1) hpStatsError = 'Przed awansem uzupełnij maksymalne PW w zakładce Statystyki.';
  const die = before.hitDie;
  const roll = draft.hpMode === 'roll' ? draft.hpRoll : die ? die / 2 + 1 : null;
  const hpGain = oldCon === null || newCon === null || !Number.isInteger(roll) ? null
    : Math.max(1, roll + oldCon) + next.level * (newCon - oldCon) + after.hpBonus - before.hpBonus;
  if (!hpStatsError && hpGain !== null) {
    stats.values.maxHp = previousMaxHp + hpGain;
    if (Number.isInteger(stats.values.hp)) {
      stats.values.hp = Math.max(0, Math.min(stats.values.maxHp, stats.values.hp + hpGain));
    }
  }
  // Each level grants one more, unspent Hit Die. An empty field stays empty.
  if (Number.isInteger(stats.values.hitDice)) stats.values.hitDice = Math.min(next.level, stats.values.hitDice + 1);
  stats.proficiency = proficiencyBonus(next.level);
  const known = new Set(before.features.map(f => `${f.source}:${f.name}`));
  return { character: next, statistics: stats, previousMaxHp, hpStatsError, hpGain, hitDie: die, features: after.features.filter(f => !known.has(`${f.source}:${f.name}`)) };
}
