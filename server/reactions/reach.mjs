import { openSource } from '../battle/secrets.mjs';
import { automaticSaveFailure } from '../../shared/conditions.mjs';
import { context } from './flow.mjs';
import { askSave } from './d20.mjs';
import { beforeCasting, castable, castSlots, monsterSpellDc } from './casting.mjs';
import { shielded } from './defense.mjs';
import { timed } from './effects.mjs';
import { alive, allies, byId, canReact, isClass, pool, react, resources, spellDc, spendPool } from './world.mjs';
import { define, openWindow } from './window.mjs';

// A spell has been cast and its targets are known. Some of them can still keep
// its effect away from themselves. Returns the ids of those.
const say = text => { const { b, log } = context(); log(b, text); };
export function spellReaches(f, spell, level, targets) {
  const negated = new Set();
  if (!context() || !targets.length) return negated;
  const event = { type: 'spell-reaches', casterId: f.id, spell, level, targets, negated, title: `${f.name}: ${spell.name}${level ? ` (${level}. krąg)` : ''} obejmuje cele`, detail: () => targets.filter(t => !negated.has(t.id)).map(t => t.name).join(', ') };
  openWindow('spell-reaches', event, { over: () => targets.every(t => negated.has(t.id)), only: t => targets.includes(t) && !negated.has(t.id) });
  return negated;
}

define({
  id: 'shield-missiles', rule: 'R02', name: 'Shield przeciw Magic Missile', on: 'spell-reaches', order: 20,
  offer(f, event) {
    const spell = event.spell.id === 'magic-missile' && castable(f, 'shield');
    return spell ? { ...spell, useful: true, text: 'Pociski Magic Missile nie zadają ci obrażeń; +5 KP do początku twojej następnej tury.' } : null;
  },
  use(f, event, values) {
    if (!shielded(f, values)) return;
    event.negated.add(f.id);
    say(`${f.name}: Shield — bez obrażeń od Magic Missile.`);
  },
});
define({
  id: 'spell-thief', rule: 'R31', name: 'Spell Thief', on: 'spell-reaches', order: 40,
  offer(f, event) {
    const caster = byId(event.casterId);
    if (!alive(caster) || caster === f || !canReact(f) || !isClass(f, 'Rogue', 17, 'Arcane Trickster') || !pool(f, 'spell-thief')?.remaining) return null;
    return { useful: !allies(f, caster), cost: 'reakcja', price: 1.2, text: `${caster.name} rzuca na INT przeciw ST ${spellDc(f, 'int')}. Porażka: czar na ciebie nie działa${steals(f, event) ? ' i przez 8 godzin masz go przygotowanego' : ''}. Udana kradzież wyczerpuje zdolność do długiego odpoczynku.` };
  },
  use(f, event) {
    const caster = byId(event.casterId);
    react(f, 'Spell Thief');
    if (askSave(caster, 'int', spellDc(f, 'int'), { title: 'Spell Thief', casterId: f.id }).success) return;
    event.negated.add(f.id);
    if (!steals(f, event)) { say(`${f.name}: Spell Thief — ${event.spell.name} nie działa na tę postać.`); return; }
    spendPool(f, 'spell-thief');
    const entry = { spellId: event.spell.id, seconds: 8 * 3600 };
    resources(f, state => { state.stolenSpells = [...(state.stolenSpells ?? []), { ...entry, name: event.spell.name }]; });
    if (caster.characterId) resources(caster, state => { state.lostSpells = [...(state.lostSpells ?? []), entry]; });
    context().casters?.clear();
    say(`${f.name}: Spell Thief — ${event.spell.name} jest skradziony na 8 godzin; ${caster.name} nie może go w tym czasie rzucać.`);
  },
});
// The level at which the spell was really cast decides, not its lowest one.
const steals = (f, event) => event.level >= 1 && event.level <= Math.max(0, ...castSlots(f).map(slot => slot.level));

// Holy Star of Mystra sends the whole spell back. It is not cast again, so its
// caster saves against the same DC.
define({
  id: 'holy-star', rule: 'R60', name: 'Holy Star of Mystra: odbicie czaru', on: 'save-final', order: 50,
  offer(f, event) {
    const own = event.results.find(result => result.f === f), p = event.pending, caster = byId(event.casterId);
    const single = p ? p.targets.length === 1 && !p.remainingTargets?.length && !p.spec.area && !p.zoneEvent && !p.delayedDamageId && !p.repeatSpellId && !p.spec.barbarianFeature && !p.spec.speciesShroud && !p.spec.weaponTopple && !p.spec.turnUndead
      : event.spellReport?.onlyTarget === true;
    const level = p ? p.castingLevel : event.spellReport?.level;
    if (!own?.success || !single || !(level <= 7) || !alive(caster) || caster === f || !canReact(f) || !timed(f, 'holy-star-of-mystra')) return null;
    return { useful: !allies(f, caster), text: `Czar trafia w całości w rzucającego (${caster.name}), który rzuca obronnie przeciw własnemu ST. Tobie nic nie robi.` };
  },
  use(f, event) {
    const caster = byId(event.casterId), p = event.pending;
    react(f, 'Holy Star of Mystra');
    const [own] = event.results.filter(result => result.f === f), dc = p?.dc ?? event.spellReport?.dc ?? own.dc ?? monsterSpellDc(caster);
    say(`${f.name}: Holy Star of Mystra odbija ${p?.spellName ?? 'czar'} → ${caster.name}.`);
    if (!p) { event.reflected = true; if (Number.isInteger(dc)) askSave(caster, own.ability, dc, { title: 'odbity czar', dcFrom: caster.id }); return; }
    const target = { id: caster.id, saved: automaticSaveFailure(caster, p.spec.save) ? false : askSave(caster, p.spec.save, dc, { title: `odbity ${p.spellName}`, condition: own.conditions, dcFrom: caster.id }).success };
    p.targets = [target];
  },
});

// Some places and pains can spoil a spell before anybody counters it.
beforeCasting((f, spell) => {
  const { b } = context(), storm = b.spellZones?.find(zone => zone.spellId === 'spellfire-storm' && zone.memberIds.includes(f.id) && !zone.excludedIds?.includes(f.id)), pain = timed(f, 'power-word-pain');
  for (const [name, dc, openDc] of [...(storm ? [['Spellfire Storm', storm.dc, openSource(b, storm)]] : []), ...(pain?.modifiers.pain ? [['Power Word Pain', pain.dc, openSource(b, { ...pain, sourceId: pain.sourceFighterId })]] : [])]) {
    if (!Number.isInteger(dc) || askSave(f, 'con', dc, { title: `${name} przy rzucaniu ${spell.name}`, openDc }).success) continue;
    say(`${f.name}: ${name} — ${spell.name} rozprasza się bez efektu.`);
    return false;
  }
  return true;
});
