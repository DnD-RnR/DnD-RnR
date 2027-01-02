import definitions from '../../../shared/statistics.json' with { type: 'json' };
import { useState } from 'react';
import { TurnActionForm, DamageForm, type useBattle } from './LiveBattle';
import { SpellCastForm } from './CombatSpellForms';
import { SpecialMoveForm } from './MovementForms';
import { DiceInputs, fieldsReady, QuestionFields, readValues, startingValues, type FieldValues } from './QuestionFields';
import { withoutChoices } from './AbsentPlayerRolls';
import { HalflingLuck, halflingFields } from './HalflingLuck';
import { TimedRollInputs } from './TimedEffectControls';
import { LuckInput } from './LuckInput';
import { dcText, RollDice, rollsLater } from './DeclaredRoll';
import { canFocus, FanaticalReroll } from './BarbarianControls';
import { KnowledgeDie } from './InspirationPanels';
import type { CheckQuestion, Combatant, Flow, Question, QuestionOption, RollQuestion, SaveQuestion } from './battle-types';
import { barbarianSaveAdvantage, brutalSaveDisadvantage } from '../../../shared/barbarian.mjs';
import { speciesSaveAdvantage } from '../../../shared/species.mjs';
import { conditionSaveAdvantage, conditionSaveDisadvantage } from '../../../shared/conditions.mjs';
import { hexDisadvantage } from '../../../shared/warlock.mjs';

type Controller = ReturnType<typeof useBattle>;
type Answer = Record<string, unknown>;
type FormProps<Kind extends Question['kind']> = { question: Extract<Question, { kind: Kind }>; pending: boolean; onAnswer: (answer: Answer) => void };

// The one place where the battle waits for a decision: a reaction, dice, a fact
// known to the GM, or the order of simultaneous events. The server decides who is
// asked and what is allowed; here it is only shown.
export function ReactionPanel({ controller }: { controller: Controller }) {
  const { response, pending, mutate } = controller, flow = response!.battle!.flow;
  if (!flow) return null;
  const mine = flow.questions.filter(question => question.mine), others = flow.questions.filter(question => !question.mine);
  const fighters = response!.battle!.fighters, own = mine.map(question => fighters.find(f => f.id === question.to)?.name ?? 'MG');
  const names = flow.waitingFor.filter(name => !own.includes(name)).join(', ');
  return <section className="card reaction-panel" aria-labelledby="reaction-heading">
    <p className="eyebrow">Walka czeka na decyzję</p>
    <h2 id="reaction-heading">{mine.length ? 'Twoja decyzja' : 'Czekamy na reakcję'}</h2>
    <p role="status">{mine.length ? names ? `Czekamy też na: ${names}.` : '' : `Decyduje: ${names}. Walka ruszy dalej po odpowiedzi.`}</p>
    {flow.again && mine.length > 0 && <p role="status">Sytuacja zmieniła się po wcześniejszej odpowiedzi, więc pytanie pada ponownie. Kości, które już padły, zostają.</p>}
    {flow.log.length > 0 && <details><summary>Co się właśnie dzieje</summary><ol className="battle-log">{flow.log.map((line, index) => <li key={index}>{line}</li>)}</ol></details>}
    {mine.map(question => <article className="reaction-question" key={question.key}><QuestionForm controller={controller} flow={flow} question={question} /></article>)}
    {response!.gm && others.map(question => <Takeover key={question.key} controller={controller} flow={flow} question={question} />)}
    {response!.gm && <div className="battle-toolbar reaction-tools">
      {flow.questions.some(question => question.pass) && <button type="button" className="text-button" disabled={pending} onClick={() => { if (window.confirm('Pominąć wszystkie pozostałe reakcje na to zdarzenie?')) void mutate('act', { kind: 'flow-skip', flowId: flow.id }); }}>Pomiń pozostałe reakcje</button>}
      {flow.canUndo && <button type="button" className="text-button" disabled={pending} onClick={() => { if (window.confirm('Wycofać rozpoczęte działanie? Żaden koszt nie zostanie zużyty.')) void mutate('act', { kind: 'flow-undo', flowId: flow.id }); }}>Wycofaj rozpoczęte działanie</button>}
    </div>}
  </section>;
}

