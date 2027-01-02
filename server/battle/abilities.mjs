import { canSeeConditionTarget, hasCondition, isHiding, isIncapacitated } from '../../shared/conditions.mjs';
import { classLevel, fighterClassLevel } from '../../shared/class-levels.mjs';
import { poolLeft, poolMax } from '../../shared/class-pools.mjs';
import { druidForms, eligibleDruidForms, isLandDruid, isMoonDruid, landWard } from '../../shared/druid.mjs';
import { isParty, sameSide } from '../../shared/sides.mjs';
import { hasTimedModifier } from '../../shared/timed-effects.mjs';
import { auraMembers, auraToConfirm } from '../passives.mjs';
import { rageToConfirm, sanctuaryToConfirm } from '../standing.mjs';
import { clericResources } from '../cleric.mjs';
import { dice, number, select, several, shares } from '../reactions/questions.mjs';
import { healingBlocked, spellSpeed } from '../spell-conditions.mjs';
import { casterData } from '../spell-resources.mjs';

// The abilities that a character can use at this moment, each with its cost, the
// uses that remain and the fields of its form. The panel of the interface shows
// exactly this list, so a new ability needs an entry here and its rule in the
// module of the class, and no component of its own.
//
// An entry only offers; the module of the class checks everything again.
// "send" is the fixed part of the request, and every field adds its own value.
const costs = { bonus: 'akcja dodatkowa', magic: 'akcja Magia', action: 'akcja', free: 'bez akcji' };
const ability = (kind, name, cost, text, { id = kind, uses = null, fields = [], send = {}, button = 'Użyj', due } = {}) => ({ id, name, cost: costs[cost], text, ...(uses && { uses }), ...(due && { due }), fields, send: { kind, ...send }, button });
const names = fighters => fighters.map(f => ({ value: f.id, label: f.name }));
const target = (label, fighters) => select('targetId', label, names(fighters), null);
const living = f => f.deathFailures < 3;
const hurt = b => b.fighters.filter(f => isParty(f) && living(f) && f.hp < f.maxHp && !healingBlocked(f));

const paladin = ({ b, f, c }) => {
  const pool = poolLeft('lay-on-hands', c.character, c.state), channel = poolLeft('paladin-channel', c.character, c.state), list = [];
  if (f.bonus) return list;
  const uses = `Lay on Hands: ${pool}/${poolMax('lay-on-hands', c.character)} PW`, wounded = hurt(b), poisoned = b.fighters.filter(other => isParty(other) && living(other) && hasCondition(other, 'poisoned'));
  if (pool > 0 && wounded.length) list.push(ability('lay-on-hands', 'Lay on Hands: leczenie', 'bonus', 'Dotykasz istoty, także siebie, i przywracasz jej tyle PW, ile przeznaczysz z puli.', { id: 'lay-on-hands-heal', uses, send: { mode: 'heal' }, button: 'Ulecz',
    fields: [target('Kogo leczysz', wounded), number('amount', 'PW z puli', 1, pool)] }));
  if (pool >= 5 && poisoned.length) list.push(ability('lay-on-hands', 'Lay on Hands: usunięcie zatrucia', 'bonus', 'Za 5 PW z puli dotykana istota przestaje być zatruta (Poisoned). Te punkty nie leczą.', { id: 'lay-on-hands-poison', uses, send: { mode: 'poison' }, button: 'Usuń zatrucie', fields: [target('Komu pomagasz', poisoned)] }));
  if (channel > 0 && !(f.divineSense?.expiresAt > Date.now())) list.push(ability('divine-sense', 'Divine Sense', 'bonus', 'Przez 10 minut znasz położenie i rodzaj Celestials, Fiends i Undead do 60 stóp oraz miejsca poświęcone i sprofanowane. Ujawnia je MG.', { uses: `Channel Divinity: ${channel}/${poolMax('paladin-channel', c.character)}` }));
  return list;
};

