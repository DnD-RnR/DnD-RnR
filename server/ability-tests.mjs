import { characterById } from './characters.mjs';
import { dodgeSaveAdvantage } from './dodge.mjs';
import { check } from '../shared/errors.mjs';
import { primalSkills, barbarianSaveAdvantage, brutalSaveDisadvantage } from '../shared/barbarian.mjs';
import { speciesSaveAdvantage } from '../shared/species.mjs';
import { conditionCheckAdvantage, conditionCheckDisadvantage, conditionSaveAdvantage, conditionSaveDisadvantage, socialAdvantage } from '../shared/conditions.mjs';
import { characterTraits } from '../shared/character-traits.mjs';
import { hexDisadvantage } from '../shared/warlock.mjs';
import { strongestEffects, timedSkillBonus } from '../shared/timed-effects.mjs';
import { hasSpellCondition } from './spell-conditions.mjs';
import { statisticsSummary } from './statistics-summary.mjs';
import definitions from '../shared/statistics.json' with { type: 'json' };

const knowledgeSkills = ['history', 'medicine'];

// The modifier of an ability check or a saving throw of a character.
export function testBonus(db, f, body) {
  const c = characterById(db, f.characterId);
  const stored = JSON.parse(db.prepare('SELECT data FROM character_statistics WHERE character_id = ?').get(f.characterId).data);
  const s = statisticsSummary(c, stored), save = body.kind === 'saving-throw';
  const skill = save ? null : definitions.skills.find(skill => skill.id === body.skill);
  const ability = body.primal === true ? 'str' : skill?.ability ?? body.ability;
  check(definitions.abilities.some(a => a.id === ability), 'Wybierz cechę.');
  if (body.primal) check(!save && f.rage && f.rageProfile?.primalKnowledge && primalSkills.includes(body.skill), 'Primal Knowledge jest niedostępne.');
  let bonus = save ? f.saves[ability] : skill ? s.skills[skill.id] : s.abilities[ability].modifier;
  if ((f.wildShape || f.form) && !save) bonus = skill ? f.formSkills[skill.id] : f.formAbilities[ability];
  if (body.primal) {
    const traits = characterTraits(c, stored), extra = traits.skillBonuses[skill.id];
    check(s.abilities.str.modifier != null && extra != null, 'Uzupełnij Siłę postaci.');
    bonus = s.abilities.str.modifier + s.proficiency * traits.effectiveSkills[skill.id] + extra;
  }
  check(bonus != null, 'Uzupełnij cechę postaci.');
  if (skill) bonus += timedSkillBonus(f, skill.id);
  return { skill, ability, bonus };
}
// Arcane Undertaker, Knowledge from the Dead: an optional 1d4, thrown with the d20.
export function knowledgeBonus(db, f, skill, rolled) {
  if (rolled == null) return 0;
  const character = characterById(db, f.characterId);
  const stored = JSON.parse(db.prepare('SELECT data FROM character_statistics WHERE character_id = ?').get(f.characterId).data);
  check(!f.form && Number.isInteger(rolled) && rolled >= 1 && rolled <= 4 && knowledgeSkills.includes(skill?.id) && characterTraits(character, stored).feats.includes('Arcane Undertaker'), 'Knowledge from the Dead dodaje 1k4 do testu Historii lub Medycyny.');
  return rolled;
}
// Advantage and Disadvantage that follow from the state of the battle.
export function testModes(b, f, ability, skill, body) {
  if (body.kind === 'saving-throw') return {
    advantage: Boolean(speciesSaveAdvantage(f, ability, body.condition) || barbarianSaveAdvantage(f, ability) || conditionSaveAdvantage(f, ability) || dodgeSaveAdvantage(f, ability)),
    disadvantage: Boolean(hexDisadvantage(b, f, ability, true) || hasSpellCondition(f, 'enfeebled') && ability === 'str' || brutalSaveDisadvantage(f) || conditionSaveDisadvantage(f, ability)),
  };
  return {
    advantage: Boolean((f.rage || f.speciesEffects?.large) && ability === 'str' || f.species === 'Goliat (Goliath)' && body.escapeGrapple === true || conditionCheckAdvantage(f, ability)
      || f.fighter?.athlete && skill?.id === 'athletics' && ability === 'str' || socialAdvantage(f, b.fighters.find(t => t.id === body.socialTargetId)) || ability === 'cha' && strongestEffects(f.timedEffects).some(e => e.spellId === 'living-legend')),
    disadvantage: Boolean(hexDisadvantage(b, f, ability, false) || hasSpellCondition(f, 'enfeebled') && ability === 'str' || conditionCheckDisadvantage(f, ability, skill?.id)
      || body.skill === 'perception' && body.requiresSight && body.lightlyObscured === true),
  };
}
