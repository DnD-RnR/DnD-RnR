import { randomUUID } from 'node:crypto';
import { check } from '../shared/errors.mjs';
import { chainForms, companionForms, companionSources, familiarForms, spiritTypes } from '../shared/companions.mjs';
import { gamesOf, monsterNamed, srdMonster } from './monsters.mjs';
import { casterData, proficiencyBonus, resourceState, saveResources } from './spell-resources.mjs';

// Creatures called by a character: a familiar, a homunculus and the spirits of
// summoning spells. Their record stays with the character between battles; in a
// battle each is a participant with its own Hit Points, actions and reaction,
// controlled by the owner of the character.

// A spirit tied to concentration is gone together with it.
export const companionsOf = state => [...state.companions ?? [], ...state.spirits ?? []].filter(entry => !entry.concentrationKey || entry.concentrationKey === state.concentrationKey && state.concentration);
// A version from before the spirits cannot read one and would not open the sheet. They
// have their own list, which that version neither reads nor changes when it comes back.
function storeCompanions(state, list) {
  for (const [key, own] of [['companions', list.filter(entry => entry.kind !== 'spirit')], ['spirits', list.filter(entry => entry.kind === 'spirit')]])
    if (own.length || state[key]) state[key] = own;
}
const invocations = c => c.stats.traits?.invocations ?? [];
const damagePart = (dice, sides, modifier, type) => ({ dice_count: dice, dice_type: sides, modifier, damage_type: type });
const abilityBlock = (str, dex, con, int, wis, cha) => ({ str, dex, con, int, wis, cha });
const bonuses = abilities => Object.fromEntries(Object.entries(abilities).map(([id, value]) => [id, Math.floor((value - 10) / 2)]));

