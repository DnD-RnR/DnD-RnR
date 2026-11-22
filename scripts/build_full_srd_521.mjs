#!/usr/bin/env node
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import corrections from './srd521-corrections.json' with { type: 'json' };

const root = fileURLToPath(new URL('..', import.meta.url));
const source = 'SRD 5.2.1';
const rulesVersion = '2024/2025';
const sourceUrl = 'https://raw.githubusercontent.com/mmerkes/dnd-5e-srd/f9bc4c74c5ccac72f339460575a1c46abcb78490/npm/dist/data/monsters.json';
const officialPdf = 'https://media.dndbeyond.com/compendium-images/srd/5.2/SRD_CC_v5.2.1.pdf';
const attributes = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
const skillAbilities = {
  acrobatics: 'dex', animal_handling: 'wis', arcana: 'int', athletics: 'str', deception: 'cha', history: 'int',
  insight: 'wis', intimidation: 'cha', investigation: 'int', medicine: 'wis', nature: 'int', perception: 'wis',
  performance: 'cha', persuasion: 'cha', religion: 'int', sleight_of_hand: 'dex', stealth: 'dex', survival: 'wis',
};
const modifier = score => Math.floor((score - 10) / 2);
const slug = name => name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const integer = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;
const signed = value => value >= 0 ? `+${value}` : String(value);

function expand(monster) {
  const id = `srd521-${slug(monster.name)}`;
  const { dice_count: count, dice_type: sides } = monster.hit_points;
  const challengeRating = String(monster.challenge.rating);
  const [numerator, denominator = 1] = challengeRating.split('/').map(Number);
  const profBonus = 2 + Math.max(0, Math.floor((numerator / denominator - 1) / 4));
  const abilities = Object.fromEntries(attributes.map(key => [key, monster.ability_scores[key]?.score]));
  const savingThrows = Object.fromEntries(attributes.map(key => [key, modifier(abilities[key])
    + (monster.ability_scores[key]?.save_proficiency === 'proficient' ? profBonus : 0)]));
  const hpBonus = modifier(abilities.con) * count;
  const skills = Object.fromEntries(Object.entries(monster.skills ?? {}).map(([skill, rank]) => [skill,
    modifier(abilities[skillAbilities[skill]]) + profBonus * (rank === 'expert' ? 2 : 1)]));
  const swarmType = monster.type?.match(/^Swarm of \w+ (\w+?)(?:s)?$/)?.[1];
  return {
    id, source, edition: rulesVersion, rulesVersion, name: monster.name,
    size: monster.size, type: swarmType ?? monster.type, tags: monster.tags ?? [], alignment: monster.alignment ?? '',
    ...(swarmType ? { swarm: monster.type } : {}),
    challengeRating, xp: monster.challenge.xp, xpInLair: monster.challenge.xp_lair ?? null,
    hp: Math.floor(count * (sides + 1) / 2 + hpBonus),
    hpDice: `${count}d${sides}${hpBonus ? signed(hpBonus) : ''}`, ac: monster.armor_class.value,
    initiativeModifier: monster.initiative_bonus, initiativeScore: 10 + monster.initiative_bonus,
    movement: monster.speed, abilities, savingThrows, profBonus, skills,
    senses: monster.senses ?? {}, passivePerception: 10 + (skills.perception ?? modifier(abilities.wis)),
    languages: monster.languages ?? [], damageVulnerabilities: monster.damage_vulnerabilities ?? [],
    damageResistances: monster.damage_resistances ?? [], damageImmunities: monster.damage_immunities ?? [],
    conditionImmunities: monster.condition_immunities ?? [],
    traits: monster.special_abilities ?? [], actions: monster.actions ?? [], bonusActions: monster.bonus_actions ?? [],
    reactions: monster.reactions ?? [], legendaryActions: monster.legendary_actions ?? { description: '', actions: [] },
    lairActions: monster.lair_actions ?? [], variantOf: monster.variant_of ?? null,
  };
}

function toReady(monster) {
  const { id, name, hp, ac, movement, savingThrows: saves } = monster;
  const notes = [
    `${source} (${rulesVersion}) | ${monster.size} ${monster.type} | CR ${monster.challengeRating}, XP ${monster.xp}`,
    ...[
      ['Cechy', monster.traits], ['Akcje', monster.actions], ['Akcje dodatkowe', monster.bonusActions],
      ['Reakcje', monster.reactions], ['Akcje legendarne', monster.legendaryActions.actions], ['Akcje leża', monster.lairActions],
    ].filter(([, features]) => features.length).map(([label, features]) => `${label}: ${features.map(feature => feature.name).join(', ')}`),
    'Pełna karta: monsters_extended_srd521.json.',
  ].join('\n').slice(0, 5000);
  return { id, name, hp, ac, speed: movement.walk ?? 0, saves, notes };
}