// The GM can finish a decision for a player who is away. Using a reaction or a
// resource stays with the player, so then only giving it up is possible.
function Takeover({ controller, flow, question }: { controller: Controller; flow: Flow; question: Question }) {
  const [confirmed, setConfirmed] = useState(false), [open, setOpen] = useState(false);
  const name = controller.response!.battle!.fighters.find(f => f.id === question.to)?.name ?? '';
  return <details open={open} onToggle={e => { setOpen(e.currentTarget.open); if (!e.currentTarget.open) setConfirmed(false); }}><summary>Rozstrzygnij za gracza: {name}</summary>
    <p>{question.absent ? 'Tego gracza nie ma w sesji.' : 'Ten gracz jest w sesji i może zdecydować sam.'} Dziennik walki pokaże, że rozstrzygnął MG.</p>
    {!question.absent && <label className="battle-check"><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />Potwierdzam: gracz odszedł od gry albo prosi, żebym rozstrzygnął za niego.</label>}
    {(question.absent || confirmed) && <QuestionForm controller={controller} flow={flow} question={question} takeover />}
  </details>;
}

const thrownText = (thrown: NonNullable<Question['thrown']>) => Object.values(thrown).flatMap(value => typeof value === 'object' && !Array.isArray(value) ? Object.values(value).flat() : value).join(', ');
function QuestionForm({ controller, flow, question, takeover = false }: { controller: Controller; flow: Flow; question: Question; takeover?: boolean }) {
  const { pending } = controller, b = controller.response!.battle!, actor = b.fighters.find(f => f.id === question.to);
  const onAnswer = (answer: Answer) => controller.mutate('act', { kind: 'flow-answer', flowId: flow.id, key: question.key, ...(takeover && { confirmedTakeover: true }), ...answer });
  return <>
    <h3>{question.title}</h3>
    {question.detail && <p>{question.detail}</p>}
    {question.thrown && <p role="status">Te kości już padły: {thrownText(question.thrown)}. Wpisz je ponownie; aplikacja i tak użyje tych wyników.</p>}
    {question.kind === 'choice' ? <ChoiceForm question={question} pending={pending} onAnswer={onAnswer} passOnly={takeover && !question.gmMay} />
      : question.kind === 'facts' ? <FactsForm question={question} pending={pending} onAnswer={onAnswer} />
      : question.kind === 'order' ? <OrderForm question={question} pending={pending} onAnswer={onAnswer} />
      : question.kind === 'form' ? <FieldsForm question={question} pending={pending} onAnswer={onAnswer} />
      : !actor ? null
      : question.kind === 'roll' ? <RollForm key={question.key} actor={takeover ? withoutChoices(actor) : actor} question={question} pending={pending} onAnswer={onAnswer} />
      : question.kind === 'save' ? <SaveForm b={b} actor={takeover ? withoutChoices(actor) : actor} question={question} pending={pending} onAnswer={onAnswer} />
      : question.kind === 'check' ? <CheckForm b={b} actor={takeover ? withoutChoices(actor) : actor} question={question} pending={pending} onAnswer={onAnswer} />
      : question.kind === 'move' ? <SpecialMoveForm key={question.used} b={b} actor={actor} question={question} pending={pending} onAnswer={onAnswer} />
      : <OrdinaryForm controller={controller} actor={actor} question={question} takeover={takeover} onAnswer={onAnswer} />}
  </>;
}

// Attacks, damage and spells use the forms of an ordinary turn. They get a battle
// in which this question is the only thing that happens, and what they would send
// becomes the answer.
function OrdinaryForm({ controller, actor, question, takeover, onAnswer }: { controller: Controller; actor: Combatant; question: Extract<Question, { kind: 'attack' | 'damage' | 'cast' }>; takeover: boolean; onAnswer: (answer: Answer) => Promise<boolean> }) {
  const response = controller.response!, battle = response.battle!;
  const own: Controller = {
    ...controller,
    response: { ...response, controlledIds: [...new Set([...response.controlledIds, actor.id])], battle: { ...battle, flow: undefined, pending: question.kind === 'damage' ? question.pending : null,
      fighters: takeover ? battle.fighters.map(f => f.id === actor.id ? withoutChoices(f) : f) : battle.fighters } },
    mutate: (_action, body = {}) => onAnswer({ action: body }),
  };
  const self = own.response!.battle!.fighters.find(f => f.id === actor.id)!;
  if (question.kind === 'damage') return <DamageForm controller={own} />;
  if (question.kind === 'cast') return <SpellCastForm controller={own} actor={self} slot="reaction" only={question} />;
  return <TurnActionForm controller={own} slot="reaction" reaction={question} />;
}

