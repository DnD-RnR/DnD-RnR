import { check } from '../shared/errors.mjs';
import { changePool, poolsOf } from '../shared/class-pools.mjs';
import { randomUUID } from 'node:crypto';
import { statisticsSummary } from './statistics-summary.mjs';
import { characterTraits } from '../shared/character-traits.mjs';

// Abilities of classes that keep a state of their own between battles. The same
// rules serve the sheet and the battle; "c" is what casterData returns.
const is = (c, name, subclass, level) => c.character.class?.includes(name) && c.character.subclass === subclass && c.character.level >= level;
const modifiers = c => abilityModifiers(statisticsSummary(c.character, c.stats, c.equipment ?? []));
const abilityModifiers = summary => Object.fromEntries(Object.entries(summary.abilities).map(([id, ability]) => [id, ability.modifier ?? 0]));
export const poolsFor = (c, summary = null) => poolsOf({ character: c.character, modifiers: summary ? abilityModifiers(summary) : modifiers(c), feats: characterTraits(c.character, c.stats).feats }, c.state);

// Spells that cost a use of an ability instead of a slot. Each gives the spell
// its lowest level; "spend" takes the use.
const freeCasts = {
  'steps-of-the-fey': { spells: ['misty-step'], available: ({ pools }) => pools.find(pool => pool.id === 'steps-of-the-fey')?.remaining > 0, spend: state => changePool(state, 'steps-of-the-fey', 1) },
  // War God's Blessing: a minute without concentration.
  'war-god': { spells: ['shield-of-faith', 'spiritual-weapon'], available: ({ character, channel }) => character.class?.includes('(Cleric)') && character.subclass === 'War Domain' && character.level >= 6 && channel > 0,
    spend: state => { state.clericChannelSpent = (state.clericChannelSpent ?? 0) + 1; }, withoutConcentration: true },
};
export const featureCast = (c, spellId) => Object.entries(freeCasts).find(([, cast]) => cast.spells.includes(spellId) && cast.available(c))?.[0];
export function spendFeatureCast(c, spell, source) {
  freeCasts[source].spend(c.state);
  return freeCasts[source].withoutConcentration ? { withoutConcentration: true, spell: { ...spell, duration: '1 minuta' } } : {};
}
export const isFeatureCast = source => Object.hasOwn(freeCasts, source);

const isAbjurer = c => is(c, '(Wizard)', 'Abjurer', 3);
// Arcane Ward: appears with the first Abjuration spell cast with a slot, and the
// next ones restore it. An empty ward stays until a Long Rest.
export function chargeWard(c, level, int = modifiers(c).int) {
  const max = 2 * c.character.level + int, before = c.state.arcaneWard;
  c.state.arcaneWard = { max, hp: before ? Math.min(max, before.hp + 2 * level) : max };
  return before ? `Arcane Ward odzyskuje ${c.state.arcaneWard.hp - before.hp} PW (${c.state.arcaneWard.hp}/${max}).` : `Arcane Ward powstaje z ${max} PW.`;
}
export const chargesWard = (c, spell, source) => isAbjurer(c) && spell.school === 'Abjuration' && spell.level > 0 && ['slot', 'pact'].includes(source);

function spendSlot(c, level, message) {
  const slot = c.slots.find(slot => slot.source === 'slot' && slot.level === level && slot.remaining > 0);
  check(slot, message);
  c.state.spent[level - 1] = (c.state.spent[level - 1] ?? 0) + 1;
}

