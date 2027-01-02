import { randomUUID } from 'node:crypto';
import { check as requireValue, RuleError } from '../../shared/errors.mjs';
import { isIncapacitated } from '../../shared/conditions.mjs';
import { spareInspirationView } from '../inspiration.mjs';
import { resourceState, saveResources } from '../spell-resources.mjs';
import { log, saveBattleLog } from '../battle-log.mjs';
import { usesPlayerChoice } from '../on-behalf.mjs';
import { canWithdraw, emit, memory, Question, Refusal, run, signature, takeDamageNotes, takeThrown } from '../reactions/flow.mjs';
import { diceOf, keepThrown } from '../reactions/dice.mjs';
import { handleEvent } from '../reactions/events.mjs';
import { readAnswer } from '../reactions/questions.mjs';
import { rollsLater } from '../reactions/d20.mjs';
import '../reactions/index.mjs';
import { controls, persistVitals, takesPart } from './fighters.mjs';
import { readBattle } from './load.mjs';
import { startBattle, openScene, openBattle, endBattle, nextTurn, discardUnresolved } from './turns.mjs';
import { decideOrder, isOrdering } from './initiative.mjs';
import { synchronize, settle, beginAction } from './settle.mjs';
import { attack, attacksOf, graze, rollDamage } from './attack.mjs';
import { damage, loseHitPoints, spare } from './damage.mjs';
import { handleCombatSpell } from '../spell-combat.mjs';
import { byId } from '../reactions/world.mjs';
import { performAction } from './actions.mjs';
import { useSheet } from './sheet.mjs';
import { sealPools } from '../../shared/temp-hp.mjs';