function OptionText({ option }: { option: QuestionOption }) {
  return <span className="reaction-option-text"><strong>{option.name}</strong>
    {option.cost && <small>Koszt: {option.cost}</small>}
    {option.text && <span>{option.text}</span>}
    <span className="reaction-badges">
      {option.chance != null && <small>Szansa: {option.chance}%</small>}
      {option.recommended && <small>Najtańsza skuteczna</small>}
    </span></span>;
}
function ChoiceForm({ question, pending, onAnswer, passOnly }: FormProps<'choice'> & { passOnly: boolean }) {
  const { options } = question, [chosenId, setChosenId] = useState((options.find(option => option.recommended) ?? options[0])?.id);
  const [values, setValues] = useState<Record<string, FieldValues>>(() => Object.fromEntries(options.map(option => [option.id, startingValues(option.fields)])));
  const chosen = options.find(option => option.id === chosenId) ?? options[0];
  const pass = question.pass && <button type="button" className={passOnly ? 'primary-button' : 'text-button'} disabled={pending} onClick={() => onAnswer({ pass: true })}>{question.about === 'willing' ? 'Nie zgadzam się' : question.about ? 'Rezygnuję' : 'Bez reakcji'}</button>;
  if (passOnly) return <><p>O użyciu reakcji i zasobów decyduje gracz: {options.map(option => option.name).join(', ')}. MG może z nich zrezygnować.</p>{pass}</>;
  if (!chosen) return <>{pass}</>;
  return <form className="stack-form" onSubmit={e => { e.preventDefault(); onAnswer({ option: chosen.id, values: readValues(chosen.fields, values[chosen.id]) }); }}>
    {options.length === 1 ? <div className="reaction-option is-only"><OptionText option={chosen} /></div>
      : <fieldset className="reaction-options"><legend>Wybierz jedną możliwość</legend>{options.map(option => <label className="reaction-option" key={option.id}>
        <input type="radio" name={`option-${question.key}`} checked={option.id === chosen.id} onChange={() => setChosenId(option.id)} /><OptionText option={option} /></label>)}</fieldset>}
    <QuestionFields fields={chosen.fields} values={values[chosen.id]} onChange={next => setValues({ ...values, [chosen.id]: next })} />
    <div className="battle-toolbar"><button className="primary-button" disabled={pending || !fieldsReady(chosen.fields, values[chosen.id])}>{question.about ? chosen.name : `Użyj: ${chosen.name}`}</button>{pass}</div>
  </form>;
}

function FactsForm({ question, pending, onAnswer }: FormProps<'facts'>) {
  return <><p>MG potwierdza sytuację. Reakcja i zasoby zostaną zużyte dopiero po potwierdzeniu.</p>
    <ul>{question.facts.map(fact => <li key={fact}>{fact}</li>)}</ul>
    <div className="battle-toolbar"><button type="button" className="primary-button" disabled={pending} onClick={() => onAnswer({ yes: true })}>{question.facts.length > 1 ? 'Tak, wszystko się zgadza' : 'Tak'}</button>
      <button type="button" className="text-button" disabled={pending} onClick={() => onAnswer({ yes: false })}>Nie</button></div></>;
}

function OrderForm({ question, pending, onAnswer }: FormProps<'order'>) {
  const [items, setItems] = useState(question.items);
  const up = (index: number) => setItems(items.map((item, i) => i === index - 1 ? items[index] : i === index ? items[index - 1] : item));
  return <><p>Te reakcje dzieją się jednocześnie. Kolejność ustala osoba, której tura trwa.</p>
    <ol className="reaction-order">{items.map((item, index) => <li key={item.id}><span>{item.name}</span><button type="button" className="text-button" disabled={pending || !index} aria-label={`Wcześniej: ${item.name}`} onClick={() => up(index)}>↑ Wcześniej</button></li>)}</ol>
    <button type="button" className="primary-button" disabled={pending} onClick={() => onAnswer({ order: items.map(item => item.id) })}>Zatwierdź kolejność</button></>;
}

