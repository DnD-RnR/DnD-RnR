import assert from 'node:assert/strict';
import test from 'node:test';
import { scene } from './test-fixtures/scene.mjs';

function on(options, work) { const s = scene(options); try { return work(s); } finally { s.db.close(); } }
const weapon = s => s.fighter('hero').attacks[0];
const hit = (s, { roll = 18, attackId = weapon(s).id, ...extra } = {}, plan = {}) => s.play({ kind: 'attack', slot: 'action', attackId, targetId: s.ids.ogre, roll, attackRange: 'melee', ...extra }, plan, s.player);
const offers = s => (s.raw().pending.riders ?? []).map(rider => rider.id);
const deal = (s, riders, plan = {}) => s.play({ kind: 'damage', rolls: Array(s.raw().pending.attack.dice * (s.raw().pending.critical ? 2 : 1)).fill(1), riders }, plan, s.player);
const refused = (s, riders) => assert.equal(s.call('act', { kind: 'damage', rolls: Array(s.raw().pending.attack.dice).fill(1), riders }, s.player).status, 409);
const lost = (s, before) => before - s.fighter('ogre').hp;
const save = roll => ({ forms: { save: () => ({ action: { roll } }) } });
const nextTurn = s => s.answer(s.call('next', {}, s.gm));

const cleric = (level = 7) => ({ classId: 'cleric', level, values: { str: 16, wis: 16 }, spells: [], selections: {}, weapons: ['mace'] });
const withStrikes = (s, key = 'blessedStrikes') => { const row = s.db.prepare('SELECT data FROM character_statistics WHERE character_id = 1').get(), stats = JSON.parse(row.data); stats.spells.choices = { ...stats.spells.choices, [key]: 'strike' }; s.db.prepare('UPDATE character_statistics SET data = ? WHERE character_id = 1').run(JSON.stringify(stats)); };

test('Divine Strike: offered with the hit, doubled on a critical hit, once on the own turn', () => on({ hero: cleric() }, s => {
  hit(s); assert.deepEqual(offers(s), [], 'the other option of Blessed Strikes');
  deal(s, {});
  withStrikes(s); nextTurn(s); nextTurn(s); nextTurn(s);
  hit(s, { roll: 20 });
  const [offer] = s.raw().pending.riders;
  assert.deepEqual([offer.id, offer.dice, offer.types.map(type => type.value)], ['divine-strike', [1, 8], ['Radiant', 'Necrotic']]);
  refused(s, { 'divine-strike': { rolls: [8], type: 'Radiant' } });
  refused(s, { 'divine-strike': { rolls: [8, 8], type: 'Fire' } });
  refused(s, { 'eldritch-smite': { rolls: [8] } });
  const before = s.fighter('ogre').hp, flat = weapon(s).damageBonus + 2;
  deal(s, { 'divine-strike': { rolls: [8, 7], type: 'Radiant' } });
  assert.equal(lost(s, before), flat + 15);
  s.edit((b, of) => { of('hero').action = ''; });
  hit(s); assert.deepEqual(offers(s), [], 'once on each of your turns');
}));

test('a rider may be left out, and then it stays for the next hit of the turn', () => on({ hero: cleric() }, s => {
  withStrikes(s); hit(s); deal(s, {});
  s.edit((b, of) => { of('hero').action = ''; });
  hit(s); assert.deepEqual(offers(s), ['divine-strike']);
}));

test('Radiant Strikes of a Paladin adds its die by itself, only to melee weapons and Unarmed Strikes', () => {
  const paladin = { classId: 'paladin', level: 11, values: { str: 16, cha: 16 }, spells: [], weapons: ['longsword'] };
  on({ hero: paladin }, s => {
    hit(s);
    assert.deepEqual(s.raw().pending.bonusDice.map(({ id, count, sides, type }) => [id, count, sides, type]), [['radiant-strikes', 1, 8, 'promieniste']]);
    const before = s.fighter('ogre').hp;
    s.play({ kind: 'damage', rolls: Array(s.raw().pending.attack.dice).fill(1), bonusDice: { 'radiant-strikes': [8] } }, {}, s.player);
    assert.equal(lost(s, before), weapon(s).damageBonus + 1 + 8);
  });
  on({ hero: { ...paladin, level: 10 } }, s => { hit(s); assert.equal(s.raw().pending.bonusDice, undefined); });
  on({ hero: { ...paladin, values: { ...paladin.values, dex: 14 }, weapons: ['longbow'] } }, s => { hit(s, { attackRange: 'ranged' }); assert.equal(s.raw().pending.bonusDice, undefined, 'a ranged weapon'); });
});