export function convertMonsters(rows, { allowSample = false } = {}) {
  if (!Array.isArray(rows) || !rows.length || (!allowSample && rows.length !== 330)) {
    throw new Error(`Nieprawidłowa liczba kart: ${rows?.length ?? 0}. Oczekiwano ${allowSample ? 'co najmniej 1' : '330'}.`);
  }
  const ids = new Set();
  const extended = rows.map(row => {
    if (row?.source !== source) throw new Error(`Nieprawidłowe źródło potwora: ${row?.name ?? '—'}. Wymagane ${source}.`);
    if (typeof row.name !== 'string' || !row.name.trim() || !row.ability_scores || !row.challenge || !row.armor_class
      || !integer(row.hit_points?.dice_count, 1, 9999) || !integer(row.hit_points?.dice_type, 2, 100) || !row.speed) {
      throw new Error(`Uszkodzony rekord: ${row.name ?? '—'}.`);
    }
    const parsed = expand(row);
    if (parsed.id === 'srd521-aboleth' && (parsed.hp !== 150 || parsed.ac !== 17 || parsed.challengeRating !== '10' || parsed.xp !== 5900)) {
      throw new Error('Karta kontrolna Aboletha jest niezgodna z SRD 5.2.1.');
    }
    const card = allowSample ? parsed : { ...parsed, ...corrections[parsed.id] };
    const featureLists = [card.traits, card.actions, card.bonusActions, card.reactions, card.legendaryActions.actions, card.lairActions];
    if (!/^srd521-[a-z0-9-]+$/.test(card.id) || card.id.length > 80 || ids.has(card.id) || card.name.length > 80
      || !card.size || !card.type || !/^(0|1\/[248]|[1-9]|[12]\d|30)$/.test(card.challengeRating)
      || !integer(card.xp, 0, 200000) || (card.xpInLair != null && !integer(card.xpInLair, 0, 200000))
      || !integer(card.hp, 1, 9999) || !integer(card.ac, 0, 9999) || !integer(card.initiativeModifier, -30, 40)
      || !Object.entries(card.movement).every(([mode, value]) => mode === 'hover' ? typeof value === 'boolean' : integer(value, 0, 9999))
      || !attributes.every(key => integer(card.abilities[key], 1, 30) && integer(card.savingThrows[key], -30, 40))
      || !featureLists.every(list => Array.isArray(list) && list.every(feature => feature?.name?.trim() && feature.description?.trim()))) {
      throw new Error(`Nieprawidłowe lub zdublowane dane karty: ${card.name}.`);
    }
    ids.add(card.id);
    return card;
  });
  if (!allowSample && !ids.has('srd521-aboleth')) throw new Error('Brakuje karty kontrolnej Aboletha.');
  return { extended, ready: extended.map(toReady) };
}

async function main() {
  const { values } = parseArgs({ options: {
    input: { type: 'string' }, 'output-dir': { type: 'string' }, 'allow-sample': { type: 'boolean' }, sync: { type: 'boolean' },
  } });
  const allowSample = values['allow-sample'] ?? false;
  if (allowSample && values.sync) throw new Error('Próbka wymaga osobnego eksportu bez --sync.');
  let raw;
  if (values.input) raw = await readFile(values.input, 'utf8');
  else {
    const response = await fetch(sourceUrl, { signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw new Error(`Pobieranie zakończyło się statusem HTTP ${response.status}.`);
    raw = await response.text();
  }
  const { extended, ready } = convertMonsters(JSON.parse(raw.replace(/^\uFEFF/, '')), { allowSample });
  const outDir = resolve(values['output-dir'] ?? resolve(root, '.tmp', allowSample ? 'srd521-sample' : 'srd521-generated'));
  const extendedName = 'monsters_extended_srd521.json';
  const write = async (path, content) => {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, JSON.stringify(content, null, 2) + '\n', 'utf8');
  };
  await write(resolve(outDir, 'monsters_dnd_rnr_ready.json'), ready);
  await write(resolve(outDir, extendedName), extended);
  if (values.sync) await write(resolve(root, 'shared', extendedName), extended);
  await write(resolve(outDir, 'validation_report.json'), {
    source, rulesVersion, count: extended.length, sample: allowSample, sourceUrl, officialPdf,
    license: 'https://creativecommons.org/licenses/by/4.0/',
  });
  console.log(`Zapisano ${extended.length} kart w ${outDir}`);
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
