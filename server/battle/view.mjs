import { dodgeAttackDisadvantage, dodging } from '../dodge.mjs';
import { knockedOut } from '../../shared/knockout.mjs';
import { lionDisadvantage, wolfAttackAdvantage } from '../../shared/barbarian.mjs';
import { timedSize, timedDarkvision, timedAc } from '../../shared/timed-effects.mjs';
import { monsterMultiattack } from '../monsters.mjs';
import { blurDisadvantage, conditionsOf, invisibleBenefits, outlinedAdvantage } from '../../shared/conditions.mjs';
import { spellSpeed, spellFlySpeed, spellClimbSpeed } from '../spell-conditions.mjs';
import { vowAttackAdvantage } from '../paladin.mjs';
import { studiedAdvantage, masteryEffects, openGraze, masteryAttackFlags } from '../fighter.mjs';
import { reductionsOf } from '../gm-vitals.mjs';
import { abilitiesOf, rulingsOf } from './abilities.mjs';
import { casterData, publicCaster, resourceState } from '../spell-resources.mjs';
import { masterIn, takesPart } from './fighters.mjs';
import { catalogAttacks, fromCard } from './attack.mjs';
import { isCompanionBlock } from './companions.mjs';
import { isParty } from '../../shared/sides.mjs';
import { openSource } from './secrets.mjs';
import { visibleFighters, visibleTies } from './initiative.mjs';
import { canWithdraw } from '../reactions/flow.mjs';
import { togetherView } from '../reactions/facts.mjs';
import { reactionList } from '../reactions/window.mjs';
import { own } from '../shapes.mjs';
import { suspended } from '../transformations.mjs';

// Lasting effects that change attack rolls of the current creature. They depend on
// data the players do not receive, so the server says how many dice to roll.
function attackHints(b, visible) {
  const actor = b.active && b.fighters[b.turn];
  if (!actor || !visible(actor)) return undefined;
  return Object.fromEntries(b.fighters.filter(target => target.id !== actor.id).map(target => [target.id, hintFor(b, actor, target)]).filter(([, hint]) => hint.advantage || hint.disadvantage));
}
function hintFor(b, actor, target) {
  const master = masteryAttackFlags(actor, target);
  return {
    advantage: Boolean(master.advantage || studiedAdvantage(actor, target) || actor.moonlightStepAdvantage || vowAttackAdvantage(actor, target) || wolfAttackAdvantage(b, actor, target) || outlinedAdvantage(actor, target)),
    disadvantage: Boolean(master.disadvantage || blurDisadvantage(actor, target) || lionDisadvantage(b, actor, target)),
  };
}

const publicForm = ({ form: { id, name, spell } }) => ({ id, name, spell });
// Being Invisible that does not help, like under Faerie Fire, would mislead the form of an attack.
const shownConditions = f => [...conditionsOf(f)].filter(kind => kind !== 'invisible' || invisibleBenefits(f));

// Cards of called creatures and of chosen forms are known to the party, those of monsters only to the GM.
function companionBlocks(blocks = {}) {
  const own = Object.entries(blocks).filter(([id]) => isCompanionBlock(id) || id.startsWith('form:'));
  return own.length ? Object.fromEntries(own) : undefined;
}

// The numbers a player must not learn: the DC of an effect that comes from a
// monster or from nobody known, and everything about a monster's roll beyond its result.
const numbers = ['dc', 'attack', 'attackBonus', 'escapeDC'];
const withoutNumbers = (b, entry, source) => openSource(b, { sourceCharacterId: entry.sourceCharacterId, sourceId: entry[source] }) ? entry
  : { ...entry, ...Object.fromEntries(numbers.filter(key => entry[key] != null).map(key => [key, null])) };
const withoutSecretDc = (gm, b, entries, source) => gm ? entries : entries?.map(entry => withoutNumbers(b, entry, source));
const publicSpell = (b, p) => withoutNumbers(b, { ...p, sourceId: p.sourceId ?? p.actorId }, 'sourceId');
const publicEffects = (gm, b, f) => gm ? {} : {
  ...(f.timedEffects && { timedEffects: withoutSecretDc(gm, b, f.timedEffects, 'sourceFighterId') }),
  ...(f.spellConditions && { spellConditions: withoutSecretDc(gm, b, f.spellConditions, 'sourceId') }),
  ...(f.conditionSources && { conditionSources: withoutSecretDc(gm, b, f.conditionSources, 'sourceId') }),
  ...(f.lastAbilityCheck?.secretDc && { lastAbilityCheck: { ...f.lastAbilityCheck, dc: null } }),
  ...(f.barbarianFears && { barbarianFears: withoutSecretDc(gm, b, f.barbarianFears, 'sourceId') }),
};
// The totals of the targets stay on the server: nobody needs them in the form.
const publicTargets = targets => targets.map(({ id, saved, defenseReady }) => ({ id, ...(saved !== undefined && { saved }), ...(defenseReady !== undefined && { defenseReady }) }));