const cleric = ({ b, f, c }) => {
  const profile = clericResources(c.character, c.state), list = [];
  if (!profile?.channelRemaining || f.action) return list;
  const uses = `Channel Divinity: ${profile.channelRemaining}/${profile.channelMax}`, confirmed = true, { ability: wis } = c;
  const seen = b.fighters.filter(other => other !== f && living(other) && canSeeConditionTarget(f, other)), sparked = hurt(b).filter(other => seen.includes(other)), spark = [dice('rolls', 'Divine Spark', profile.sparkDice, 8)];
  if (wis != null && sparked.length) list.push(ability('cleric-spark', 'Divine Spark: leczenie', 'magic', `Widoczna istota do 30 stóp odzyskuje ${profile.sparkDice}k8 ${signed(wis)} PW${profile.supremeHealing ? ' (Supreme Healing: najwyższy wynik kości)' : ''}.`, { id: 'cleric-spark-heal', uses, send: { mode: 'heal', confirmed }, button: 'Ulecz',
    fields: [several('targetIds', 'Kogo leczysz', names(sparked), { max: 1 }), ...(profile.supremeHealing ? [] : spark)] }));
  if (wis != null && c.dc != null && seen.length) list.push(ability('cleric-spark', 'Divine Spark: obrażenia', 'magic', `Widoczna istota do 30 stóp wykonuje rzut obronny CON przeciw ST ${c.dc}. Porażka: ${profile.sparkDice}k8 ${signed(wis)} obrażeń, sukces: połowa.`, { id: 'cleric-spark-damage', uses, send: { mode: 'damage', confirmed }, button: 'Zadaj obrażenia',
    fields: [several('targetIds', 'Cel', names(seen), { max: 1 }), select('damageType', 'Typ obrażeń', [{ value: 'Radiant', label: 'Promieniste' }, { value: 'Necrotic', label: 'Nekrotyczne' }]), ...spark] }));
  // The type is unknown to the players, so they name the Undead and the GM has the last word.
  const undead = seen.filter(other => !isParty(other) && (!other.creatureType || other.creatureType === 'Undead'));
  if (c.dc != null && undead.length) list.push(ability('cleric-turn-undead', 'Turn Undead', 'magic', `Wybrani nieumarli do 30 stóp wykonują rzut obronny WIS przeciw ST ${c.dc}. Porażka: Frightened i Incapacitated przez minutę albo do otrzymania obrażeń. MG potwierdza, że cele są nieumarłymi.`, { uses, send: { confirmed, confirmedUndead: true }, button: 'Odpędź nieumarłych',
    fields: [several('targetIds', 'Nieumarli do 30 stóp', names(undead)), ...(profile.sear && wis != null ? [dice('searRolls', 'Sear Undead: promieniste po nieudanym rzucie', Math.max(1, wis), 8)] : [])] }));
  const bloodied = hurt(b).filter(other => other.hp < Math.floor(other.maxHp / 2)), budget = 5 * classLevel(c.character, 'Cleric');
  if (profile.preserveLife && bloodied.length) list.push(ability('cleric-preserve-life', 'Preserve Life', 'magic', `Rozdzielasz ${budget} PW między istoty do 30 stóp, które mają mniej niż połowę PW. Nikt nie odzyska więcej niż do połowy.`, { uses, send: { confirmed }, button: 'Rozdziel PW',
    fields: [shares('amounts', 'Ile PW dla kogo', budget, bloodied.map(other => ({ value: other.id, label: other.name, max: Math.min(budget, Math.floor(other.maxHp / 2) - other.hp) })))] }));
  return list;
};
const signed = n => n < 0 ? `− ${-n}` : `+ ${n}`;