function numbersOf(c, via) {
  const spell = c.spells.find(spell => spell.id === companionSources[via].spell);
  return { attack: spell?.attack ?? c.attack, dc: spell?.dc ?? c.dc, proficiency: proficiencyBonus(c.character.level) };
}
// Homunculus Servant, Eberron: Forge of the Artificer.
function homunculus(entry, { attack, proficiency }) {
  const abilities = abilityBlock(4, 15, 12, 10, 10, 7), { level } = entry;
  return { name: entry.name, hp: 5 + 5 * level, ac: 13, speed: 20, saves: Object.fromEntries(Object.entries(bonuses(abilities)).map(([id, n]) => [id, n + level])), statBlock: {
    size: 'Tiny', type: 'Construct', challengeRating: '—', xp: 0, profBonus: proficiency, abilities, initiativeModifier: 2, movement: { walk: 20, fly: 30 }, senses: { darkvision: 60 }, passivePerception: 10,
    languages: ['Telepathy 1 mile (właściciel)'], damageResistances: [], damageImmunities: ['Poison'], damageVulnerabilities: [], conditionImmunities: ['Exhaustion', 'Poisoned'],
    traits: [{ name: 'Evasion', description: 'Przy rzucie DEX o połowę obrażeń: sukces to 0, porażka to połowa. Nie działa, gdy homunkulus jest Incapacitated.' },
      { name: 'Magic Bond', description: `+${level} do testów cech i rzutów obronnych (wliczone w rzuty obronne).` }],
    actions: [{ name: 'Force Strike', description: `Melee or Ranged Attack Roll: +${attack}, reach 5 ft. or range 30 ft. Hit: 1d6 + ${level} Force damage.`,
      attack: { type: 'melee_or_ranged_weapon_attack', bonus: attack ?? 0, reach: 5, range_normal: 30 }, damage: [damagePart(1, 6, level, 'force')] }],
    bonusActions: [], reactions: [], legendaryActions: { description: '', actions: [] } } };
}
// Spirits of the summoning spells, Player's Handbook. One entry is one stat block;
// everything that grows with the slot is counted in spiritCard.
const spirits = {
  'summon-construct': {
    size: 'Medium', type: 'Construct', abilities: [18, 10, 18, 14, 11, 5], passivePerception: 10, ac: 13, level: 4, hp: () => 40, hpPerLevel: 15, movement: () => ({ walk: 30 }),
    resistances: ['Poison'], conditionImmunities: ['Charmed', 'Exhaustion', 'Frightened', 'Paralyzed', 'Poisoned'], strike: { name: 'Slam', sides: 8, bonus: 4, type: 'Bludgeoning' },
    traits: {
      clay: [{ name: 'Berserk Lashing (reakcja)', description: 'Po obrażeniach od istoty: Slam przeciw niej, a gdy to niemożliwe, ruch do połowy szybkości w jej stronę bez ataków okazyjnych.' }],
      metal: [{ name: 'Heated Body', description: 'Kto trafi ducha atakiem wręcz albo zaczyna turę w chwycie z nim, otrzymuje 1k10 obrażeń od ognia.' }],
      stone: [{ name: 'Stony Lethargy', description: 'Istota zaczynająca turę do 10 stóp od ducha: WIS przeciw ST czaru; porażka to brak ataków okazyjnych i połowa szybkości do początku jej następnej tury.' }],
    },
  },
  'summon-beast': {
    size: 'Small', type: 'Beast', abilities: [18, 11, 16, 4, 14, 5], passivePerception: 12, ac: 11, level: 2, hp: form => form === 'air' ? 20 : 30, hpPerLevel: 5,
    movement: form => ({ walk: 30, ...{ air: { fly: 60 }, land: { climb: 30 }, water: { swim: 30 } }[form] }),
    resistances: [], conditionImmunities: [], strike: { name: 'Rend', sides: 8, bonus: 4, type: 'Piercing' },
    traits: {
      air: [{ name: 'Flyby', description: 'Wylatując z zasięgu wroga, duch nie prowokuje ataków okazyjnych.' }],
      land: [packTactics()],
      water: [packTactics(), { name: 'Water Breathing', description: 'Duch oddycha tylko pod wodą.' }],
    },
  },
};
function packTactics() { return { name: 'Pack Tactics', description: 'Ułatwienie ataku przeciw istocie, przy której do 5 stóp stoi sojusznik ducha, który nie jest Incapacitated.' }; }
function spiritCard(entry, { attack, proficiency }) {
  const spec = spirits[entry.via], { level } = entry, abilities = abilityBlock(...spec.abilities), movement = spec.movement(entry.form), { strike } = spec, attacks = Math.floor(level / 2);
  return { name: entry.name, hp: spec.hp(entry.form) + spec.hpPerLevel * (level - spec.level), ac: spec.ac + level, speed: movement.walk, attacks, saves: bonuses(abilities), statBlock: {
    size: spec.size, type: spec.type, challengeRating: '—', xp: 0, profBonus: proficiency, abilities, initiativeModifier: 0, movement, senses: { darkvision: 60 }, passivePerception: spec.passivePerception,
    languages: ['Języki właściciela (rozumie)'], damageResistances: spec.resistances, damageImmunities: [], damageVulnerabilities: [], conditionImmunities: spec.conditionImmunities,
    traits: [{ name: `Ataki: ${attacks}`, description: `Akcja Atak to ${attacks} × ${strike.name}.` }, ...spec.traits[entry.form]],
    actions: [{ name: strike.name, description: `Melee Attack Roll: +${attack}, reach 5 ft. Hit: 1d${strike.sides} + ${strike.bonus + level} ${strike.type} damage.`, attack: { type: 'melee_weapon_attack', bonus: attack ?? 0, reach: 5 }, damage: [damagePart(1, strike.sides, strike.bonus + level, strike.type.toLowerCase())] }],
    bonusActions: [], reactions: [], legendaryActions: { description: '', actions: [] } } };
}
function familiar(entry, { attack, dc }) {
  const form = [...familiarForms, ...chainForms].find(form => form.id === entry.form), card = structuredClone(entry.card ?? srdMonster(form.monster));
  if (!card.statBlock) return card;
  if (entry.boon === 'chain' && dc != null) for (const list of ['traits', 'actions', 'bonusActions', 'reactions']) for (const feature of card.statBlock[list] ?? []) feature.description = feature.description.replace(/\bDC \d+/g, `DC ${dc}`);
  if (entry.boon === 'void' && attack != null) for (const action of card.statBlock.actions ?? []) if (action.attack) {
    action.description = action.description.replace(/(Attack Roll: )[+-]\d+/, `$1+${attack}`);
    action.attack.bonus = attack;
  }
  if (entry.travel) card.statBlock.movement = { ...card.statBlock.movement, [entry.travel]: Math.max(40, card.statBlock.movement?.[entry.travel] ?? 0) };
  card.statBlock.type = entry.spirit ?? card.statBlock.type;
  return card;
}
export function companionCard(c, entry) {
  const numbers = numbersOf(c, entry.via);
  return entry.kind === 'homunculus' ? homunculus(entry, numbers) : spirits[entry.via] ? spiritCard(entry, numbers) : familiar(entry, numbers);
}