// What the user may see of the battle. The GM gets everything; a player gets no
// data of monsters beyond their name, visible conditions and the damage taken.
export function battleView({ db, user, gm, sessionId, battle, owns }) {
  const publicLog = (entries = battle.log) => {
    const monsterPrefixes = gm ? [] : [...battle.fighters.filter(f => !isParty(f)), ...(battle.defeatedMonsters ?? [])]
      .map(f => `${f.name} → `);
    return entries.filter(entry => !entry.endsWith(': Pominięto.') || entry.startsWith('GM: ')).map(entry => {
      const clean = entry.replace(/ vs KP -?\d+/g, '');
      return monsterPrefixes.some(prefix => clean.startsWith(prefix))
        ? clean.replace(/: \d+ \+ -?\d+:/, ':').replace(/ · wynik ataku -?\d+\.$/, '.')
        : clean;
    });
  };
  // A question goes to the one who answers it and to the GM, who may finish it for
  // an absent player. Everybody else learns only whom the battle is waiting for.
  const asked = question => question.to ? battle.fighters.find(f => f.id === question.to) : null;
  const flowView = ({ id, unit, questions, log, rolled, again }) => {
    const mine = question => { const f = asked(question); return f ? owns(f) && takesPart(db, sessionId, f) : Boolean(gm); };
    return { id, ...(again && { again }), canUndo: Boolean(gm) && canWithdraw({ unit, rolled }), log: publicLog(log),
      waitingFor: [...new Set(questions.map(question => isParty(asked(question)) ? asked(question).name : 'MG'))],
      questions: questions.filter(question => gm || mine(question)).map(({ secretDc, subject, ...question }) => ({ ...question, ...(secretDc && !gm && { dc: null }), ...hinted(question), mine: mine(question), ...(gm && asked(question) && !mine(question) && { absent: !takesPart(db, sessionId, asked(question)) }) })) };
  };
  // One reading of a sheet serves the card and the list of abilities.
  const sheets = new Map(), sheet = f => { sheets.set(f.id, casterData(db, f.characterId)); return sheets.get(f.id); };
  // The attack of a reaction needs the same hint as one made on a turn.
  const hinted = question => question.kind === 'attack' ? { hint: hintFor(battle, asked(question), battle.fighters.find(f => f.id === question.targetId)) } : {};
  return {
    battle: battle ? { ...battle, ...(battle.flow && { flow: flowView(battle.flow) }), closeTogether: gm ? togetherView(battle) : undefined, followers: undefined, events: undefined, facts: undefined, postponed: undefined,
      rollsLater: gm || !battle.rollsLater ? battle.rollsLater : Object.fromEntries(Object.entries(battle.rollsLater).filter(([id]) => owns(battle.fighters.find(f => f.id === id)))),
      ...(battle.spellZones && { spellZones: withoutSecretDc(gm, battle, battle.spellZones, 'sourceId') }),
      initiativeTies: visibleTies(battle.initiativeTies, gm),
      monsterStatBlocks: gm ? battle.monsterStatBlocks : companionBlocks(battle.monsterStatBlocks),
      defeatedMonsters: gm ? battle.defeatedMonsters : battle.defeatedMonsters?.map(f => ({ id: f.id, name: f.name, damageTaken: f.damageTaken })),
      fighters: visibleFighters(battle, gm).map(f => !gm && !isParty(f) ? {
        id: f.id, name: f.name, hidden: true, ...(f.falling ? { falling: true } : {}), attackDisadvantage: dodgeAttackDisadvantage(f, battle.fighters.find(a => a.id === battle.pending?.actorId) ?? battle.fighters[battle.turn]),
        ...(knockedOut(f) ? { knockedOut: true } : {}), ...(f.form && { form: publicForm(f) }),
        // A dominated creature obeys openly; its master gives the orders.
        ...(masterIn(battle, f) && { masterId: masterIn(battle, f).id, ...(f.order && { order: f.order }) }),
        ...(f.seenInvisibleIds?.length ? { seenInvisibleIds: f.seenInvisibleIds } : {}),
        ...(shownConditions(f).length ? { visibleConditions: shownConditions(f) } : {}),
        ...(masteryEffects(f).length ? { masteryEffects: masteryEffects(f) } : {}),
        damageTaken: f.damageTaken ?? Math.max(0, f.maxHp - f.hp),
      } : { ...f, hidden: undefined, ...(f.form && { form: { ...publicForm(f), ...(suspended(f).length && { suspended: suspended(f) }), ...(own(f).rage && { raging: true }) } }), ...publicEffects(gm, battle, f), ...(masterIn(battle, f) && { masterId: masterIn(battle, f).id }), attacks: !fromCard(f) ? f.attacks.map(a => ({ ...a, reach: (a.reach ?? 5) + (f.rageProfile?.worldTree && f.level >= 10 && a.roots && battle.fighters[battle.turn].id === f.id ? 10 : 0) })) : catalogAttacks(battle, f), ...(fromCard(f) && { monsterMultiattack: monsterMultiattack(battle.monsterStatBlocks?.[f.monsterStatBlockId]) }), swimSpeed: f.swimSpeed ? spellSpeed({ ...f, speed: f.swimSpeed }) : 0, tremorsense: f.speciesEffects?.stonecunning ? 60 : 0, size: timedSize(f), flySpeed: spellFlySpeed(f), climbSpeed: spellClimbSpeed(f), darkvision: timedDarkvision(f), canHover: Boolean(f.divineForm) || (f.timedEffects?.some(e => e.modifiers.hover) ?? false), ac: timedAc(f), speed: spellSpeed(f), dodge: dodging(f), divineSense: f.divineSense?.expiresAt > Date.now() && f.hp > 0 && !f.incapacitated && !f.unconscious && !(f.deathFailures >= 3) ? f.divineSense : null, offered: undefined, mutedReactions: undefined, alwaysReactions: undefined, orderedBy: undefined, askAlways: undefined, ...(gm || owns(f) ? { reactionList: reactionList(f), askAlways: f.askAlways } : {}), ...(f.characterId && (gm || f.ownerId === user.id) ? { spellcasting: publicCaster(db, f.characterId, sheet(f)), reductions: reductionsOf(resourceState(db, f.characterId, { persistDefault: false })) } : {}) }),
      pending: battle.pending?.fanaticalTargetId && battle.fighters.find(f => f.id === battle.pending.fanaticalTargetId)?.ownerId === user.id ? { kind: 'spell', actorId: battle.pending.actorId, spellName: battle.pending.spellName, stage: 'save', fanaticalTargetId: battle.pending.fanaticalTargetId, dc: gm ? battle.pending.dc : publicSpell(battle, battle.pending).dc, attackBonus: 0, spec: { mode: 'save', save: battle.pending.spec.save, dice: 0, sides: 0 }, targets: [{ id: battle.pending.fanaticalTargetId, saved: false }] } : !gm && battle.pending && !(battle.pending.reactive && battle.fighters.find(f => f.id === battle.pending.sourceId)?.ownerId === user.id) && !isParty(battle.fighters.find(f => f.id === battle.pending.actorId))
        ? { kind: 'waiting', actorId: battle.pending.actorId } : battle.pending?.kind === 'sanctuary' ? { kind: 'sanctuary', actorId: battle.pending.actorId, targetId: battle.pending.targetId, dc: gm || openSource(battle, battle.pending.ward) ? battle.pending.dc : null, stage: battle.pending.stage, visited: battle.pending.visited } : !gm && battle.pending?.kind === 'spell'
          ? { ...battle.pending, dc: publicSpell(battle, battle.pending).dc, ...(battle.pending.attackBonus != null && { attackBonus: publicSpell(battle, battle.pending).attackBonus }), targets: publicTargets(battle.pending.targets) } : battle.pending,
      grazeOffer: openGraze(battle) && { actorId: battle.lastRoll.actorId, targetId: battle.lastRoll.targetId, amount: openGraze(battle).amount, melee: openGraze(battle).melee },
      attackHints: attackHints(battle, f => gm || owns(f)),
      lastRoll: undefined, retaliations: undefined, retaliationSuspended: undefined, weaponAfterAttack: undefined,
      logOffset: undefined, log: publicLog(),
    } : null,
    // What can be used now: by the creatures of this user, and the rulings of the GM.
    abilities: Object.fromEntries((battle?.fighters ?? []).filter(f => owns(f) && takesPart(db, sessionId, f) || gm)
      .map(f => [f.id, [...(owns(f) && takesPart(db, sessionId, f) ? abilitiesOf(db, battle, f, sheets.get(f.id)) : []), ...(gm ? rulingsOf(battle, f) : [])]]).filter(([, list]) => list.length)),
    gm: Boolean(gm), controlledIds: battle?.fighters.filter(f => takesPart(db, sessionId, f) && owns(f)).map(f => f.id) ?? [],
    ...(gm && { absentIds: battle?.fighters.filter(f => !takesPart(db, sessionId, f)).map(f => f.id) ?? [] }),
  };
}