// Each one changes c.state and says what has happened. "start" applies an effect
// that lasts, in a battle or outside it.
const abilities = {
  'arcane-ward': { bonus: true, run(c, body) {
    check(isAbjurer(c) && c.state.arcaneWard, 'Najpierw rzuć czar Abjuration, który tworzy Arcane Ward.');
    check(c.state.arcaneWard.hp < c.state.arcaneWard.max, 'Arcane Ward ma już pełne PW.');
    spendSlot(c, body.level, 'Wybierz dostępne miejsce na czar.');
    return chargeWard(c, body.level);
  } },
  'living-legend': { bonus: true, run(c, body, start) {
    check(is(c, '(Paladin)', 'Oath of Glory', 20), 'Living Legend wymaga paladyna Oath of Glory na 20. poziomie.');
    const used = poolsFor(c).find(pool => pool.id === 'living-legend').remaining === 0;
    if (used) { check(body.renew === true, 'Living Legend jest wykorzystane. Możesz odnowić je miejscem 5. kręgu.'); spendSlot(c, 5, 'Odnowienie wymaga miejsca 5. kręgu.'); }
    else changePool(c.state, 'living-legend', 1);
    start({ id: 'living-legend', name: 'Living Legend', level: 0 });
    return `Living Legend przez 10 minut${used ? ' (odnowione miejscem 5. kręgu)' : ''}.`;
  } },
  // An even die is Weal, an odd one is Woe. It stays until the next Long Rest.
  'cosmic-omen': { outside: true, run(c, body) {
    check(is(c, 'Druid', 'Circle of the Stars', 6), 'Cosmic Omen wymaga druida Circle of the Stars na 6. poziomie.');
    check(!c.state.cosmicOmen, 'Omen obowiązuje do końca następnego długiego odpoczynku.');
    check(Number.isInteger(body.roll) && body.roll >= 1 && body.roll <= 20, 'Podaj wynik kości.');
    c.state.cosmicOmen = body.roll % 2 ? 'woe' : 'weal';
    return `Star Map: ${body.roll % 2 ? 'nieparzysta — Woe' : 'parzysta — Weal'}.`;
  } },
  // Points spent on something that the application does not settle.
  'pool-change': { free: true, run(c, body) {
    const pool = poolsFor(c).find(pool => pool.id === body.pool && pool.manual);
    check(pool && Number.isInteger(body.spent) && body.spent !== 0 && body.spent <= pool.remaining && pool.remaining - body.spent <= pool.max, 'Podaj dostępną liczbę użyć.');
    changePool(c.state, pool.id, body.spent);
    return `${pool.label}: ${body.spent > 0 ? `zużyto ${body.spent}` : `odzyskano ${-body.spent}`}.`;
  } },
};
export const abilityKinds = Object.keys(abilities);

export function useAbility(db, id, body, { casterData, saveResources, applyTimedEffect }) {
  const ability = abilities[body.kind], c = casterData(db, id);
  let effect = null;
  const message = ability.run(c, body, spell => { effect = spell; });
  saveResources(db, id, c.state);
  if (effect) { const self = { id: `character:${id}`, characterId: id, name: c.character.name, initiative: 0 }; applyTimedEffect(db, { round: 0, sessionId: null, startedAt: null }, self, self, effect, 0, randomUUID()); }
  return message;
}
export function handleClassAbility({ db, b, body, canControl, activeMember, casterData, log }, { saveResources, applyTimedEffect }) {
  if (!abilityKinds.includes(body.kind)) return false;
  const ability = abilities[body.kind], f = b.fighters.find(f => f.id === (body.actorId ?? b.fighters[b.turn].id));
  check(f?.characterId && canControl(f) && activeMember(db, b.sessionId, f) && !ability.outside, 'Nie możesz teraz użyć tej zdolności.');
  if (!ability.free) check(f.id === b.fighters[b.turn].id && f.hp > 0 && !b.pending && !b.fighters.some(f => f.concentrationDC), 'Tej zdolności używasz w swojej turze, po rozliczeniu rozpoczętych działań.');
  check(!ability.bonus || !f.bonus, 'Akcja dodatkowa została wykorzystana.');
  const c = casterData(db, f.characterId);
  let effect = null;
  const message = ability.run(c, body, spell => { effect = spell; });
  saveResources(db, f.characterId, c.state);
  if (ability.bonus) f.bonus = body.kind === 'arcane-ward' ? 'Arcane Ward' : 'Living Legend';
  if (effect) applyTimedEffect(db, b, f, f, effect, 0, randomUUID());
  if (c.state.arcaneWard) f.arcaneWard = { ...c.state.arcaneWard };
  log(b, `${f.name}: ${message}`);
  return true;
}
export function restAbilities(state, kind) {
  if (kind !== 'long') return;
  delete state.arcaneWard;
  delete state.cosmicOmen;
}
// Time outside a battle: Hit Points owed to Time Dilation, one die a turn, and
// the hours of a stolen spell. Returns the Hit Points lost.
export function passAbilityTime(state, seconds) {
  let lost = 0;
  const turns = Math.floor(seconds / 6);
  if (turns && state.hpDebts?.length) {
    lost = state.hpDebts.reduce((sum, rolls) => sum + rolls.slice(0, turns).reduce((a, n) => a + n, 0), 0);
    state.hpDebts = state.hpDebts.map(rolls => rolls.slice(turns)).filter(rolls => rolls.length);
    if (!state.hpDebts.length) delete state.hpDebts;
  }
  if (state.activeRepeatSpell?.remainingSeconds != null && (state.activeRepeatSpell.remainingSeconds -= seconds) <= 0) delete state.activeRepeatSpell;
  for (const key of ['stolenSpells', 'lostSpells']) {
    if (!state[key]) continue;
    state[key] = state[key].map(entry => ({ ...entry, seconds: entry.seconds - seconds })).filter(entry => entry.seconds > 0);
    if (!state[key].length) delete state[key];
  }
  return lost;
}