// The card of a form that SRD does not have, from the bestiary of the GM.
function ownCard(db, characterId, name) {
  const found = gamesOf(db, characterId).map(({ gm_id: gmId }) => monsterNamed(db, gmId, name)).find(Boolean);
  check(found, `${name}: tej istoty nie ma w SRD, więc aplikacja nie zna jej statystyk. MG dodaje ją pod nazwą „${name}” do swojego bestiariusza, a potem przywołasz ją z tą kartą.`);
  const { hp, ac, speed, saves, statBlock } = found;
  return { name, hp, ac, speed, saves, ...(statBlock && { statBlock }) };
}
// Calls a creature. A new one of the same kind takes the place of the old one.
// The caller has already paid for it.
export function callCompanion(db, characterId, { via, form, spirit = 'Fey', name, travel, level = 1, concentrationKey = null }) {
  const c = casterData(db, characterId), source = companionSources[via], own = invocations(c);
  check(source, 'Wybierz sposób przywołania.');
  if (source.action) check(own.includes(via), `${source.label}: postać nie zna tej inwokacji.`);
  const chosen = companionForms(via, own).find(entry => entry.id === form);
  check(chosen, 'Wybierz formę dozwoloną przez ten czar albo inwokację.');
  check(via === 'wild-companion' || source.kind !== 'familiar' || spiritTypes.some(([id]) => id === spirit), 'Wybierz, czy chowaniec jest Celestial, Fey czy Fiend.');
  check(name == null || typeof name === 'string' && name.length <= 60, 'Imię istoty może mieć najwyżej 60 znaków.');
  check(level >= (source.minLevel ?? 1), `${source.label} wymaga miejsca co najmniej ${source.minLevel}. kręgu.`);
  const boon = source.kind !== 'familiar' ? null : via === 'pact-of-the-legion' && own.includes('call-of-the-void') ? 'void' : own.includes('investment-of-the-chain-master') ? 'chain' : null;
  check(boon !== 'chain' || ['fly', 'swim'].includes(travel), 'Investment of the Chain Master: wybierz lot albo pływanie 40 stóp.');
  const { state } = c, previous = companionsOf(state).find(entry => entry.kind === source.kind);
  const entry = { id: randomUUID(), kind: source.kind, via, form, name: name?.trim() || chosen.name, level, away: false, tempHp: 0, ...(source.kind === 'familiar' && { spirit: via === 'wild-companion' ? 'Fey' : spirit }),
    ...(boon && { boon }), ...(boon === 'chain' && { travel }), ...(concentrationKey && { concentrationKey }), ...(chosen.card && { card: ownCard(db, characterId, chosen.name) }) };
  entry.maxHp = companionCard(c, entry).hp;
  entry.hp = entry.maxHp;
  if (previous?.damageType && boon === 'chain') entry.damageType = previous.damageType;
  storeCompanions(state, [...companionsOf(state).filter(entry => entry !== previous), entry]);
  saveResources(db, characterId, state);
  return { entry, replaced: previous ?? null };
}
export function changeCompanion(db, characterId, companionId, change) {
  const state = resourceState(db, characterId, { persistDefault: false }), entry = companionsOf(state).find(entry => entry.id === companionId);
  check(entry, 'Ta istota nie jest już przywołana.');
  storeCompanions(state, companionsOf(state).filter(other => other !== entry || change(entry) !== false));
  saveResources(db, characterId, state);
  return entry;
}

// Outside a battle the spell itself is cast as any other; these need no slot.
export const companionKinds = ['companion-summon', 'companion-dismiss', 'companion-recall', 'companion-release', 'companion-edit'];
export function useCompanion(db, characterId, body, payWildCompanion) {
  if (body.kind === 'companion-summon') {
    const c = casterData(db, characterId);
    check(companionSources[body.via]?.action || body.via === 'wild-companion', 'To przywołanie wymaga rzucenia czaru.');
    check(!c.blocked, 'Brak wyszkolenia w założonym pancerzu blokuje rzucanie czarów.');
    if (body.via === 'wild-companion') { payWildCompanion(c.character, c.state, body); saveResources(db, characterId, c.state); }
    const { entry } = callCompanion(db, characterId, body);
    return `${companionSources[body.via].label}: ${entry.name}.`;
  }
  const { name } = changeCompanion(db, characterId, body.companionId, entry => {
    if (body.kind === 'companion-release') return false;
    if (body.kind === 'companion-edit') {
      check(Number.isInteger(body.hp) && body.hp >= 1 && body.hp <= entry.maxHp, `Podaj PW od 1 do ${entry.maxHp}.`);
      check(typeof body.name === 'string' && body.name.trim() && body.name.length <= 60, 'Podaj imię istoty.');
      Object.assign(entry, { hp: body.hp, name: body.name.trim() });
      return true;
    }
    check(entry.kind === 'familiar' && entry.away === (body.kind === 'companion-recall'), 'Chowaniec jest już w tym miejscu.');
    entry.away = body.kind === 'companion-dismiss';
  });
  return `${name}: ${{ 'companion-dismiss': 'odesłanie do kieszonkowego wymiaru', 'companion-recall': 'powrót na wolne miejsce do 30 stóp', 'companion-release': 'odesłanie na zawsze', 'companion-edit': 'zapisano' }[body.kind]}.`;
}
// A Long Rest heals them; a familiar of Wild Companion disappears.
export function restCompanions(state, kind) {
  const kept = companionsOf(state).filter(entry => kind !== 'long' || entry.via !== 'wild-companion' && !entry.concentrationKey);
  if (kind === 'long') for (const entry of kept) Object.assign(entry, { hp: entry.maxHp, tempHp: 0 });
  storeCompanions(state, kept);
  for (const key of ['companions', 'spirits']) if (!state[key]?.length) delete state[key];
}
// What the player and the GM see on the sheet.
export const publicCompanions = c => companionsOf(c.state).map(({ card, ...entry }) => { const { hp, ac, speed, statBlock } = companionCard(c, { ...entry, card }); return { ...entry, maxHp: hp, ac, speed, movement: statBlock?.movement ?? { walk: speed }, statBlock: statBlock ?? null }; });
