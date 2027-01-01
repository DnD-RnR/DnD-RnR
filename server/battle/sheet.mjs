import { check as requireValue, RuleError } from '../../shared/errors.mjs';
import { whileSheetsAreOpen } from '../active-battle.mjs';
import { log } from '../battle-log.mjs';
import { emit, aside } from '../reactions/flow.mjs';
import { castingGoesOn, refundCasting, visibleComponents } from '../reactions/casting.mjs';
import { expireMarks } from '../reactions/marks.mjs';
import { casterTeleports } from '../reactions/place.mjs';
import { canReact } from '../reactions/world.mjs';
import { releaseRepeatSpells, restoreRepeatSpells } from '../repeat-spells.mjs';
import { bindConditionSources } from '../source-conditions.mjs';
import { bindSpecies, releaseSpecies } from '../species.mjs';
import { handleSpellResources, passTime, resourceState } from '../spell-resources.mjs';
import { bindTimedEffects, releaseTimedEffects } from '../timed-effects.mjs';
import { characterFighter, fresh, persistVitals } from './fighters.mjs';
import { requireSettled } from './waiting.mjs';
import { formEnded } from '../transformations.mjs';

// A scene outside a battle has no turns, so the character sheet stays usable: its
// spells and abilities work by their ordinary rules, and the scene only adds the
// reactions of others. The sheet is the truth; the scene reads it again afterwards.

// What belongs to the moment and not to the sheet.
const momentary = new Set(['id', ...Object.keys(fresh({}))]);
// Missing from a new participant when the character has none of it.
const optional = ['arcaneWard', 'hpDebts', 'wildShape', 'concentrationExpiresRound', 'tempHpSource'];
function readAgain(db, b, f) {
  const { fighter } = characterFighter(db, b.sessionId, f.memberId);
  const before = f.form;
  for (const key of [...optional, 'form']) delete f[key];
  for (const [key, value] of Object.entries(fighter)) if (!momentary.has(key)) f[key] = value;
  f.ac += f.shieldAC || 0;
  // The sheet gives the fighter in its present shape, with its own numbers below it.
  if (before && f.form?.effectId === before.effectId) { if (before.allowed) f.form.allowed = before.allowed; }
  else if (before) log(b, formEnded(f, before));
}
function onSheets(db, b, work) {
  const party = b.fighters.filter(f => f.characterId), repeated = new Map((b.repeatSpells ?? []).map(effect => [effect.id, effect]));
  for (const f of party) persistVitals(db, f);
  releaseTimedEffects(db, b); releaseSpecies(db, b); releaseRepeatSpells(db, b);
  const result = whileSheetsAreOpen(work);
  for (const f of party) readAgain(db, b, f);
  bindSpecies(db, b); bindConditionSources(b); bindTimedEffects(db, b); restoreRepeatSpells(db, b);
  // Their places on the map are still known.
  for (const effect of b.repeatSpells) { const before = repeated.get(effect.id); if (before) Object.assign(effect, { targetId: before.targetId, contactIds: before.contactIds, needsConfirmation: before.needsConfirmation }); }
  return result;
}

// One action from the sheet. The handler of the sheet checks the owner and the rules.
export function useSheet({ db, user, b, body, canControl }) {
  const f = b.fighters.find(f => f.characterId === body.characterId), { sheet } = body;
  requireValue(b.scene && f && canControl(f) && sheet && typeof sheet === 'object' && typeof sheet.kind === 'string', 'Z karty postaci korzysta jej gracz w otwartej scenie.');
  requireValue(!b.pending, 'Najpierw rozstrzygnij rozpoczęte działanie.');
  requireSettled(b, ['concentration']);
  const send = casting => {
    let answer;
    // The version was checked when the action was sent; since then only the
    // answers of others may have changed the sheet.
    const { version } = resourceState(db, f.characterId);
    handleSpellResources(db, user, `/api/characters/${f.characterId}/spell-resources`, 'POST', { ...sheet, version }, (status, data) => { answer = { status, data }; }, { casting });
    if (answer.status !== 200) throw new RuleError(answer.data.error);
    return answer.data;
  };
  const casts = sheet.kind === 'cast-outside-combat';
  return onSheets(db, b, () => {
    // Nobody is asked about a spell that would be refused.
    if (casts) {
      db.exec('SAVEPOINT sheet_validation');
      try { aside(() => send(null)); } finally { db.exec('ROLLBACK TO sheet_validation; RELEASE sheet_validation'); }
    }
    const data = send((cast, concentrationKey) => {
      const { spell, castingLevel: level } = cast, { source } = sheet;
      if (source !== 'ritual' && /^Reaction/.test(spell.castingTime ?? '')) {
        requireValue(canReact(f), `${f.name}: reakcja jest już zużyta. Wróci, gdy MG ogłosi upływ czasu.`);
        f.reaction = `Czar: ${spell.name}`;
      }
      log(b, `${f.name}: ${spell.name}${spell.level ? ` (${level}. krąg${source === 'ritual' ? ', rytuał' : ''})` : ' (sztuczka)'} z karty postaci.`);
      if (!castingGoesOn(f, spell, level, visibleComponents(cast))) {
        f.concentrationKey = concentrationKey;
        refundCasting(f, source, level, concentrationKey);
        return false;
      }
      casterTeleports(f, spell, { asked: false });
      emit(b, { type: 'spell-done', spellId: spell.id, casterId: f.id, dc: cast.dc });
      return true;
    });
    if (!casts) log(b, `${f.name}: zdolność z karty postaci.${data.message ? ` ${data.message}` : ''}`);
    return data;
  });
}

// Time of the world, told by the GM: six seconds or much more. It never depends
// on the clock of the computer.
export function nextMoment({ db, b, gm, seconds = 6 }) {
  requireValue(gm && !b.pending, 'Upływ czasu w scenie ogłasza MG, gdy nic nie czeka na rozliczenie.');
  requireValue(Number.isInteger(seconds) && seconds >= 6 && seconds <= 86400, 'Podaj czas od 6 sekund do doby.');
  requireSettled(b, ['concentration', 'heatSave', 'retaliation', 'zoneEffect', 'delayedRoll', ...(seconds > 60 ? ['falling'] : [])]);
  const moments = Math.ceil(seconds / 6);
  // No short effect lasts longer than ten moments.
  for (let i = Math.min(moments, 10); i > 0; i--) for (const f of b.fighters) { expireMarks(b, f, 'start'); expireMarks(b, f, 'end'); }
  for (const f of b.fighters) fresh(f);
  b.slotCasters = [];
  onSheets(db, b, () => { passTime(db, b.fighters.filter(f => f.characterId).map(f => f.characterId), seconds); b.round += moments; });
  log(b, `Mija ${span(seconds)}: reakcje wracają, a skutki, których czas upłynął, się kończą.`);
}
const span = seconds => seconds < 60 ? `${seconds} s` : seconds < 3600 ? `${Math.round(seconds / 60)} min` : `${String(Math.round(seconds / 360) / 10).replace('.', ',')} godz.`;