const druid = ({ b, f, c }) => {
  const { character, state } = c, level = classLevel(character, 'Druid'), uses = poolLeft('wild-shape', character, state), max = poolMax('wild-shape', character), list = [];
  if (!max) return list;
  const count = `Wild Shape: ${uses}/${max}`, slots = c.slots.filter(slot => slot.source === 'slot' && slot.remaining > 0), confirmed = true;
  const slotField = from => select('level', 'Miejsce na czar', slots.filter(slot => slot.level >= from).map(slot => ({ value: slot.level, label: `${slot.level}. krąg: ${slot.remaining}/${slot.total}` })));
  const forms = eligibleDruidForms(character).filter(form => c.stats.traits?.druidForms?.includes(form.id));
  const locked = b.spellZones?.some(zone => zone.shapeLockedIds?.includes(f.id));
  if (!f.bonus && f.wildShape) list.push(ability('wild-shape-end', 'Koniec Wild Shape', 'bonus', 'Wracasz do zwykłej postaci. Tymczasowe PW zostają.', { button: 'Wróć do postaci' }));
  if (!f.bonus && uses > 0 && forms.length && !locked) list.push(ability('wild-shape', 'Wild Shape', 'bonus', `Przybierasz znaną formę na ${Math.floor(level / 2)} godz. i dostajesz ${level * (isMoonDruid(character) ? 3 : 1)} tymczasowych PW. Zachowujesz PW, koncentrację i zdolności klasy.`, { uses: count, button: 'Zmień postać',
    fields: [select('formId', 'Forma', forms.map(form => ({ value: form.id, label: `${form.name} · KP ${form.ac}, ruch ${form.speed}` }))), select('equipment', 'Ekwipunek', [{ value: 'merge', label: 'Wtapia się w formę' }, { value: 'drop', label: 'Spada na ziemię' }])] }));
  if (isMoonDruid(character) && level >= 10 && c.ability != null) {
    const left = poolLeft('moonlight-step', character, state, { wis: c.ability }), most = poolMax('moonlight-step', character, { wis: c.ability }), moon = `Moonlight Step: ${left}/${most}`;
    if (!f.bonus && left > 0) list.push(ability('moonlight-step', 'Moonlight Step', 'bonus', 'Teleportujesz się do 30 stóp na widoczne wolne miejsce. Następny atak przed końcem tej tury ma ułatwienie.', { uses: moon, send: { confirmed, confirmedCompanion: true }, button: 'Teleportuj się',
      fields: level >= 14 ? [select('targetId', 'Shared Moonlight: zabierasz chętną istotę do 10 stóp', [{ value: '', label: 'Nikogo' }, ...names(b.fighters.filter(other => other !== f && isParty(other) && living(other)))], '')] : [] }));
    if (left < most && slots.some(slot => slot.level >= 2)) list.push(ability('moonlight-step-recover', 'Moonlight Step: odnowienie', 'free', 'Miejsce na czar co najmniej 2. kręgu przywraca jedno użycie.', { uses: moon, button: 'Odzyskaj użycie', fields: [slotField(2)] }));
  }
  if (isLandDruid(character) && uses > 0 && !f.action) {
    const number = level >= 14 ? 4 : level >= 10 ? 3 : 2, foes = b.fighters.filter(other => living(other) && other !== f), healed = b.fighters.filter(other => isParty(other) && living(other) && !healingBlocked(other));
    if (c.dc != null) list.push(ability('lands-aid', 'Land’s Aid', 'magic', `Kula o promieniu 10 stóp do 60 stóp od ciebie. Wybrane istoty: rzut obronny CON przeciw ST ${c.dc}, ${number}k6 nekrotycznych albo połowa. Jedna istota odzyskuje ${number}k6 PW.`, { uses: count, send: { confirmed }, button: 'Rozsiej kwiaty i ciernie',
      fields: [several('targetIds', 'Kto otrzymuje obrażenia', names(foes), { min: 0 }), select('healTargetId', 'Kto odzyskuje PW', names(healed), null), dice('healRolls', 'Leczenie', number, 6)] }));
    const ward = landWard(character, c.stats.spells?.choices);
    if (ward && level >= 14) list.push(ability('nature-sanctuary', 'Nature’s Sanctuary', 'magic', `Przez minutę sześcian 15 stóp daje tobie i sojusznikom w środku połowiczną osłonę${ward.resistance ? `, a sojusznikom odporność: ${ward.resistance}` : ''}.`, { uses: count, send: { confirmed }, button: 'Stwórz sanktuarium',
      fields: [several('targetIds', 'Kto jest w środku', names(b.fighters.filter(isParty)), { min: 0, value: [f.id] })] }));
  }
  if (!f.bonus && b.natureSanctuaries?.some(zone => zone.sourceId === f.id)) list.push(ability('nature-sanctuary-move', 'Nature’s Sanctuary: przesunięcie', 'bonus', 'Przesuwasz sześcian do 60 stóp, na widoczne podłoże do 120 stóp od ciebie.', { send: { confirmed }, button: 'Przesuń',
    fields: [several('targetIds', 'Kto jest teraz w środku', names(b.fighters.filter(isParty)), { min: 0, value: b.natureSanctuaries.find(zone => zone.sourceId === f.id).members ?? [] })] }));
  if (level >= 5 && uses === 0 && slots.length && !f.wildResurgenceUsed) list.push(ability('wild-resurgence-shape', 'Wild Resurgence: odzyskanie Wild Shape', 'free', 'Raz na turę, gdy nie masz użyć Wild Shape, zamieniasz miejsce na czar na jedno użycie.', { uses: count, button: 'Odzyskaj Wild Shape', fields: [slotField(1)] }));
  if (level >= 5 && uses > 0 && !state.wildResurgenceSlotUsed) list.push(ability('wild-resurgence-slot', 'Wild Resurgence: miejsce 1. kręgu', 'free', 'Raz na długi odpoczynek zamieniasz użycie Wild Shape na miejsce na czar 1. kręgu.', { uses: count, button: 'Zyskaj miejsce na czar' }));
  if (level >= 20 && uses > 0 && !state.natureMagicianUsed) list.push(ability('nature-magician', 'Nature Magician', 'free', 'Raz na długi odpoczynek zamieniasz użycia Wild Shape na jedno miejsce na czar: 2 kręgi za każde użycie.', { uses: count, button: 'Zamień na miejsce na czar', fields: [number('uses', 'Ile użyć', 1, Math.min(uses, 4))] }));
  return list;
};

