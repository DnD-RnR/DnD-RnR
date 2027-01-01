import { check } from '../../shared/errors.mjs';
import { companionSources, touchReach } from '../../shared/companions.mjs';
import { conditionSourcesOf } from '../../shared/conditions.mjs';
import { hasTimedModifier } from '../../shared/timed-effects.mjs';
import { damageTypeName } from '../../shared/warlock.mjs';
import { callCompanion, changeCompanion, companionsOf } from '../companions.mjs';
import { endTimedCondition } from '../conditions.mjs';
import { endConcentration } from '../concentration.mjs';
import { giveCreature, joinBattle, ownPool, removeCompanion } from '../battle/companions.mjs';
import { casterData, resourceState } from '../spell-resources.mjs';
import { reactionAttack } from './attacks.mjs';
import { askSave } from './d20.mjs';
import { onEvent } from './events.mjs';
import { confirmed, other, sees, within } from './facts.mjs';
import { agree, causedBy, context } from './flow.mjs';
import { addMark } from './marks.mjs';
import { moveSpecially } from './movement.mjs';
import { rollFor } from './questions.mjs';
import { masterIn } from '../battle/fighters.mjs';
import { alive, allies, byId, canReact, react, sheet } from './world.mjs';
import { define } from './window.mjs';

// Called creatures: what their owner commands, the spells they deliver, and the
// abilities of the spirit of Summon Construct.
const say = line => { const { b, log } = context(); log(b, line); };
const knows = (f, id) => sheet(f)?.invocations.includes(id);

