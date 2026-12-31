import { test } from 'node:test';
import assert from 'node:assert/strict';
import { battleFixture } from './test-fixtures/battle.mjs';

// Battles saved by earlier versions lack fields added later. They are completed
// from the character sheet when the battle is read.
function savedBefore(fields, change = () => {}, prepare = () => {}) {
  const fixture = battleFixture({}), { db, call, start } = fixture;
  prepare(db);
  start();
  const now = call().battle.fighters[0];
  const saved = JSON.parse(db.prepare('SELECT data FROM session_battles').get().data);
  const hero = saved.fighters.find(f => f.characterId === 1);
  for (const field of fields) { assert.ok(Object.hasOwn(hero, field), field); delete hero[field]; }
  change(hero, saved);
  db.prepare('UPDATE session_battles SET data = ?').run(JSON.stringify(saved));
  return { ...fixture, now, hero: () => call().battle.fighters[0] };
}
const only = (fighter, fields) => Object.fromEntries(fields.map(field => [field, fighter[field]]));

for (const [name, fields] of [
  ['Sneak Attack and Fast Hands', ['sneakAttackDice', 'fastHands']],
  ['attack sequences', ['attackSpellLevel']],
  ['the species profile', ['species', 'speciesCon', 'speciesCha', 'damageResistances', 'sleepImmune', 'carryingCapacity', 'creatureType', 'speciesEffects']],
  ['Bardic Inspiration', ['bard']],
  ['the fighter profile', ['fighter', 'constitutionModifier', 'actionSurgeMax', 'actionSurgeUses']],
  ['the rage profile', ['rageProfile', 'epicBoons', 'epicOffense', 'epicOffenseScore', 'epicNightSpirit', 'attackAbilityModifiers']],
]) test(`a battle saved before ${name} is completed from the sheet`, () => {
  const { db, call, now, hero, player } = savedBefore(fields);
  try {
    assert.deepEqual(only(hero(), fields), only(now, fields));
    // The battle goes on, and the completed fields are saved.
    assert.equal(call('act', { kind: 'dodge' }, player).status, 200);
    const saved = JSON.parse(db.prepare('SELECT data FROM session_battles').get().data).fighters[0];
    for (const field of fields) assert.ok(Object.hasOwn(saved, field), field);
  } finally { db.close(); }
});

test('an attack in progress gets the attacks that the sheet allows', () => {
  const { db, hero } = savedBefore(['attackSpellLevel'], f => { Object.assign(f, { action: 'Atak', attacksLeft: 0, maxAttacks: 1 }); });
  try { assert.deepEqual([hero().maxAttacks, hero().attacksLeft], [2, 1]); } finally { db.close(); }
});

test('Weapon Mastery is read from the sheet for a battle saved before it existed', () => {
  const { db, hero } = savedBefore(['fighter'], f => { for (const attack of f.attacks) delete attack.mastery; }, db => {
    const stats = JSON.parse(db.prepare('SELECT data FROM character_statistics WHERE character_id = 1').get().data);
    stats.choices = { ...stats.choices, weaponMastery: ['longsword'] };
    db.prepare('UPDATE character_statistics SET data = ? WHERE character_id = 1').run(JSON.stringify(stats));
  });
  try { assert.equal(hero().attacks.find(attack => attack.id === '1').mastery, 'Sap'); } finally { db.close(); }
});

test('Rage of an older battle gets an identifier', () => {
  const { db, call, hero, player } = savedBefore(['rageProfile'], f => { f.rage = { expiresRound: 5 }; }, db => db.prepare("UPDATE characters SET class = 'Barbarzyńca (Barbarian)' WHERE id = 1").run());
  try {
    assert.match(hero().rage.id, /^[0-9a-f-]{36}$/);
    assert.equal(call('act', { kind: 'dodge' }, player).status, 200);
    assert.equal(hero().rage.id, hero().rage.id);
  } finally { db.close(); }
});

test('a character deleted since then does not stop an older battle', () => {
  const { db, call } = savedBefore(['fighter', 'bard', 'species', 'rageProfile']);
  try {
    db.exec('PRAGMA foreign_keys = OFF; DELETE FROM characters WHERE id = 1; PRAGMA foreign_keys = ON');
    const { battle } = call();
    assert.deepEqual(battle.fighters.map(f => f.name), ['Ogre', 'Other']);
    assert.match(battle.log.at(-1), /postać została usunięta/);
  } finally { db.close(); }
});
