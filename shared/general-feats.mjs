import { characterClasses, classLevel } from './class-levels.mjs';
// General feats of the 2024 rules that the application settles. Descriptions
// are our own. Each raises one ability score by 1, up to 20.
const entry = (id, name, abilities, description, meets) => ({ id: `feat-${id}`, name, category: 'General', source: "Player's Handbook 2024", group: 'General', description,
  url: `https://dnd2024.wikidot.com/feat:${id}`, humanOnly: false, repeatable: false, spells: [], spellAbility: false, abilityIncrease: 1, abilities, meets });
const score = (stats, ...ids) => ids.some(id => (stats.values?.[id] ?? 0) >= 13);
const casts = character => ['Bard', 'Cleric', 'Druid', 'Paladin', 'Ranger', 'Sorcerer', 'Warlock', 'Wizard'].some(name => classLevel(character, name))
  || characterClasses(character).some(entry => ['Eldritch Knight', 'Arcane Trickster'].includes(entry.subclass));
export const generalFeats = [
  entry('defensive-duelist', 'Defensive Duelist', ['dex'], 'Wymaga Zręczności 13. Z bronią finezyjną w ręku: reakcją po trafieniu wręcz dodajesz premię z biegłości do KP przeciw atakom wręcz do początku swojej następnej tury.', (c, stats) => score(stats, 'dex')),
  entry('polearm-master', 'Polearm Master', ['dex', 'str'], 'Wymaga Siły albo Zręczności 13. Pole Strike: po ataku kosturem, włócznią albo ciężką bronią o zwiększonym zasięgu akcja dodatkowa na cios drugim końcem (1k4). Reactive Strike: reakcją atakujesz istotę, która wchodzi w zasięg takiej broni.', (c, stats) => score(stats, 'str', 'dex')),
  entry('sentinel', 'Sentinel', ['str', 'dex'], 'Wymaga Siły albo Zręczności 13. Atak okazyjny także po Wycofaniu istoty obok i po jej trafieniu w kogoś innego. Trafienie atakiem okazyjnym zmniejsza szybkość celu do 0 do końca tury.', (c, stats) => score(stats, 'str', 'dex')),
  entry('war-caster', 'War Caster', ['int', 'wis', 'cha'], 'Wymaga zdolności rzucania czarów. Ułatwienie rzutów na utrzymanie koncentracji; zamiast ataku okazyjnego możesz rzucić czar z czasem jednej akcji na samą uciekającą istotę; komponenty somatyczne z zajętymi rękami.', casts),
];
export const generalFeatForName = name => generalFeats.find(f => f.name === name);
export const eligibleGeneralFeats = (character, stats) => character.level < 4 ? [] : generalFeats.filter(f => f.meets(character, stats));
