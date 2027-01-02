import { gainTempHp, poolEnded } from '../shared/temp-hp.mjs';
import { sheetSource, storeTempHp } from './temp-hp-sheet.mjs';
import { RuleError } from '../shared/errors.mjs';
import { randomUUID } from 'node:crypto';
import { activeBattleForCharacter } from './active-battle.mjs';
import { takeDeathWard } from './death-ward.mjs';
import { damageTypeName } from '../shared/warlock.mjs';
import { resourceState, saveResources } from './spell-resources.mjs';
import { beastHp, strongestEffects, timedDefinition, timedHpBonus, timedSeconds } from '../shared/timed-effects.mjs';
import { endConcentration } from './concentration.mjs';
import { isIncapacitated } from '../shared/conditions.mjs';

export function hasteLethargy(b, target, seconds = 6) {
  if (!Number.isInteger(b?.round) || !target.id) b = null;
  const index = b?.fighters.findIndex(f => f.id === target.id) ?? -1;
  return { id: randomUUID(), castingId: randomUUID(), spellId: 'haste-lethargy', name: 'Haste — letarg', dismissible: false,
    sourceCharacterId: target.characterId, sourceFighterId: target.id, sourceInitiative: target.initiative,
    modifiers: { condition: 'incapacitated', speedZero: true }, createdAt: Date.now(), remainingSeconds: seconds,
    expiresAt: Date.now() + seconds * 1000, sessionId: b?.sessionId, battleStartedAt: b?.startedAt,
    endRound: b ? b.round + (index <= b.turn ? 1 : 0) : null, endPhase: 'end', nextTargetTurn: true };
}