const commands = {
  // Pact of the Chain and of the Legion: an attack given to the familiar, which
  // uses its own reaction. With the later invocation also a Bonus Action.
  'companion-attack'({ f, body, familiar }) {
    check(familiar?.summon.kind === 'familiar', 'Wybierz obecnego chowańca.');
    const bonus = body.slot === 'bonus', target = byId(body.targetId);
    check(target && target !== familiar && target !== f && alive(target), 'Wybierz cel ataku chowańca.');
    if (bonus) {
      const name = familiar.summon.boon === 'chain' ? 'Investment of the Chain Master' : familiar.summon.boon === 'void' ? 'Call of the Void' : null;
      check(name && !f.bonus, 'Quick Attack wymaga odpowiedniej inwokacji i wolnej akcji dodatkowej.');
      f.bonus = `${name}: Quick Attack`;
    } else {
      check(knows(f, 'pact-of-the-chain') || knows(f, 'pact-of-the-legion'), 'Oddanie ataku chowańcowi wymaga Pact of the Chain albo Pact of the Legion.');
      check(canReact(familiar), `${familiar.name}: reakcja jest niedostępna.`);
      check(!f.wildShape && !f.pactAttackOnly && (!f.action || f.action === 'Atak' && f.attacksLeft > 0), 'Chowaniec zastępuje jeden atak akcji Atak.');
      if (!f.action) { f.action = 'Atak'; f.epicBlinkReady = true; f.attacksLeft = hasTimedModifier(f, 'slow') ? 1 : f.maxAttacks; }
      f.attacksLeft--;
    }
    if (familiar.summon.boon === 'chain') {
      check([undefined, null, 'normal', 'Necrotic', 'Radiant'].includes(body.damageType), 'Wybierz zwykłe obrażenia, Necrotic albo Radiant.');
      if (body.damageType) familiar.summon.damageType = body.damageType === 'normal' ? null : damageTypeName(body.damageType);
    }
    say(`${f.name}: ${familiar.name} atakuje (${bonus ? 'akcja dodatkowa' : 'zamiast jednego ataku, reakcja chowańca'}).`);
    reactionAttack(familiar, target, { title: `${familiar.name}: atak`, reason: 'Atak na rozkaz', only: () => true, slot: !bonus });
  },
  'companion-summon'({ f, body, db, b }) {
    check(!f.action && !f.wildShape && !f.rage, 'Przywołanie wymaga akcji Magic i możliwości rzucania czarów.');
    check(companionSources[body.via]?.action && !casterData(db, f.characterId).blocked, 'Tego przywołania nie można teraz wykonać akcją.');
    const { entry } = callCompanion(db, f.characterId, body);
    f.action = `${companionSources[body.via].label}: Find Familiar`;
    joinBattle(db, b, f, entry, body.initiativeRoll);
  },
  'companion-dismiss'({ f, db, b, familiar }) {
    check(familiar?.summon.kind === 'familiar' && !f.action, 'Odesłanie obecnego chowańca wymaga akcji Magic.');
    f.action = 'Odesłanie chowańca';
    changeCompanion(db, f.characterId, familiar.summon.companionId, entry => { Object.assign(entry, { away: true, hp: familiar.hp, tempHp: ownPool(familiar), initiative: { startedAt: b.startedAt, value: familiar.initiative } }); });
    removeCompanion(b, familiar);
    say(`${f.name}: ${familiar.name} znika w kieszonkowym wymiarze.`);
  },
  'companion-recall'({ f, body, db, b }) {
    const entry = companionsOf(resourceState(db, f.characterId)).find(entry => entry.id === body.companionId);
    check(entry?.kind === 'familiar' && !f.action && !b.fighters.some(other => other.summon?.companionId === entry.id), 'Przywrócenie chowańca wymaga akcji Magic.');
    f.action = 'Powrót chowańca';
    joinBattle(db, b, f, changeCompanion(db, f.characterId, entry.id, own => { own.away = false; }), body.initiativeRoll);
  },
  'companion-release'({ f, db, b, familiar }) {
    check(familiar?.summon.kind === 'familiar' && !f.action, 'Odesłanie obecnego chowańca wymaga akcji Magic.');
    f.action = 'Odesłanie chowańca na zawsze';
    changeCompanion(db, f.characterId, familiar.summon.companionId, () => false);
    removeCompanion(b, familiar);
    say(`${f.name}: ${familiar.name} odchodzi na zawsze.`);
  },
  'companion-senses'({ f, familiar }) {
    check(familiar?.summon.kind === 'familiar' && !f.bonus, 'Zmysły chowańca wymagają akcji dodatkowej.');
    agree(confirmed(f, [within(f, familiar, 100)], 'zmysły chowańca'), 'MG: chowaniec jest dalej niż 100 stóp.');
    f.bonus = 'Zmysły chowańca';
    say(`${f.name}: widzi i słyszy zmysłami ${familiar.name} do początku następnej tury.`);
  },
};
export function handleCompanion({ db, b, body, gm, canControl, activeMember, log }) {
  if (['companion-give', 'companion-call'].includes(body.kind)) {
    const owner = b.fighters.find(other => other.id === body.ownerId);
    check(gm && !b.pending && (owner?.characterId || body.kind === 'companion-give' && body.ownerId == null), 'Istotę przekazuje graczowi MG, po rozliczeniu rozpoczętych działań.');
    if (body.kind === 'companion-give') {
      const f = b.fighters.find(other => other.id === body.fighterId);
      giveCreature(b, f, owner, body.follows === true);
      log(b, owner ? `MG: ${f.name} jest pod kontrolą gracza postaci ${owner.name}.` : `MG przejmuje: ${f.name}.`);
    } else {
      check(Number.isInteger(body.level) && body.level >= 1 && body.level <= 9, 'Podaj krąg czaru.');
      joinBattle(db, b, owner, callCompanion(db, owner.characterId, { via: body.via, form: body.form, spirit: body.spirit, name: body.name, travel: body.travel, level: body.level }).entry, body.initiativeRoll);
    }
    return true;
  }
  const isOrder = body.kind === 'dominate-order';
  if (!isOrder && !Object.hasOwn(commands, body.kind)) return false;
  const f = b.fighters[b.turn];
  check(f.characterId && canControl(f) && activeMember(db, b.sessionId, f) && alive(f) && !b.pending && !b.fighters.some(other => other.concentrationDC), 'Rozkazy wydajesz w swojej turze, po rozliczeniu rozpoczętych działań.');
  if (isOrder) {
    const target = b.fighters.find(other => other.id === body.targetId);
    check(target && masterIn(b, target)?.id === f.id, 'Rozkaz wydajesz istocie pod działaniem twojego Dominate.');
    check(typeof body.order === 'string' && body.order.trim() && body.order.length <= 300, 'Opisz rozkaz.');
    target.order = body.order.trim();
    context()?.log(b, `${f.name} → ${target.name}: rozkaz (Dominate, bez akcji): ${target.order}`);
    return true;
  }
  check(context(), 'Reakcje są wyłączone, a ta zdolność ich wymaga.');
  commands[body.kind]({ f, body, db, b, familiar: b.fighters.find(other => other.id === body.companionId && other.summon?.ownerId === f.id) });
  return true;
}

// A spell with a range of Touch delivered by a familiar (100 feet) or the
// homunculus (120 feet), with the reaction of that creature.
export function courierFor(b, caster, spell, body) {
  if (body.deliverBy == null) return null;
  const courier = b.fighters.find(f => f.id === body.deliverBy), feet = touchReach(courier?.summon?.kind);
  check(context() && courier?.summon?.ownerId === caster.id && feet && canReact(courier), 'Czar dotykowy dostarcza własny chowaniec albo homunkulus z wolną reakcją.');
  check(/touch|dotyk/i.test(spell.range ?? ''), 'Istota może dostarczyć tylko czar o zasięgu Touch.');
  agree(confirmed(caster, [within(caster, courier, feet), other(`${courier.name} może dotknąć celu.`)], `${spell.name} przez: ${courier.name}`), `${caster.name}: MG — ${courier.name} nie może dostarczyć czaru.`);
  return courier;
}
export function deliver(courier, spell) {
  react(courier, `Dostarcza: ${spell.name}`);
  say(`${courier.name}: dostarcza ${spell.name} własną reakcją.`);
}

