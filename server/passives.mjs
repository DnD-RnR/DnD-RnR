import { classLevel } from '../shared/class-levels.mjs';
import { isIncapacitated } from '../shared/conditions.mjs';
import { check } from '../shared/errors.mjs';
import { sameSide } from '../shared/sides.mjs';
import { characterById } from './characters.mjs';
import { place, standsTogether } from './reactions/facts.mjs';
import { displaced, keepNearRage, standing, standsInside } from './standing.mjs';

// Features that always work and never ask. They are read from the sheet around every
// action, so a battle that began before a feature existed or before a level was
// gained has them too. A new one needs a line here and the place that reads it.
const passives = {
  // Evasion: nothing after a successful DEX save for half, half after a failed one.
  evasion: c => classLevel(c, 'Monk') >= 7 || classLevel(c, 'Rogue') >= 7 || undefined,
  // Cunning Action: Dash, Disengage and Hide as a Bonus Action.
  cunningAction: c => classLevel(c, 'Rogue') >= 2 || undefined,
  radiantStrikes: c => classLevel(c, 'Paladin') >= 11 || undefined,
  aura(c, f) {
    const level = classLevel(c, 'Paladin');
    if (level < 6) return undefined;
    return { feet: level >= 18 ? 30 : 10, ...(f.attackAbilityModifiers?.cha != null && { save: Math.max(1, f.attackAbilityModifiers.cha) }), ...(level >= 10 && { courage: true }) };
  },
};

// Who stands in the aura, see standing.mjs. When nobody knows, it still counts that the
// GM has said that everybody stands together.
const inAura = (b, source, f) => f === source || sameSide(source, f)
  && (standsInside(b, place(b, source.id), source.auraRuling, f) ?? standsTogether(b, source, f, source.aura.feet));
export const auraMembers = (b, source) => b.fighters.filter(f => inAura(b, source, f));
// Whom the GM has placed once, and who has moved since then or whose Paladin has.
export const auraToConfirm = (b, source) => displaced(b, place(b, source.id), source.auraRuling, b.fighters.filter(f => f !== source && f.deathFailures < 3 && sameSide(source, f)
  && !standsTogether(b, source, f, source.aura.feet)));
const auraWorks = f => Boolean(f.aura) && f.hp > 0 && !isIncapacitated(f);

export function syncPassives(db, b) {
  for (const f of b.fighters) if (f.characterId) {
    const character = characterById(db, f.characterId);
    for (const [key, read] of Object.entries(passives)) set(f, key, character && !f.form ? read(character, f) : undefined);
  }
  for (const f of b.fighters) if (!f.characterId || f.form) set(f, 'keenSight', monsterSight(b.monsterStatBlocks?.[f.monsterStatBlockId]));
  for (const f of b.fighters) keepNearRage(b, f);
  const sources = b.fighters.filter(auraWorks);
  for (const f of b.fighters) {
    const near = sources.filter(source => inAura(b, source, f));
    // Auras of several Paladins do not add up: the best one counts.
    const best = near.filter(source => source.aura.save).sort((a, c) => c.aura.save - a.aura.save)[0];
    set(f, 'auraSave', best && { bonus: best.aura.save, name: best.name });
    set(f, 'auraCourage', near.some(source => source.aura.courage) || undefined);
  }
}
// Blindsight or Truesight of a monster, in feet, from its card.
const monsterSight = card => Math.max(card?.senses?.blindsight ?? 0, card?.senses?.truesight ?? 0) || undefined;
function set(f, key, value) { if (value === undefined) delete f[key]; else f[key] = value; }

// The GM says who stands in the aura now.
export function setAuraMembers({ db, b, body, gm, log }) {
  const f = b.fighters.find(other => other.id === body.actorId);
  check(gm && f?.aura, 'Osoby w aurze wskazuje MG.');
  check(Array.isArray(body.targetIds) && new Set(body.targetIds).size === body.targetIds.length && body.targetIds.every(id => b.fighters.some(other => other.id === id && other !== f && sameSide(f, other))), 'Wybierz sojuszników w aurze.');
  f.auraRuling = standing(b, place(b, f.id), b.fighters.filter(other => other !== f && sameSide(f, other)), body.targetIds);
  syncPassives(db, b);
  log(b, `${f.name}: aura obejmuje teraz: ${auraMembers(b, f).map(other => other.name).join(', ')}.`);
}