function FieldsForm({ question, pending, onAnswer }: FormProps<'form'>) {
  const [values, setValues] = useState(() => startingValues(question.fields));
  return <form className="stack-form" onSubmit={e => { e.preventDefault(); onAnswer({ values: readValues(question.fields, values) }); }}>
    <QuestionFields fields={question.fields} values={values} onChange={setValues} />
    <button className="primary-button" disabled={pending || !fieldsReady(question.fields, values)}>Zatwierdź</button>
  </form>;
}

const abilityNames: Record<string, string> = { str: 'STR', dex: 'DEX', con: 'CON', int: 'INT', wis: 'WIS', cha: 'CHA' };
// What both kinds of rolls share. "advantage" and "disadvantage" are already known.
function useD20(known: { advantage: boolean; disadvantage: boolean }, later: boolean) {
  const [roll, setRoll] = useState(''), [roll2, setRoll2] = useState('');
  const [advantage, setAdvantage] = useState(false), [disadvantage, setDisadvantage] = useState(false);
  const up = known.advantage || advantage, down = known.disadvantage || disadvantage;
  return {
    body: later ? { rollLater: true, advantage, disadvantage } : { roll: Number(roll), ...(roll2 && { roll2: Number(roll2) }), advantage, disadvantage },
    inputs: <>
      {known.advantage && <p>Ten rzut ma ułatwienie.</p>}{known.disadvantage && <p>Ten rzut ma utrudnienie.</p>}
      <RollDice later={later}><DiceInputs label="Wynik k20 bez premii" count={1} sides={20} values={[roll]} onChange={([value]) => setRoll(value)} /></RollDice>
      {!known.advantage && <label className="battle-check"><input type="checkbox" checked={advantage} onChange={e => setAdvantage(e.target.checked)} />Ułatwienie ustalone z MG</label>}
      {!known.disadvantage && <label className="battle-check"><input type="checkbox" checked={disadvantage} onChange={e => setDisadvantage(e.target.checked)} />Utrudnienie ustalone z MG</label>}
      {!later && up !== down && <DiceInputs label={`Druga kość, ${up ? 'ułatwienie' : 'utrudnienie'}`} count={1} sides={20} values={[roll2]} onChange={([value]) => setRoll2(value)} />}
    </>,
  };
}
type Battle = NonNullable<Controller['response']>['battle'] & object;
type RollProps<Q> = { b: Battle; actor: Combatant; question: Q; pending: boolean; onAnswer: (answer: Answer) => void };
function SaveForm({ b, actor, question, pending, onAnswer }: RollProps<SaveQuestion>) {
  const { ability, condition } = question, [timed, setTimed] = useState<Record<string, number>>({}), [mind, setMind] = useState(''), [luck, setLuck] = useState(''), later = rollsLater(b, actor, 'save');
  const { body, inputs } = useD20({
    advantage: question.advantage || Boolean(speciesSaveAdvantage(actor, ability, condition ?? undefined) || barbarianSaveAdvantage(actor, ability) || conditionSaveAdvantage(actor, ability) || ability === 'dex' && actor.dodge),
    disadvantage: question.disadvantage || Boolean(brutalSaveDisadvantage(actor) || conditionSaveDisadvantage(actor, ability) || hexDisadvantage(b, actor, ability)),
  }, later);
  return <form className="stack-form" onSubmit={e => { e.preventDefault(); onAnswer({ action: { ...body, ...halflingFields(e.currentTarget), ...timed, ...(mind && { mindSliverRoll: Number(mind) }), ...(luck && { luckRoll: Number(luck) }) } }); }}>
    <p>{actor.name}: rzut obronny {abilityNames[ability]}, {dcText(question.dc)}.</p>
    {inputs}
    {!later && <><HalflingLuck species={actor.species} /><TimedRollInputs actor={actor} values={timed} onChange={setTimed} />
    {actor.spellConditions?.some(entry => entry.kind === 'mind-sliver') && <DiceInputs label="Mind Sliver: odejmij" count={1} sides={4} values={[mind]} onChange={([value]) => setMind(value)} />}
    <LuckInput actor={actor} value={luck} onChange={setLuck} /></>}
    <div className="battle-toolbar"><button className="primary-button" disabled={pending}>{later ? 'Zadeklaruj rzut' : 'Rozstrzygnij rzut'}</button>
      <button type="button" className="text-button" disabled={pending} onClick={() => { if (window.confirm('Dobrowolnie przyjąć porażkę bez rzutu?')) onAnswer({ action: { fail: true } }); }}>Dobrowolna porażka</button></div>
  </form>;
}
const signed = (n: number) => `${n >= 0 ? '+' : '−'}${Math.abs(n)}`;
// The declared roll itself: everybody has decided, so now the dice are thrown.
function RollForm({ actor, question, pending, onAnswer }: Omit<RollProps<RollQuestion>, 'b'>) {
  const [dice, setDice] = useState<string[]>([]), [timed, setTimed] = useState<Record<string, number>>({}), [mind, setMind] = useState('');
  const [luck, setLuck] = useState(''), [knowledge, setKnowledge] = useState(''), [focus, setFocus] = useState(''), [focus2, setFocus2] = useState('');
  const save = question.roll === 'save', two = question.dice === 2;
  return <form className="stack-form" onSubmit={e => { e.preventDefault(); onAnswer({ action: { roll: Number(dice[0]), ...(two && { roll2: Number(dice[1]) }), ...halflingFields(e.currentTarget), ...timed, ...(mind && { mindSliverRoll: Number(mind) }),
    ...(luck && { luckRoll: Number(luck) }), ...(knowledge && { knowledgeRoll: Number(knowledge) }), ...(focus && { fanaticalRoll: Number(focus), ...(focus2 && { fanaticalRoll2: Number(focus2) }) }) } }); }}>
    <p>{two ? `Rzuć dwiema kośćmi k20: ${question.advantage ? 'ułatwienie' : 'utrudnienie'}.` : question.advantage ? 'Ułatwienie i utrudnienie znoszą się. Rzuć jedną k20.' : 'Rzuć jedną k20.'}{question.bonus ? ` Aplikacja doliczy ${signed(question.bonus)} za wcześniejszą reakcję.` : ''}</p>
    <DiceInputs label="Wynik k20 bez premii" count={question.dice} sides={20} values={dice} onChange={setDice} />
    <HalflingLuck species={actor.species} />
    {question.roll !== 'check' && !question.death && <TimedRollInputs actor={actor} values={timed} onChange={setTimed} />}
    {save && !question.death && actor.spellConditions?.some(entry => entry.kind === 'mind-sliver') && <DiceInputs label="Mind Sliver: odejmij" count={1} sides={4} values={[mind]} onChange={([value]) => setMind(value)} />}
    {question.roll !== 'attack' && <LuckInput actor={actor} value={luck} onChange={setLuck} />}
    {question.roll === 'check' && ['history', 'medicine'].includes(question.skill ?? '') && actor.spellcasting?.knowledgeFromTheDead && <KnowledgeDie value={knowledge} onChange={setKnowledge} />}
    {save && actor.relentlessRagePending && canFocus(actor) && <FanaticalReroll roll={focus} roll2={focus2} onRoll={setFocus} onRoll2={setFocus2} />}
    <button className="primary-button" disabled={pending}>Zatwierdź kości</button>
  </form>;
}
const skillName = (id: string) => definitions.skills.find(skill => skill.id === id)?.label ?? id;
function CheckForm({ b, actor, question, pending, onAnswer }: RollProps<CheckQuestion>) {
  const later = rollsLater(b, actor, 'check'), { body, inputs } = useD20(question, later), [bonus, setBonus] = useState(''), [luck, setLuck] = useState('');
  return <form className="stack-form" onSubmit={e => { e.preventDefault(); onAnswer({ action: { ...body, ...halflingFields(e.currentTarget), ...(question.bonus == null && { bonus: Number(bonus) }), ...(luck && { luckRoll: Number(luck) }) } }); }}>
    <p>{actor.name}: test {skillName(question.skill)}, {question.dc == null && actor.characterId == null ? 'wynik odczyta MG' : dcText(question.dc)}{question.bonus != null && `, premia ${question.bonus >= 0 ? '+' : ''}${question.bonus}`}.</p>
    {inputs}
    {question.bonus == null && <label>Modyfikator testu potwora<input required type="number" min={-40} max={40} value={bonus} onChange={e => setBonus(e.target.value)} /></label>}
    {!later && <><HalflingLuck species={actor.species} /><LuckInput actor={actor} value={luck} onChange={setLuck} /></>}
    <button className="primary-button" disabled={pending}>{later ? 'Zadeklaruj test' : 'Rozstrzygnij test'}</button>
  </form>;
}
