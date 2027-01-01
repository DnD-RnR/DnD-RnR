import { characterById } from '../characters.mjs';
import { classLevel, subclassLevel } from '../../shared/class-levels.mjs';
import { characterTraits } from '../../shared/character-traits.mjs';
import { hasTimedModifier } from '../../shared/timed-effects.mjs';
import { check } from '../../shared/errors.mjs';
import { isIncapacitated } from '../../shared/conditions.mjs';
import { selectedFightingStyles } from '../../shared/fighting-style.mjs';
import { masterIn, polearm, statsFor } from '../battle/fighters.mjs';
import { isParty } from '../../shared/sides.mjs';
import { resourceState, saveResources } from '../spell-resources.mjs';
import { hasSpellCondition } from '../spell-conditions.mjs';
import { changePool, poolsOf } from '../../shared/class-pools.mjs';
import { context } from './flow.mjs';
import { hasMark } from './marks.mjs';

export const byId = id => context().b.fighters.find(f => f.id === id);
export const currentFighter = () => { const { b } = context(); return b.fighters[b.turn]; };
export const alive = f => Boolean(f) && f.hp > 0 && !(f.deathFailures >= 3);

// What reactions need from the character sheet. Read once per step.
// In the shape of a beast nothing of it works.
export function sheet(f) {
  if (!f?.characterId || f.form) return null;
  const ctx = context();
  ctx.sheets ??= new Map();
  if (!ctx.sheets.has(f.characterId)) {
    const c = characterById(ctx.db, f.characterId);
    const stats = statsFor(ctx.db, f.characterId), traits = characterTraits(c, stats);
    ctx.sheets.set(f.characterId, { character: c, level: c.level, stats,
      feats: traits.feats ?? [], invocations: stats.traits?.invocations ?? [], styles: selectedFightingStyles(stats.choices) });
  }
  return ctx.sheets.get(f.characterId);
}
// Weapons in hand. A beast form holds nothing.
export function held(f) {
  const own = !f.wildShape && sheet(f);
  if (!own) return [];
  return own.held ??= context().db.prepare(`SELECT i.id AS itemId, w.id AS weaponId, w.type, w.properties FROM character_items i JOIN weapon_catalog w ON w.id = i.weapon_id
    WHERE i.character_id = ? AND i.equipped = 1`).all(f.characterId).map(item => ({ id: String(item.itemId), weaponId: item.weaponId, ranged: item.type === 'dystansowa', properties: JSON.parse(item.properties) }));
}
const has = (weapon, property) => weapon.properties.some(name => name.startsWith(property));
export const holdsFinesse = f => held(f).some(weapon => has(weapon, 'finezyjna'));
export const holdsShield = f => !f.wildShape && f.equipmentShieldBonus > 0;
export const polearms = f => held(f).filter(weapon => polearm({ id: weapon.weaponId, type: weapon.ranged ? 'dystansowa' : 'biała', properties: weapon.properties })).map(weapon => weapon.id);
export function isClass(f, name, level = 1, subclass = null) {
  const own = sheet(f);
  return Boolean(own && (subclass ? subclassLevel(own.character, subclass) : classLevel(own.character, name)) >= level);
}
export const hasFeat = (f, name) => Boolean(sheet(f)?.feats.includes(name));
export const mod = (f, ability) => f.attackAbilityModifiers?.[ability] ?? 0;
export const spellDc = (f, ability) => 8 + f.proficiency + mod(f, ability);
// Dice of Bardic Inspiration. The battle keeps the maximum, the character what is spent.
export const bardicDice = f => f.bard ? { die: f.bard.die, remaining: Math.max(0, f.bard.max - (resources(f).bardicSpent ?? 0)) } : { die: 0, remaining: 0 };
export function spendBardic(f) {
  check(bardicDice(f).remaining > 0, 'Brak użyć Bardic Inspiration.');
  resources(f, state => { state.bardicSpent = (state.bardicSpent ?? 0) + 1; });
}

// Resources of a character: the callback may change them and says if it did.
export function resources(f, change) {
  const { db } = context(), state = resourceState(db, f.characterId);
  if (!change) return state;
  const result = change(state);
  saveResources(db, f.characterId, state);
  return result;
}

// A counted ability from shared/class-pools.mjs, or null when the creature has none.
export function pool(f, id) {
  const own = sheet(f);
  return own ? poolsOf({ character: own.character, modifiers: f.attackAbilityModifiers ?? {}, feats: own.feats }, resources(f)).find(pool => pool.id === id) ?? null : null;
}
export function spendPool(f, id, count = 1) {
  check(pool(f, id)?.remaining >= count, 'Brak dostępnych użyć tej zdolności.');
  resources(f, state => changePool(state, id, count));
}
// Everybody on the same side: characters with the creatures they have summoned, or monsters.
// One under Dominate stands with the caster.
const side = f => isParty(masterIn(context().b, f) ?? f);
export const allies = (a, c) => a === c || side(a) === side(c);
export { isParty };
// Outside a battle there are no turns, so nobody acts on their own one.
export const turnKey = () => { const { b } = context(); return `${b.round}:${b.scene ? 'scene' : currentFighter().id}`; };
// Who orders things that happen at the same time; without turns it is the GM.
export const orderedBy = () => context().b.scene ? null : currentFighter().id;
// Uses up the reaction. Whoever offers it has checked that it is free.
export function react(f, name) {
  check(canReact(f), 'Reakcja jest niedostępna.');
  f.reaction = name;
}

export const reactionsBlocked = f => !alive(f) || Boolean(f.knockedOut) || isIncapacitated(f) || hasTimedModifier(f, 'slow') || hasTimedModifier(f, 'confusion') || hasSpellCondition(f, 'no-reactions') || hasMark(f, 'no-reactions');
export const canReact = f => !f?.reaction && !reactionsBlocked(f);
export const canSpeakSpells = f => !f.rage && !f.wildShape && !f.form;