export function effectActive(db, effect, b = null) {
  if (effect.modifiers.armorOfAgathys) {
    const target = b?.fighters.find(f => f.id === effect.sourceFighterId || f.characterId && f.characterId === effect.sourceCharacterId);
    const tempHp = target ? target.tempHp : effect.sourceCharacterId ? JSON.parse(db.prepare('SELECT data FROM character_statistics WHERE character_id = ?').get(effect.sourceCharacterId)?.data ?? '{}').values?.tempHp : 0;
    if (!(tempHp > 0)) return false;
  }
  if (effect.endRound == null && effect.remainingSeconds == null) { /* An instantaneous spell can impose an indefinite condition. */ }
  else if (b && effect.battleStartedAt === b.startedAt && effect.sessionId === b.sessionId) {
    const sourceIndex = b.fighters.findIndex(f => f.characterId === effect.sourceCharacterId);
    if (b.round > effect.endRound || b.round === effect.endRound && (sourceIndex < 0 ? b.fighters[b.turn].initiative < effect.sourceInitiative : effect.endPhase === 'end' ? b.turn > sourceIndex : b.turn >= sourceIndex)) return false;
  } else if ((effect.remainingSeconds ?? Math.ceil((effect.expiresAt - Date.now()) / 1000)) <= 0) return false;
  // War God's Blessing: no concentration, but the caster has to stay able to act.
  if (effect.modifiers.tied && b?.fighters.some(f => f.characterId === effect.sourceCharacterId && (f.hp <= 0 || isIncapacitated(f)))) return false;
  if (!effect.concentrationKey) return true;
  const source = b?.fighters.find(f => f.characterId === effect.sourceCharacterId);
  if (source) return Boolean(source.concentration && source.hp > 0 && !isIncapacitated(source) && source.concentrationKey === effect.concentrationKey);
  const state = resourceState(db, effect.sourceCharacterId);
  return Boolean(state.concentration && state.concentrationKey === effect.concentrationKey);
}
const statisticsOf = (db, id) => JSON.parse(db.prepare('SELECT data FROM character_statistics WHERE character_id = ?').get(id)?.data ?? 'null');
// The form of a character outside a battle. Only reads, so an effect that has just run
// out does not change the version that the page has sent.
export function formOnSheet(db, id) {
  const [form] = strongestEffects((resourceState(db, id, { persistDefault: false }).activeEffects ?? []).filter(e => e.modifiers.form && effectActive(db, e)));
  return form && statisticsOf(db, id)?.values.tempHp > 0 ? form : null;
}
export function characterTimedEffects(db, id, b = null) {
  const state = resourceState(db, id, { persistDefault: false });
  // In a battle server/transformations.mjs looks after the Temporary Hit Points of a form.
  let sheet = b ? null : statisticsOf(db, id);
  if (!state.activeEffects?.length && !state.activeHpBonus && !sheet?.tempHpSource) return [];
  if (!b) b = activeBattleForCharacter(db, id);
  if (b) sheet = null;
  const wearingArmor = (state.activeEffects ?? []).some(e => e.modifiers.mageArmor) && Boolean(db.prepare("SELECT 1 FROM character_items i JOIN armor_catalog a ON a.id = i.armor_id WHERE i.character_id = ? AND i.equipped = 1 AND a.category != 'shield'").get(id));
  let effects = (state.activeEffects ?? []).filter(e => !(wearingArmor && e.modifiers.mageArmor) && effectActive(db, e, b));
  if (sheet) {
    // Asked about the pool and not about the effect, which may be gone from the list by now.
    const source = sheetSource(db, id, sheet), ended = poolEnded(source, effects);
    if (ended || source !== sheet.tempHpSource) {
      storeTempHp(db, id, sheet, { tempHp: ended ? 0 : sheet.values.tempHp, tempHpSource: source });
      db.prepare('UPDATE character_statistics SET data = ? WHERE character_id = ?').run(JSON.stringify(sheet), id);
    }
    // The spell ends early on a target without Temporary Hit Points.
    if (!(sheet.values.tempHp > 0)) effects = effects.filter(e => !e.modifiers.form);
  }
  if (state.activeEffects?.some(e => e.spellId === 'haste') && !effects.some(e => e.spellId === 'haste')) {
    if (state.hasteLethargySeconds !== 0) effects.push(hasteLethargy(b, b?.fighters.find(f => f.characterId === id) ?? { characterId: id }, state.hasteLethargySeconds ?? 6));
    delete state.hasteLethargySeconds;
  }
  let concentrationCleared = false;
  if (state.concentration && isIncapacitated({ timedEffects: effects })) {
    state.concentration = null; state.concentrationKey = null; state.concentrationRemainingSeconds = null;
    concentrationCleared = true;
  }
  const hpBonus = timedHpBonus(effects), delta = hpBonus - (state.activeHpBonus ?? 0);
  if (concentrationCleared || effects.length !== (state.activeEffects ?? []).length || effects.some(e => !state.activeEffects?.some(old => old.id === e.id)) || state.activeEffects?.some(e => !effects.some(now => now.id === e.id)) || delta) {
    if (delta) {
      const row = db.prepare('SELECT data FROM character_statistics WHERE character_id = ?').get(id);
      if (row) {
        const stats = JSON.parse(row.data);
        if (stats.values.hp != null) {
          const hpBefore = stats.values.hp;
          stats.values.hp = Math.max(0, stats.values.hp + delta);
          if (hpBefore > 0 && stats.values.hp === 0 && takeDeathWard(effects)) stats.values.hp = 1;
          if (stats.values.hp === 0) { state.concentration = null; state.concentrationKey = null; state.concentrationRemainingSeconds = null; }
        }
        db.prepare('UPDATE character_statistics SET data = ? WHERE character_id = ?').run(JSON.stringify(stats), id);
      }
    }
    state.activeEffects = effects; state.activeHpBonus = hpBonus; saveResources(db, id, state);
  }
  return effects;
}
export function bindTimedEffects(db, b) {
  for (const f of b.fighters.filter(f => f.characterId)) {
    const state = resourceState(db, f.characterId);
    for (const e of state.activeEffects ?? []) {
      delete e.lastSaveRound;
      if (e.remainingSeconds == null && e.endRound == null) { e.sessionId = b.sessionId; e.battleStartedAt = b.startedAt; continue; }
      e.endRound = e.nextTargetTurn ? b.round : b.round + Math.max(1, Math.ceil((e.remainingSeconds ?? (e.expiresAt - Date.now()) / 1000) / 6));
      e.sessionId = b.sessionId; e.battleStartedAt = b.startedAt;
    }
    if (state.activeEffects?.length) saveResources(db, f.characterId, state);
    if (f.concentration && state.concentrationRemainingSeconds != null) f.concentrationExpiresRound = b.round + Math.max(1, Math.ceil(state.concentrationRemainingSeconds / 6));
  }
}
// Temporary Hit Points that come with a spell, also outside a battle.
function spellTempHp(db, target, amount, source) {
  const row = target.characterId ? db.prepare('SELECT data FROM character_statistics WHERE character_id = ?').get(target.characterId) : null;
  const stats = row ? JSON.parse(row.data) : null;
  if (target.tempHp == null) { target.tempHp = stats?.values.tempHp ?? 0; target.tempHpSource = stats && sheetSource(db, target.characterId, stats); }
  gainTempHp(target, amount, null, source);
  if (stats) { storeTempHp(db, target.characterId, stats, target); db.prepare('UPDATE character_statistics SET data = ? WHERE character_id = ?').run(JSON.stringify(stats), target.characterId); }
}
export function applyTimedEffect(db, b, source, target, spell, level, castingId, options = {}) {
  const definition = options.withoutConcentration ? { ...timedDefinition(spell.id), concentration: false, seconds: 60, tied: true } : timedDefinition(spell.id);
  if (definition.concentration && (!source.concentration || !source.concentrationKey)) return false;
  const modifiers = { ...definition }, id = randomUUID();
  if (definition.energyProtection) {
    if (!definition.effectOptions.includes(options.effectChoice)) throw new RuleError('Wybierz Acid, Cold, Fire, Lightning albo Thunder.');
    modifiers.resistances = [damageTypeName(options.effectChoice)];
  }
  if (definition.armorOfAgathys) {
    modifiers.retaliationAmount = 5 * level; modifiers.retaliationType = options.damageType ?? 'Cold';
    spellTempHp(db, target, 5 * level, { name: spell.name });
  }
  if (definition.fireShield) {
    if (!definition.effectOptions.includes(options.effectChoice)) throw new RuleError('Wybierz ciepłą albo zimną tarczę.');
    modifiers.retaliationType = options.damageType ?? (options.effectChoice === 'warm' ? 'Fire' : 'Cold');
    modifiers.resistances = [options.effectChoice === 'warm' ? 'zimno' : 'ogień'];
  }
  if (definition.sizeChange) {
    if (!definition.effectOptions.includes(options.effectChoice)) throw new RuleError('Wybierz Enlarge albo Reduce.');
    modifiers.sizeDelta = options.effectChoice === 'enlarge' ? 1 : -1;
    modifiers.strAdvantage = modifiers.sizeDelta > 0; modifiers.strDisadvantage = modifiers.sizeDelta < 0;
  }
  if (definition.choice) {
    const choice = options.effectChoices?.[target.id] ?? options.effectChoice;
    if (!definition.effectOptions.includes(choice)) throw new RuleError('Wybierz umiejętność albo cechę, której dotyczy czar.');
    modifiers[definition.choice] = choice;
    delete modifiers.effectOptions;
    if (modifiers.form) spellTempHp(db, target, beastHp(modifiers.form), { name: spell.name, effectId: id });
  }
  if (definition.conditionOptions) modifiers.condition = options.condition;
  let seconds = timedSeconds(definition, level), endPhase = definition.endPhase;
  if (definition.hpThreshold != null && target.hp > definition.hpThreshold) {
    modifiers.condition = null; modifiers.repeatSave = null; modifiers.speedZero = true; seconds = 6; endPhase = 'start';
  }
  if (definition.hpBonus) modifiers.hpBonus += (level - spell.level) * (definition.hpPerLevel ?? 0);
  const effect = { id, castingId, spellId: spell.id, name: spell.name, dismissible: definition.dismissible !== false, sourceName: source.name, sourceCharacterId: source.characterId, sourceFighterId: source.id, sourceInitiative: source.initiative, concentrationKey: definition.concentration ? source.concentrationKey : null, level, potency: modifiers.hpBonus ?? modifiers.retaliationAmount ?? 0, modifiers, dc: options.dc, createdAt: Date.now(), remainingSeconds: seconds, expiresAt: seconds == null ? null : Date.now() + seconds * 1000, sessionId: b.sessionId, battleStartedAt: b.startedAt, endRound: seconds == null ? null : b.round + seconds / 6, endPhase };
  // The caster's own numbers, for what the effect lets its owner do later.
  if (definition.spheres) effect.remaining = definition.spheres + level - spell.level;
  for (const key of ['attack', 'ability', 'castTurn']) if (options[key] != null) effect[key] = options[key];
  if (target.characterId) {
    const state = resourceState(db, target.characterId); state.activeEffects = [...(state.activeEffects ?? []), effect]; saveResources(db, target.characterId, state);
  } else target.timedEffects = [...(target.timedEffects ?? []), effect];
}
export function syncTimedEffects(db, b, persistVitals, settling = false) {
  let lostConcentration = false;
  for (const f of b.fighters) {
    const effects = f.characterId ? characterTimedEffects(db, f.characterId, b) : (f.timedEffects ?? []).filter(e => effectActive(db, e, b));
    if (!f.characterId && f.timedEffects?.some(e => e.spellId === 'haste') && !effects.some(e => e.spellId === 'haste')) effects.push(hasteLethargy(b, f));
    const bonus = timedHpBonus(effects), delta = bonus - (f.appliedTimedHpBonus ?? 0);
    if (delta) {
      const hpBefore = f.hp;
      f.maxHp += delta; f.hp = Math.max(0, f.hp + delta);
      if (f.hp === 0 && f.characterId) {
        const saved = JSON.parse(db.prepare('SELECT data FROM character_statistics WHERE character_id = ?').get(f.characterId)?.data ?? '{}');
        f.hp = saved.values?.hp ?? 0;
      } else if (hpBefore > 0 && f.hp === 0 && delta < 0 && takeDeathWard(effects)) f.hp = 1;
      if (f.hp === 0 && f.concentration) { endConcentration(db, f); lostConcentration = true; }
      if (persistVitals) persistVitals(db, f);
    }
    f.appliedTimedHpBonus = bonus; f.timedEffects = effects;
  }
  if (lostConcentration && !settling) syncTimedEffects(db, b, persistVitals, true);
}
export function releaseTimedEffects(db, b) {
  for (const f of b.fighters.filter(f => f.characterId)) {
    const state = resourceState(db, f.characterId);
    let changed = false;
    if (f.concentration && state.concentrationKey === f.concentrationKey && f.concentrationExpiresRound != null) {
      const partialRound = f.concentrationExpiresRound === b.round && b.turn < b.fighters.indexOf(f) ? 1 : 0;
      state.concentrationRemainingSeconds = Math.max(partialRound, f.concentrationExpiresRound - b.round) * 6; changed = true;
    }
    for (const e of state.activeEffects ?? []) {
      if (e.battleStartedAt !== b.startedAt || e.sessionId !== b.sessionId) continue;
      if (e.endRound == null) { e.battleStartedAt = null; changed = true; continue; }
      const sourceIndex = b.fighters.findIndex(source => source.characterId === e.sourceCharacterId);
      const partialRound = e.endRound === b.round && sourceIndex >= 0 && (e.endPhase === 'end' ? b.turn <= sourceIndex : b.turn < sourceIndex) ? 1 : 0;
      e.remainingSeconds = Math.max(partialRound, e.endRound - b.round) * 6;
      e.expiresAt = Date.now() + e.remainingSeconds * 1000;
      e.battleStartedAt = null; changed = true;
    }
    if (changed) saveResources(db, f.characterId, state);
  }
}
export function advanceEffectTime(db, ids, seconds) {
  const hasteAtStart = new Map(ids.map(id => {
    const effects = (resourceState(db, id).activeEffects ?? []).filter(e => e.spellId === 'haste');
    return [id, effects.length ? Math.max(0, ...effects.filter(e => effectActive(db, e)).map(e => e.remainingSeconds ?? 60)) : null];
  }));
  for (const id of ids) {
    const state = resourceState(db, id);
    const haste = (state.activeEffects ?? []).filter(e => e.spellId === 'haste');
    if (haste.length) state.hasteLethargySeconds = Math.max(0, 6 - Math.max(0, seconds - hasteAtStart.get(id)));
    for (const effect of state.activeEffects ?? []) if (!(effect.remainingSeconds == null && effect.endRound == null)) effect.remainingSeconds = Math.max(0, (effect.remainingSeconds ?? (effect.expiresAt - Date.now()) / 1000) - seconds);
    if (state.concentrationRemainingSeconds != null) {
      state.concentrationRemainingSeconds = Math.max(0, state.concentrationRemainingSeconds - seconds);
      if (!state.concentrationRemainingSeconds) { state.concentration = null; state.concentrationKey = null; }
    }
    saveResources(db, id, state);
  }
  for (const id of ids) characterTimedEffects(db, id);
}
// What the end of an effect takes with it on the sheets of characters outside this
// battle: Temporary Hit Points of a form, Hit Points of Aid. Those in a battle have it
// settled there.
const settleSheets = (db, ids) => { for (const id of ids) characterTimedEffects(db, id); };
// Concentration has ended on the sheet: whoever its spell worked on.
export function endOnSheets(db, key) {
  if (key) settleSheets(db, db.prepare('SELECT character_id, data FROM character_spell_resources').all().filter(row => JSON.parse(row.data).activeEffects?.some(e => e.concentrationKey === key)).map(row => row.character_id));
}
export function dismissTimedEffect(db, b, source, castingId) {
  const currentKey = resourceState(db, source.characterId).concentrationKey;
  let concentrationDismissed = false;
  const rows = db.prepare('SELECT character_id, data FROM character_spell_resources').all().map(row => ({ ...row, state: JSON.parse(row.data) }));
  const selected = [...rows.flatMap(row => row.state.activeEffects ?? []), ...b.fighters.flatMap(f => f.characterId ? [] : f.timedEffects ?? [])].filter(e => e.sourceCharacterId === source.characterId && e.castingId === castingId);
  if (!selected.length) return false;
  if (selected.some(e => e.dismissible === false)) return false;
  const changed = [];
  for (const row of rows) {
    const state = row.state, before = state.activeEffects ?? [];
    const effects = before.filter(e => {
      const remove = e.sourceCharacterId === source.characterId && e.castingId === castingId;
      if (remove && e.concentrationKey && e.concentrationKey === currentKey) concentrationDismissed = true;
      return !remove;
    });
    if (effects.length !== before.length) {
      if (before.some(e => e.spellId === 'haste') && !effects.some(e => e.spellId === 'haste')) effects.push(hasteLethargy(b, b.fighters.find(f => f.characterId === row.character_id) ?? { characterId: row.character_id }));
      state.activeEffects = effects; saveResources(db, row.character_id, state);
      if (!b.fighters.some(f => f.characterId === row.character_id)) changed.push(row.character_id);
    }
  }
  for (const f of b.fighters) if (!f.characterId) {
    const hadHaste = f.timedEffects?.some(e => e.spellId === 'haste');
    f.timedEffects = (f.timedEffects ?? []).filter(e => {
      const remove = e.sourceCharacterId === source.characterId && e.castingId === castingId;
      if (remove && e.concentrationKey && e.concentrationKey === currentKey) concentrationDismissed = true;
      return !remove;
    });
    if (hadHaste && !f.timedEffects.some(e => e.spellId === 'haste')) f.timedEffects.push(hasteLethargy(b, f));
  }
  if (concentrationDismissed) endConcentration(db, source);
  settleSheets(db, changed);
  return true;
}