const fighter = ({ b, f }) => {
  const list = [];
  if (f.actionSurgeUses > 0 && !f.actionSurgeUsedThisTurn && !hasTimedModifier(f, 'slow')) list.push(ability('action-surge', 'Action Surge', 'free', 'Jedna dodatkowa akcja w tej turze, inna niż Magia.', { uses: `Action Surge: ${f.actionSurgeUses}/${f.actionSurgeMax}`, button: 'Użyj Action Surge' }));
  if (!f.bonus && f.secondWindUses > 0 && (f.hp < f.maxHp || f.fighter?.tacticalShift)) {
    const half = Math.floor(spellSpeed(f) / 2);
    list.push(ability('second-wind', 'Drugi oddech (Second Wind)', 'bonus', `Odzyskujesz 1k10 + ${fighterClassLevel(f, 'Fighter')} PW.${f.fighter?.tacticalShift ? ` Tactical Shift: w tej samej akcji przechodzisz do ${half} stóp bez ataków okazyjnych.` : ''}`, { uses: `Second Wind: ${f.secondWindUses}/${f.secondWindMax}`, send: { slot: 'bonus', ...(f.fighter?.tacticalShift && { confirmedMovement: true }) }, button: 'Złap drugi oddech',
      fields: [number('roll', 'Wynik k10', 1, 10), ...(f.fighter?.tacticalShift ? [number('shiftFeet', 'Tactical Shift: ruch w stopach (0 = bez ruchu)', 0, half)] : [])] }));
  }
  return list;
};

const monk = ({ f }) => {
  if (f.bonus || f.wildShape || !f.attacks?.some(attack => attack.id === 'unarmed')) return [];
  const focus = `Punkty skupienia: ${f.monkFocus}/${f.monkFocusMax}`;
  return [
    f.monkMartialArts && ability('monk-bonus-attacks', 'Cios bez broni', 'bonus', 'Martial Arts: jeden cios bez broni.', { id: 'monk-martial-arts', send: { slot: 'bonus', mode: 'martial-arts' }, button: 'Zadaj cios' }),
    f.monkFocus > 0 && ability('monk-bonus-attacks', 'Grad ciosów (Flurry of Blows)', 'bonus', `1 punkt skupienia: ${f.monkFlurryAttacks} ciosy bez broni.`, { id: 'monk-flurry', uses: focus, send: { slot: 'bonus', mode: 'flurry' }, button: 'Zadaj grad ciosów' }),
  ].filter(Boolean);
};