const warlock = { classId: 'warlock', level: 5, values: { cha: 16, str: 14 }, spells: [], weapons: ['longsword'], traits: { invocations: ['pact-of-the-blade', 'eldritch-smite'] } };
test('Eldritch Smite: a slot of Pact Magic for Force damage and, if chosen, Prone', () => on({ hero: warlock }, s => {
  hit(s); assert.deepEqual(offers(s), [], 'an ordinary weapon'); deal(s, {});
  s.edit((b, of) => { of('hero').action = ''; });
  s.act({ kind: 'pact-weapon', slot: 'bonus', attackId: weapon(s).id, confirmedPact: true }, s.player);
  hit(s);
  const [offer] = s.raw().pending.riders;
  assert.deepEqual([offer.id, offer.dice, offer.uses, offer.option], ['eldritch-smite', [4, 8], 'Magia Paktu: 2/2', 'Powal cel (Prone)']);
  const before = s.fighter('ogre').hp;
  deal(s, { 'eldritch-smite': { rolls: [1, 2, 3, 4], option: true } });
  assert.equal(lost(s, before), weapon(s).damageBonus + 1 + 10);
  assert.equal(s.fighter('ogre').prone, true);
  assert.equal(s.resources('hero').pactSpent, 1);
  s.edit((b, of) => { of('hero').action = ''; });
  hit(s, { roll2: 18 }); assert.deepEqual(offers(s), [], 'once per turn');
}));
test('Eldritch Smite without a slot is not offered', () => on({ hero: { ...warlock, resources: { pactSpent: 2 } } }, s => {
  s.act({ kind: 'pact-weapon', slot: 'bonus', attackId: weapon(s).id, confirmedPact: true }, s.player);
  hit(s); assert.deepEqual(offers(s), []);
}));

const monk = { classId: 'monk', level: 5, values: { dex: 16, wis: 16, str: 10 }, weapons: ['shortsword'] };
const stun = (s, roll) => { hit(s, { attackId: 'unarmed' }); return deal(s, { 'stunning-strike': {} }, save(roll)); };
test('Stunning Strike: after a failed save the target is Stunned until the monk’s next turn', () => on({ hero: monk }, s => {
  stun(s, 1);
  assert.ok(s.fighter('ogre').marks.some(mark => mark.condition === 'stunned' && mark.ownerId === s.ids.hero));
  assert.equal(s.fighter('hero').monkFocus, 4);
  assert.equal(s.resources('hero').monkFocusSpent, 1);
  hit(s, { attackId: 'unarmed', roll2: 18 }); assert.deepEqual(offers(s), [], 'once per turn'); deal(s, {});
  nextTurn(s); assert.ok(s.fighter('ogre').marks, 'lasts through its own turn');
  nextTurn(s); nextTurn(s);
  assert.equal(s.fighter('ogre').marks, undefined);
}));
test('Stunning Strike: a successful save halves the speed and opens the target to the next attack', () => on({ hero: monk }, s => {
  stun(s, 20);
  assert.deepEqual(s.fighter('ogre').marks.map(mark => mark.kind).sort(), ['half-speed', 'open-to-attack']);
  const { asked } = hit(s, { attackId: 'unarmed', roll: 2 }, { forms: { form: question => ({ values: Object.fromEntries(question.fields.map(field => [field.id, [18]])) }) } });
  assert.ok(asked.some(question => /druga kość/.test(question.title)), 'the second die comes from the Advantage');
  assert.ok(s.raw().pending, 'the better die hits');
  assert.deepEqual(s.fighter('ogre').marks.map(mark => mark.kind), ['half-speed'], 'only the next attack');
}));
test('Stunning Strike needs a Monk weapon or an Unarmed Strike, a Focus Point and level 5', () => {
  on({ hero: monk }, s => { hit(s); assert.deepEqual(offers(s), ['stunning-strike'], 'a Light martial weapon is a Monk weapon'); });
  on({ hero: { ...monk, weapons: ['longsword'] } }, s => { hit(s); assert.deepEqual(offers(s), []); });
  on({ hero: { ...monk, level: 4 } }, s => { hit(s); assert.deepEqual(offers(s), []); });
  on({ hero: { ...monk, resources: { monkFocusSpent: 5 } } }, s => { hit(s); assert.deepEqual(offers(s), []); });
});
test('a hit that the target does not survive asks for no save', () => on({ hero: monk }, s => {
  s.edit((b, of) => { of('ogre').hp = 1; });
  hit(s, { attackId: 'unarmed' });
  const { asked } = deal(s, { 'stunning-strike': {} });
  assert.ok(!asked.some(question => question.kind === 'save'));
}));
