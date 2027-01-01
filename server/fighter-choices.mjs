import { firstClass, classLevel } from '../shared/class-levels.mjs';
import { additionalFightingStyleValid } from '../shared/fighting-style.mjs';
import { weaponMasteryCount, weaponMasteryReplacementCount, weaponMasterySwapsOne } from '../shared/weapon-mastery.mjs';
import { resourceState } from './spell-resources.mjs';

const isPaladin = character => classLevel(character, 'Paladin') > 0;
const tracksFighterChoices = character => classLevel(character, 'Fighter') || isPaladin(character) || weaponMasteryCount(character) > 0;
const styleLevel = character => classLevel(character, 'Fighter') || classLevel(character, 'Paladin') || firstClass(character).level;
const levelsStyle = character => classLevel(character, 'Fighter') || isPaladin(character);

// Progression metadata is server-owned and survives full statistics updates.
export function fighterChoiceUpdate(db, character, previous, choices) {
  const old = previous?.choices ?? {};
  const prior = previous?.fighterChoices ?? {};
  const style = choices.fightingStyle ?? '';
  const additional = choices.additionalFightingStyle ?? '';
  if (!additionalFightingStyleValid(character, style, additional)) return { error: 'Champion od 7. poziomu: wybierz drugi, inny Fighting Style.' };
  if (!tracksFighterChoices(character)) return { history: previous?.fighterChoices };
  if (isPaladin(character) && style && previous?.spells?.choices?.style === 'magic') return { error: 'Blessed Warrior zastępuje Fighting Style.' };
  const before = old.weaponMastery ?? [];
  const after = choices.weaponMastery ?? [];
  const history = { ...prior };
  const changed = style !== (old.fightingStyle ?? '');
  const changedAdditional = additional !== (old.additionalFightingStyle ?? '');
  const replacements = Number(Boolean(old.fightingStyle && changed)) + Number(Boolean(old.additionalFightingStyle && changedAdditional));
  if (levelsStyle(character) && replacements && (replacements > 1 || isPaladin(character) || styleLevel(character) <= (prior.styleLevel ?? styleLevel(character)))) {
    return { error: 'Fighting Style można zmienić raz, przy zdobyciu poziomu wojownika.' };
  }
  if (changed || changedAdditional) history.styleLevel = styleLevel(character);
  else history.styleLevel ??= styleLevel(character);
  const removed = weaponMasteryReplacementCount(before, after);
  if (removed) {
    const lastLongRest = resourceState(db, character.id).lastLongRest;
    const added = after.filter(id => !before.includes(id)).length;
    if ((weaponMasterySwapsOne(character) && (removed !== 1 || added !== 1)) || !lastLongRest || lastLongRest <= (prior.masteryRest ?? 0)) {
      return { error: weaponMasterySwapsOne(character) ? 'Po długim odpoczynku możesz wymienić jedną broń Weapon Mastery.' : 'Bronie Weapon Mastery możesz zmienić raz po każdym długim odpoczynku.' };
    }
    history.masteryRest = lastLongRest;
  }
  return { history };
}