const warlock = ({ f }) => {
  const weapons = f.attacks?.filter(attack => attack.pactEligible && !attack.pact) ?? [];
  return f.canBondPact && !f.bonus && !f.wildShape && weapons.length ? [ability('pact-weapon', 'Pact of the Blade: związanie broni', 'bonus', 'Broń, którą masz w ręku, staje się bronią paktu: atakujesz nią z CHA. Musi to być broń wręcz przywołana przez ciebie albo broń magiczna, co potwierdza MG.', { send: { slot: 'bonus', confirmedPact: true }, button: 'Zwiąż broń',
    fields: [select('attackId', 'Broń', weapons.map(attack => ({ value: attack.id, label: attack.name })))] })] : [];
};

const species = ({ f }) => f.adrenalineRushUses > 0 && !f.bonus ? [ability('adrenaline-rush', 'Adrenaline Rush', 'bonus', 'Zryw i tymczasowe PW równe premii z biegłości.', { uses: `Adrenaline Rush: ${f.adrenalineRushUses}/${f.adrenalineRushMax}`, send: { slot: 'bonus' } })]
  : f.draconicFlightAvailable && !f.bonus ? [ability('draconic-flight', 'Lot Smoka (Draconic Flight)', 'bonus', `Przez 10 minut masz szybkość lotu ${spellSpeed(f)} stóp.`, { uses: 'Raz na długi odpoczynek', send: { slot: 'bonus' }, button: 'Rozłóż skrzydła' })] : [];

const rogue = ({ f }) => f.cunningAction && !f.bonus && !f.wildShape ? [
  ability('dash', 'Cunning Action: Zryw', 'bonus', 'Dodatkowy ruch równy twojej szybkości.', { id: 'cunning-dash', send: { slot: 'bonus' }, button: 'Wykonaj Zryw' }),
  ability('disengage', 'Cunning Action: Wycofanie', 'bonus', 'Do końca tury twój ruch nie wywołuje ataków okazyjnych.', { id: 'cunning-disengage', send: { slot: 'bonus' }, button: 'Wycofaj się' }),
  ability('hide', 'Cunning Action: Ukrycie', 'bonus', hideText, { id: 'cunning-hide', send: { slot: 'bonus' }, button: 'Ukryj się' }),
] : [];
const hideText = 'Test Stealth przeciw ST 15. Musisz być mocno przesłonięty albo za osłoną co najmniej trzech czwartych i poza wzrokiem wrogów, co potwierdza MG.';

const onTurn = [fighter, monk, rogue, paladin, cleric, druid, warlock, species];

// After a failed check, also outside the character's own turn.
function tacticalMind(f) {
  const test = f.lastAbilityCheck;
  return f.actionSurgeMax > 0 && test && !test.attempted && test.total < test.dc && f.secondWindUses > 0
    ? [ability('tactical-mind', 'Tactical Mind', 'free', 'Test nieudany: dodajesz do niego k10. Użycie Second Wind przepada tylko wtedy, gdy test się uda.', { uses: `Second Wind: ${f.secondWindUses}/${f.secondWindMax}`, button: 'Dodaj k10', fields: [number('roll', 'Wynik k10', 1, 10)] })] : [];
}