const spirit = (f, form) => f.summon?.kind === 'construct' && f.summon.form === form;
define({
  id: 'berserk-lashing', rule: 'R62', name: 'Berserk Lashing', on: 'damaged',
  offer(f, event) {
    const { source } = event;
    if (!spirit(f, 'clay') || !canReact(f) || !source || source === f || !alive(source) || !event.victims.some(note => note.f === f)) return null;
    return { useful: !allies(f, source), text: `Slam: ${source.name}. Gdy to niemożliwe, ruch do połowy szybkości w jego stronę bez ataków okazyjnych.` };
  },
  use(f, { source }) {
    if (confirmed(f, [within(f, source, 5)], 'Berserk Lashing — czy sięga celu')) { reactionAttack(f, source, { title: 'Berserk Lashing', reason: 'Berserk Lashing' }); return; }
    react(f, 'Berserk Lashing');
    moveSpecially(f, { share: 0.5, name: `Berserk Lashing (w stronę: ${source.name})`, provokes: false });
  },
}, {
  // No reaction: the spirit only has to see the creature.
  id: 'stony-lethargy', rule: 'R62', name: 'Stony Lethargy', on: 'turn-start',
  offer(f, { f: mover }) {
    return spirit(f, 'stone') && f !== mover && alive(mover) && alive(f) ? { useful: !allies(f, mover), cost: 'bez reakcji', price: 0, facts: [within(f, mover, 10), sees(f, mover)], text: `${mover.name}: WIS przeciw ST ${ownerDc(f)}; porażka to brak ataków okazyjnych i połowa szybkości do początku następnej tury.` } : null;
  },
  use(f, { f: mover }) {
    if (askSave(mover, 'wis', ownerDc(f), { title: 'Stony Lethargy', casterId: f.summon.ownerId }).success) return;
    addMark(context().b, mover, { kind: 'lethargy', ownerId: mover.id, name: 'Stony Lethargy' });
    say(`${mover.name}: Stony Lethargy — połowa szybkości i brak ataków okazyjnych.`);
  },
});
function ownerDc(f) {
  const c = casterData(context().db, f.summon.characterId);
  return c.spells.find(spell => spell.id === 'summon-construct')?.dc ?? c.dc;
}
function burn(f, target, why) {
  const rolled = rollFor(f, `Heated Body: ${target.name}`, 1, 10);
  causedBy(f.id, () => context().damage(target, rolled, 'ogień'));
  say(`${f.name}: Heated Body → ${target.name}, ${target.lastDamage.amount} obrażeń (${why}).`);
}
// The damage of the hit comes first, then the heat.
onEvent('damaged', event => {
  const source = byId(event.sourceId);
  if (!source || !alive(source)) return;
  for (const f of new Set(event.victims.filter(note => note.attack && note.melee).map(note => byId(note.targetId)))) if (f && f !== source && spirit(f, 'metal')) burn(f, source, 'trafienie wręcz');
});
onEvent('turn-start', ({ actorId }) => {
  const mover = byId(actorId);
  if (!alive(mover)) return;
  const holds = (a, c) => conditionSourcesOf(a, 'grappled').some(entry => entry.sourceId === c.id);
  for (const f of context().b.fighters.filter(f => f !== mover && spirit(f, 'metal') && (holds(mover, f) || holds(f, mover)))) burn(f, mover, 'chwyt na początku tury');
});

// Dominate: a new save after every damage; a success ends the spell.
onEvent('damaged', event => {
  for (const f of new Set(event.victims.filter(note => note.amount > 0).map(note => byId(note.targetId)))) {
    const effect = f && alive(f) && f.timedEffects?.find(effect => effect.modifiers.dominate);
    if (!effect || !askSave(f, 'wis', effect.dc, { title: `${effect.name}: rzut po obrażeniach`, condition: 'charmed', spell: effect.spellId, casterId: effect.sourceFighterId, openDc: Boolean(effect.sourceCharacterId) }).success) continue;
    endTimedCondition(context().db, f, effect.id);
    delete f.order;
    const master = byId(effect.sourceFighterId);
    if (master && master.concentrationKey === effect.concentrationKey) endConcentration(context().db, master);
    say(`${f.name}: ${effect.name} się kończy.`);
  }
});