// One request can take several steps: the action itself, then every event it has
// caused. A step that needs a decision leaves no trace except its question, see
// server/reactions/flow.mjs.
export function battleSteps({ db, game, sessionId, reactionsEnabled }) {
  // What the character sheet is told about its own action in a scene.
  let answerOfSheet = null;
  const store = battle => {
    sealPools(battle);
    const state = { ...battle, log: undefined, reactionsEnabled: undefined };
    db.prepare('INSERT INTO session_battles (session_id, data) VALUES (?, ?) ON CONFLICT(session_id) DO UPDATE SET data = excluded.data').run(sessionId, JSON.stringify(state));
    saveBattleLog(db, battle);
  };

  function contextFor(battle, unit) {
    const user = { id: unit.userId, role: unit.gm ? 'gm' : 'player' };
    const context = { db, user, gm: unit.gm, b: battle, log, persistVitals };
    const turn = (f, body) => ({ db, b: context.b, body, gm: true, current: context.b.fighters[context.b.turn], actor: f, activeMember: takesPart, canControl: () => true });
    context.engine = {
      attacksOf: f => attacksOf(context.b, f),
      attack: (f, body) => attack(turn(f, body)),
      damage: (f, body) => rollDamage(turn(f, body)),
      graze: (f, body) => graze(turn(f, body)),
      // The reaction has checked the moment, so the spell needs no turn of its own.
      cast: body => handleCombatSpell({ ...turn(byId(body.actorId), { ...body, kind: 'cast', slot: 'reaction', byReaction: true }), user, damage, persistVitals, log, spare }),
      // A readied spell: it has been cast and paid for already.
      release: (body, cast) => handleCombatSpell({ ...turn(byId(body.actorId), { ...body, kind: 'cast', slot: 'reaction' }), user, damage, persistVitals, log, spare, resumingCast: { cast } }),
    };
    context.loseHp = (f, amount) => loseHitPoints(db, f, amount);
    context.damage = (f, amount, type, options) => damage(db, f, amount, false, type, false, null, options);
    return context;
  }

  // The request of a player or of the GM, as it was sent.
  function request(context, { action, body }) {
    const { user, gm } = context;
    let battle = context.b;
    const owns = f => controls(context.b, f, user, gm);
    const before = beginAction(db, battle, action, body);
    if (battle && ['next', 'end'].includes(action)) delete battle.weaponAfterAttack;
    if (battle?.active && action === 'next') {
      // A surplus is given at once. The GM can decide for a player who is away.
      const undecided = battle.fighters.find(f => f.characterId && spareInspirationView(db, f.characterId));
      requireValue(!undecided, `${undecided?.name} ma nadmiarową heroiczną inspirację. Najpierw trzeba ją oddać albo z niej zrezygnować.`);
      for (const f of battle.fighters.filter(f => f.characterId)) {
        const state = resourceState(db, f.characterId);
        if (state.inspiringMagicOpen) { delete state.inspiringMagicOpen; saveResources(db, f.characterId, state); }
      }
    }
    // Until the order is settled the battle has not begun: nothing runs out and
    // nobody acts. The GM can still close it.
    const ordering = isOrdering(battle);
    let step = action, done = { body, activeMember: takesPart, damageSourceId: before.damageSourceId };
    if (action === 'start') battle = context.b = (body.scene === true ? openScene : startBattle)({ db, user, gm, gameId: game.id, sessionId, body, previous: battle, reactionsEnabled });
    else if (ordering && action !== 'end') {
      decideOrder({ b: battle, gm, body, controls: f => owns(f) && takesPart(db, sessionId, f) });
      if (!isOrdering(battle)) openBattle(db, battle);
      step = 'start';
    } else {
      requireValue(battle?.active, 'Walka nie trwa.');
      if (ordering) openBattle(db, battle, { firstTurn: false });
      const discard = action === 'end' && gm && body.discardUnresolved === true;
      if (discard) {
        discardUnresolved(battle);
        log(battle, 'MG kończy walkę mimo nierozliczonych działań. Pominięto oczekujące rzuty i obrażenia.');
      }
      synchronize({ db, b: battle, action, body });
      // The synchronisation may bring some of them back.
      if (discard) discardUnresolved(battle);
      if (action === 'end') endBattle(battle, gm);
      else if (action === 'next') nextTurn({ db, b: battle, gm, user, activeMember: takesPart, seconds: body.seconds });
      else if (body.kind === 'sheet') { const data = useSheet({ db, user, b: battle, body, canControl: f => owns(f) && takesPart(db, sessionId, f) }); if (answerOfSheet) answerOfSheet.data = data; }
      else done = performAction({ db, user, gm, b: battle, body, before, owns, reactionsEnabled });
    }
    if (!isOrdering(battle)) settle({ db, b: battle, action: step, before, ...done });
    reportDamage(battle, done.damageSourceId);
  }
  // Whatever can still be answered after the step.
  function event({ b: battle }) {
    const before = beginAction(db, battle, 'event', { kind: 'reaction' });
    const next = battle.events.shift();
    if (!battle.events.length) delete battle.events;
    handleEvent(next);
    settle({ db, b: battle, action: 'act', body: { kind: 'reaction' }, before, damageSourceId: null, activeMember: takesPart });
    reportDamage(battle, null);
  }
  function reportDamage(battle, sourceId) {
    const notes = takeDamageNotes().map(note => ({ ...note, sourceId: note.sourceId === undefined ? sourceId : note.sourceId }));
    for (const source of new Set(notes.map(note => note.sourceId))) {
      const victims = notes.filter(note => note.sourceId === source);
      if (battle.active) emit(battle, { type: 'damaged', sourceId: source ?? null, victims });
    }
  }

  function step(battle, unit, { answers = {}, skip = false, ...kept } = {}) {
    const lines = battle ? (battle.logOffset ?? 0) + battle.log.length : 0;
    const context = contextFor(battle, unit);
    const work = () => unit.type === 'request' ? request(context, unit) : event(context);
    db.exec('SAVEPOINT battle_step');
    try {
      if (reactionsEnabled) run({ answers, skip, ...kept, context }, work); else work();
      db.exec('RELEASE battle_step');
      return context.b;
    } catch (error) {
      db.exec('ROLLBACK TO battle_step; RELEASE battle_step');
      if (error instanceof Refusal && Object.keys(answers).length) {
        const same = readBattle(db, sessionId, reactionsEnabled);
        delete same.flow;
        log(same, `${error.message} Nic nie zostało zużyte.`);
        return same;
      }
      if (!(error instanceof Question) || !context.b) throw error;
      const progress = context.b.log.slice(Math.max(0, lines - (context.b.logOffset ?? 0)));
      const untouched = readBattle(db, sessionId, reactionsEnabled);
      untouched.flow = { id: randomUUID(), unit, answers, skip, questions: error.questions, log: progress, ...error.state };
      return untouched;
    }
  }
  // What had to wait until the interrupted action was over: a spell or a save
  // started by a reaction, or a move that goes on after it.
  function takePostponed(battle) {
    if (!battle.active || battle.flow || battle.pending || battle.events?.length || !battle.postponed?.length) return;
    // What has been started belongs to the trigger of a prepared action, so it goes first.
    const index = Math.max(0, battle.postponed.findIndex(next => next.type === 'settle')), [next] = battle.postponed.splice(index, 1), there = id => battle.fighters.some(f => f.id === id && !(f.deathFailures >= 3));
    const caster = next.casting && battle.fighters.find(f => f.id === next.pending.actorId);
    if (next.casting && !(caster?.hp > 0 && !isIncapacitated(caster))) {
      battle.postponed = battle.postponed.filter(other => !(other.triggerId === 'cast' && other.causeId === next.pending.actorId));
      battle.slotCasters = (battle.slotCasters ?? []).filter(id => id !== next.pending.actorId);
      log(battle, `${caster?.name ?? 'Rzucający'} nie może dokończyć czaru.`);
      if (!battle.postponed.length) delete battle.postponed;
      return takePostponed(battle);
    }
    if (!battle.postponed.length) delete battle.postponed;
    if (next.type !== 'settle') battle.events = [next];
    else if (there(next.pending.actorId) && (next.pending.targets ?? []).every(target => there(target.id))) battle.pending = next.pending;
    else takePostponed(battle);
  }
  function settleEvents(battle) {
    for (takePostponed(battle); battle.active && battle.events?.length && !battle.flow; takePostponed(battle)) {
      store(battle);
      try { battle = step(battle, { type: 'event', userId: null, gm: true }); } catch (error) {
        // A reaction that cannot be offered must not undo the action before it.
        if (!(error instanceof RuleError)) throw error;
        battle = readBattle(db, sessionId, reactionsEnabled);
        battle.events.shift();
        log(battle, `Pominięto reakcję: ${error.message}`);
      }
    }
    if (!battle.active) { delete battle.events; delete battle.postponed; }
    return battle;
  }

  function answer(battle, { body, user, gm }) {
    const { flow } = battle, question = flow.questions.find(q => q.key === body.key);
    requireValue(body.flowId === flow.id && question, 'To pytanie jest już nieaktualne. Odświeżono widok.');
    const f = question.to && battle.fighters.find(f => f.id === question.to);
    const mine = f ? controls(battle, f, user, gm) && takesPart(db, sessionId, f) : gm;
    requireValue(mine || gm, 'Na to pytanie odpowiada inna osoba.');
    const value = readAnswer(question, keepThrown(question, body));
    if (!mine) {
      const present = takesPart(db, sessionId, f);
      requireValue(!present || body.confirmedTakeover === true, `${f.name}: gracz jest w sesji i może zdecydować sam. Potwierdź, że rozstrzygasz za niego.`);
      requireValue(!value.option || question.gmMay, 'O użyciu reakcji i zasobów decyduje gracz. MG może ją za niego pominąć.');
      requireValue(!usesPlayerChoice(value.action), 'O użyciu dodatkowej zdolności decyduje tylko gracz. Rozstrzygnij rzut bez niej.');
      value.note = `MG rozstrzyga za gracza${present ? ' obecnego w sesji' : ''}: ${f.name} — ${value.pass ? 'bez reakcji' : question.title}.`;
    }
    value.of = signature(question);
    const threw = diceOf(question, value);
    if (threw) value.threw = threw;
    takeThrown(flow, question);
    flow.answers[question.key] = value;
    flow.questions = flow.questions.filter(q => q !== question);
    if (flow.questions.length) return battle;
    try { return resume(battle); } catch (error) {
      const message = error instanceof RuleError && hindrance({ ...flow, answers: Object.fromEntries(Object.entries(flow.answers).filter(([key]) => key !== question.key)) });
      if (!message) throw error;
      const same = readBattle(db, sessionId, reactionsEnabled);
      delete same.flow;
      log(same, `Rozpoczętego działania nie da się dokończyć: ${message} Nic nie zostało zużyte.`);
      return same;
    }
  }
  // Something changed while the question waited, for example the sheet, and the
  // action is not possible any more whatever the answer. Nobody may be stuck then.
  function hindrance({ unit, answers, skip, ...state }) {
    const same = readBattle(db, sessionId, reactionsEnabled);
    delete same.flow;
    try { step(same, unit, { answers, skip, ...memory(state) }); return null; } catch (error) { if (error instanceof RuleError) return error.message; throw error; }
  }
  function resume(battle, change = {}) {
    const { unit, answers, skip, ...state } = { ...battle.flow, ...change };
    delete battle.flow;
    return step(battle, unit, { answers, skip, ...memory(state) });
  }

  // The forms of these creatures ask for the dice of a d20 only after the declaration.
  function watchRolls(battle) {
    delete battle.rollsLater;
    if (!reactionsEnabled || !battle.active) return;
    const later = run({ context: contextFor(battle, { userId: null, gm: true }) }, rollsLater);
    if (Object.keys(later).length) battle.rollsLater = later;
  }

  return function handle(battle, { action, body, user, gm, result = null }) {
    answerOfSheet = result;
    if (battle?.flow && !(action === 'end' && gm && body.discardUnresolved === true)) {
      const decision = action === 'act' ? body.kind : null;
      if (decision === 'flow-answer') battle = answer(battle, { body, user, gm });
      else if (decision === 'flow-skip') {
        requireValue(gm && body.flowId === battle.flow.id, 'Pozostałe reakcje pomija tylko MG.');
        log(battle, 'MG pomija pozostałe reakcje.');
        store(battle);
        battle = resume(battle, { skip: true });
      } else if (decision === 'flow-undo') {
        requireValue(gm && body.flowId === battle.flow.id && canWithdraw(battle.flow), 'Rozpoczęte działanie może wycofać tylko MG, zanim ktokolwiek rzuci kośćmi.');
        delete battle.flow;
        log(battle, 'MG wycofuje rozpoczęte działanie. Żaden koszt nie został zużyty.');
      } else requireValue(false, 'Najpierw rozstrzygnijcie oczekującą reakcję.');
    } else {
      if (battle) { delete battle.flow; if (action === 'end') delete battle.events; }
      // Initiative is rolled: the scene that led to it is over.
      if (action === 'start' && gm && battle?.active && battle.scene && body.scene !== true) {
        battle = step(battle, { type: 'request', action: 'end', body: {}, userId: user.id, gm: true });
        store(battle);
      }
      battle = step(battle, { type: 'request', action, body, userId: user.id, gm: Boolean(gm) });
    }
    battle = settleEvents(battle);
    watchRolls(battle);
    battle.version++;
    store(battle);
    return battle;
  };
}