// What the creature's player sees. "data" avoids reading the sheet twice.
export function abilitiesOf(db, b, f, data = null) {
  if (!b.active || b.scene || !f.characterId || f.hp <= 0 || !living(f) || isIncapacitated(f) || b.flow) return [];
  const own = b.fighters[b.turn]?.id === f.id && f.spellTurnEnded !== b.round && !b.pending && !b.legendaryWindow && !b.fighters.some(other => other.concentrationDC || other.relentlessRagePending);
  if (!own) return tacticalMind(f);
  // In the shape of a beast the sheet does not work.
  if (f.form) return isHiding(f) ? [endHiding(f)] : [];
  const c = data ?? casterData(db, f.characterId), context = { b, f, c };
  return [...tacticalMind(f), ...(isHiding(f) ? [endHiding(f)] : []), ...onTurn.flatMap(list => list(context)).filter(entry => !blocked(f, entry.cost))];
}
// Slow allows an action or a Bonus Action, not both; Confusion takes the Bonus Action.
function blocked(f, cost) {
  const spent = value => Boolean(value && value !== 'Pominięto'), slow = hasTimedModifier(f, 'slow');
  return cost === costs.bonus ? hasTimedModifier(f, 'confusion') || slow && spent(f.action) : cost !== costs.free && slow && spent(f.bonus);
}
const endHiding = f => ability('hide-end', `Koniec ukrycia: ${f.name}`, 'free', 'Ktoś znalazł ukrytą istotę, narobiła hałasu albo wyszła zza osłony. Atak i czar ze składową werbalną kończą ukrycie same.', { send: { actorId: f.id }, button: 'Zakończ ukrycie' });

// What only the GM decides: who stands where. Asked again only about those whose place has changed.
const again = (moved, where) => moved.length ? { due: `Po zmianie miejsca potwierdź, czy stoi ${where}: ${moved.map(other => other.name).join(', ')}.` } : {};
export function rulingsOf(b, f) {
  if (!b.active || b.pending || b.flow) return [];
  const zone = b.natureSanctuaries?.find(zone => zone.sourceId === f.id), list = [];
  const near = (kind, key, name, text) => list.push(ability(kind, name, 'free', `${text} Wybór obowiązuje, dopóki ${f.name} albo ten wróg nie zmieni miejsca.`, { button: 'Zapisz', send: { confirmed: true }, ...again(rageToConfirm(b, f, key), 'do 5 stóp'),
    fields: [several('targetIds', `Wrogowie do 5 stóp od: ${f.name}`, names(b.fighters.filter(other => isParty(other) !== isParty(f) && other.hp > 0)), { min: 0, value: f.rage[key] ?? [] })] }));
  if (f.rage?.animal === 'wolf') near('wolf-aura', 'wolfTargets', 'Wilk: kto stoi do 5 stóp', 'Sojusznicy mają ułatwienie ataków przeciw tym wrogom.');
  if (f.rage?.power === 'lion') near('barb-lion-targets', 'lionTargets', 'Lew: kto stoi do 5 stóp', `Ci wrogowie mają utrudnienie ataków przeciw innym celom niż ${f.name}.`);
  if (zone) list.push(ability('nature-sanctuary-members', 'Nature’s Sanctuary: kto jest w środku', 'free', 'Osłona i odporność obejmują wybranych. Sanktuarium stoi w miejscu, więc ruch druida go nie przesuwa. Wybór obowiązuje istotę, dopóki nie zmieni ona miejsca albo druid nie przesunie sanktuarium.', { button: 'Zapisz', ...again(sanctuaryToConfirm(b, zone), 'w sanktuarium'),
    fields: [several('targetIds', 'W sześcianie 15 stóp', names(b.fighters.filter(isParty)), { min: 0, value: zone.members ?? [] })] }));
  if (f.aura) { const around = b.fighters.filter(other => other !== f && sameSide(other, f) && living(other)), inside = auraMembers(b, f), moved = auraToConfirm(b, f); list.push(ability('aura-members', `Aura paladyna: kto stoi do ${f.aura.feet} stóp`, 'free', `${f.name} jest w niej zawsze. ${f.aura.save ? `Aura of Protection: +${f.aura.save} do rzutów obronnych.` : ''}${f.aura.courage ? ' Aura of Courage: Frightened nie działa.' : ''} Aplikacja dolicza to sama, dopóki paladyn albo ta istota nie zmieni miejsca. Aura gaśnie, gdy paladyn jest Incapacitated.`, { button: 'Zapisz', ...again(moved, 'w aurze'),
    fields: [several('targetIds', `W aurze: ${f.name}`, names(around), { min: 0, value: around.filter(other => inside.includes(other)).map(other => other.id) })] })); }
  if (isHiding(f)) list.push(endHiding(f));
  return list;
}
