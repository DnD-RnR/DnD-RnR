import assert from 'node:assert/strict';
import progression from '../../shared/spell-progression.json' with { type: 'json' };
import { resourceState, saveResources } from '../spell-resources.mjs';
import { battleFixture } from './battle.mjs';
import { answerFlow, damageDice } from './reactions.mjs';

const classNames = { fighter: 'Wojownik (Fighter)', monk: 'Mnich (Monk)', rogue: 'Łotrzyk (Rogue)', barbarian: 'Barbarzyńca (Barbarian)' };

// Two characters and an ogre in a battle with reactions. Every character is
// described only by what matters for the test. The order is: hero, ogre,
// friend, then more ogres (ogre2…) when "foes" says so.
export function scene({ hero = {}, friend = {}, first = 'hero', foes = 1, foe = null } = {}) {
  const table = battleFixture(), { db, call, gm, player, other } = table, users = { 1: player, 2: other, gm };
  describe(1, hero);
  describe(2, friend);
  const order = first === 'ogre' ? [10, 20, 5] : first === 'friend' ? [10, 5, 20] : [20, 10, 5];
  const started = call('start', { fighters: [{ memberId: 1, initiative: order[0] }, { enemyId: foe ?? 'ogre', ...(foe && { enemySource: 'srd' }), initiative: order[1] }, { memberId: 2, initiative: order[2] }, ...Array.from({ length: foes - 1 }, () => ({ enemyId: 'ogre', initiative: 1 }))] });
  assert.equal(started.status, 200, started.error);
  let ogres = 0;
  const ids = Object.fromEntries(started.battle.fighters.map(f => [f.characterId === 1 ? 'hero' : f.characterId === 2 ? 'friend' : `ogre${ogres++ ? ogres : ''}`, f.id]));
  const raw = () => JSON.parse(db.prepare('SELECT data FROM session_battles').get().data);
  const api = {
    ...table, ids, users, raw,
    fighter: who => raw().fighters.find(f => f.id === ids[who]),
    resources: who => resourceState(db, who === 'hero' ? 1 : 2),
    set(who, change) { const state = resourceState(db, who === 'hero' ? 1 : 2); change(state); saveResources(db, who === 'hero' ? 1 : 2, state); },
    // Changes the stored battle, for a state that would take many steps to reach.
    edit(change) { const b = raw(); change(b, who => b.fighters.find(f => f.id === ids[who])); db.prepare('UPDATE session_battles SET data = ?').run(JSON.stringify(b)); },
    act(body, user = gm) { const result = call('act', body, user); assert.equal(result.status, 200, `${body.kind}: ${result.error}`); return result; },
    // Sends an action and answers everything it asks about.
    play(body, plan = {}, user = gm) { return api.answer(api.act(body, user), plan, body); },
    answer(result, plan = {}, sent = {}) { return api.reactTo(result, plan, sent); },
    // The same, with another way of sending the answers.
    reactTo(result, plan = {}, sent = {}, send = call) {
      const use = Object.fromEntries(Object.entries(plan.use ?? {}).map(([who, chosen]) => [ids[who] ?? who, chosen]));
      const played = answerFlow(send, result, users, { ...plan, use }, sent);
      return { ...played, battle: raw(), options: played.asked.filter(q => q.kind === 'choice').flatMap(q => q.options.map(option => ({ ...option, by: Object.keys(ids).find(who => ids[who] === q.to) }))) };
    },
    // The ogre strikes. "total" is the number on the die plus 6.
    strike(target, plan = {}, { roll = 12, bonus = 6, name = 'Maczuga', type = 'obuchowe', ranged = false, extra = {}, by = 'ogre' } = {}) {
      return api.play({ kind: 'attack', slot: 'action', targetId: ids[target], roll, roll2: extra.roll2 ?? 1, attackRange: ranged ? 'ranged' : 'melee', attack: { id: 'club', name, bonus, dice: 2, sides: 8, damageBonus: 4, type }, ...extra }, plan, by === 'ogre' ? gm : users[by === 'hero' ? 1 : 2]);
    },
    damage(plan = {}, value, user = gm) { return api.play({ kind: 'damage', ...damageDice(raw().pending, value) }, plan, user); },
  };
  // Everybody has AC 15, whatever they wear.
  api.edit(b => { for (const f of b.fighters) if (f.characterId) f.ac = 15; });
  return api;

  function describe(id, { classId = 'fighter', subclass = '', level = 5, values = {}, feats = [], traits = {}, choices = {}, spells = null, selections = {}, weapons = null, shield = false, species = null, resources = null }) {
    db.prepare('UPDATE characters SET class = ?, subclass = ?, level = ? WHERE id = ?').run(classNames[classId] ?? progression[classId].name, subclass, level, id);
    if (species) db.prepare('UPDATE characters SET species = ? WHERE id = ?').run(species, id);
    const stats = JSON.parse(db.prepare('SELECT data FROM character_statistics WHERE character_id = ?').get(id).data);
    Object.assign(stats.values, { tempHp: 0, hp: 60, maxHp: 60 }, values);
    stats.traits = { ...stats.traits, ...traits };
    stats.levelFeats = feats.map(name => ({ name, level: 1 }));
    stats.choices = { ...stats.choices, ...choices };
    if (spells) stats.spells.selections = { ...(!['paladin', 'ranger'].includes(classId) && { cantrips: [] }), prepared: spells, ...(classId === 'wizard' && { book: spells }), ...selections };
    db.prepare('UPDATE character_statistics SET data = ? WHERE character_id = ?').run(JSON.stringify(stats), id);
    if (weapons) db.prepare('DELETE FROM character_items WHERE character_id = ?').run(id);
    for (const weapon of weapons ?? []) db.prepare("INSERT INTO character_items (character_id,name,quantity,slot,equipped,weapon_id) VALUES (?,?,1,'main-hand',1,?)").run(id, weapon, weapon);
    if (shield) db.prepare("INSERT INTO character_items (character_id,name,quantity,slot,equipped,armor_id) VALUES (?,'Tarcza',1,'off-hand',1,'shield')").run(id);
    if (resources) { const state = resourceState(db, id); Object.assign(state, resources); saveResources(db, id, state); }
  }
}
