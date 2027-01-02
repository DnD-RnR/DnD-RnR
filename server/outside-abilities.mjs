import { classLevel } from '../shared/class-levels.mjs';
import { check } from '../shared/errors.mjs';
import { activeBattleForCharacter } from './active-battle.mjs';
import { abilitiesOf } from './battle/abilities.mjs';
import { secondWind } from './battle/basic.mjs';
import { characterFighter, persistVitals } from './battle/fighters.mjs';
import { log } from './battle-log.mjs';
import { characterById } from './characters.mjs';
import { handleCleric } from './cleric.mjs';
import { handleDruid } from './druid.mjs';
import { handlePaladin } from './paladin.mjs';
import { casterData, outsideBattle } from './spell-resources.mjs';
import { refusedInForm } from './transformations.mjs';

// Abilities that also make sense when nobody is fighting. They use the same list
// and the same rules as in a battle, with a battle of one moment around them that
// is never stored: the character has its turn and the party stands nearby.
const outside = {
  'lay-on-hands-heal': {}, 'lay-on-hands-poison': {}, 'divine-sense': {},
  'cleric-spark-heal': {}, 'cleric-preserve-life': {},
  'wild-shape': {}, 'wild-shape-end': {}, 'moonlight-step': {}, 'moonlight-step-recover': {},
  'wild-resurgence-shape': {}, 'wild-resurgence-slot': {}, 'nature-magician': {},
  // Nobody is hurt and nobody attacks outside a battle.
  'lands-aid': { without: ['targetIds'], send: { targetIds: [] } },
  'second-wind': { without: ['shiftFeet'] },
};
const kinds = new Set(['lay-on-hands', 'divine-sense', 'cleric-spark', 'cleric-preserve-life', 'wild-shape', 'wild-shape-end', 'moonlight-step', 'moonlight-step-recover', 'lands-aid', 'second-wind']);
// The conversions of a Druid need no battle and have their own path in spell-resources.mjs.
const mayHave = c => ['Paladin', 'Fighter'].some(name => classLevel(c, name) > 0) || ['Cleric', 'Druid'].some(name => classLevel(c, name) >= 2);

// A scene without turns leaves the sheets open, see battle/sheet.mjs.
const fights = (db, id) => { const battle = activeBattleForCharacter(db, id); return Boolean(battle) && !battle.scene; };

// The character and those who take part in the same open session.
function moment(db, id, character) {
  const member = db.prepare(`SELECT m.id AS memberId, p.session_id AS sessionId FROM game_members m JOIN session_participants p ON p.member_id = m.id
    JOIN game_sessions s ON s.id = p.session_id WHERE m.character_id = ? AND m.status = 'accepted' AND s.ended_at IS NULL`).get(id);
  const self = characterFighter(db, member?.sessionId ?? null, member?.memberId ?? null, character).fighter;
  const others = member ? db.prepare(`SELECT m.id AS memberId, m.character_id AS characterId FROM session_participants p JOIN game_members m ON m.id = p.member_id
    WHERE p.session_id = ? AND m.status = 'accepted' AND m.character_id <> ?`).all(member.sessionId, id) : [];
  const near = others.filter(other => !fights(db, other.characterId)).flatMap(other => {
    // A sheet without Hit Points cannot be healed.
    try { return [characterFighter(db, member.sessionId, other.memberId).fighter]; } catch { return []; }
  });
  const fighters = [self, ...near];
  for (const f of fighters) f.id = `character:${f.characterId}`;
  return { active: true, outside: true, sessionId: member?.sessionId ?? null, round: 1, turn: 0, fighters, pending: null, log: [] };
}

// What the sheet offers now. In a battle with turns the panel of the battle does it.
function outsideAbilities(db, id) {
  const character = characterById(db, id);
  if (!mayHave(character)) return [];
  if (fights(db, id)) return [];
  const c = casterData(db, id), { values } = c.stats;
  if (!(values.hp > 0) || values.maxHp == null) return [];
  let b;
  try { b = moment(db, id, character); } catch { return []; }
  return abilitiesOf(db, b, b.fighters[0], c).filter(entry => outside[entry.id]).map(entry => {
    const { without = [], send = {} } = outside[entry.id];
    return { ...entry, fields: entry.fields.filter(field => !without.includes(field.id)), send: { ...entry.send, ...send } };
  });
}

// One use from the sheet. The caller checks the owner and the version, and takes
// everything back when a rule refuses.
function useOutsideAbility(db, id, body) {
  const b = moment(db, id, characterById(db, id)), [actor] = b.fighters;
  check(!actor.form, refusedInForm(actor.form?.name));
  const context = { db, b, body: { ...body, actorId: actor.id }, actor, gm: false, canControl: f => f === actor, activeMember: () => true, casterData, persistVitals, log };
  if (body.kind === 'second-wind') secondWind({ ...context, body: { ...body, slot: 'bonus', shiftFeet: null } });
  else check([handlePaladin, handleCleric, handleDruid].some(handle => handle(context)), 'Ta zdolność działa tylko w walce.');
  check(!b.pending, 'Tę zdolność rozliczysz w walce.');
  return b.log.join(' ');
}

Object.assign(outsideBattle, { list: outsideAbilities, includes: kind => kinds.has(kind), use: useOutsideAbility });
