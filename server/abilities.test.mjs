import assert from 'node:assert/strict';
import test from 'node:test';
import { scene } from './test-fixtures/scene.mjs';

// The panel shows what the server describes, so each ability is used here exactly
// as the description says: its fixed part and a value for every field.
function on(options, work) { const s = scene(options); try { return work(s); } finally { s.db.close(); } }
const list = (s, user = s.player, who = 'hero') => s.call('', {}, user).abilities?.[s.ids[who]] ?? [];
const ids = (s, user, who) => list(s, user, who).map(entry => entry.id);
const filled = field => {
  if (field.type === 'dice') return Array(field.count).fill(2);
  if (field.type === 'select') return field.value ?? field.options[0].value;
  if (field.type === 'number') return Math.max(field.min, Math.min(field.max, 2));
  if (field.type === 'targets') return field.value.length ? field.value : field.options.slice(0, Math.max(field.min, 1)).map(option => option.value);
  if (field.type === 'shares') return Object.fromEntries(field.options.slice(0, 1).map(option => [option.value, Math.min(option.max, field.total)]));
  return field.value;
};
const rolls = { forms: { check: () => ({ action: { roll: 15, roll2: 15 } }), save: () => ({ action: { roll: 1, roll2: 1 } }) } };
function use(s, id, values = {}, user = s.player, who = 'hero') {
  const entry = list(s, user, who).find(candidate => candidate.id === id);
  assert.ok(entry, `${id} is offered, got: ${ids(s, user, who).join(', ')}`);
  assert.ok(entry.name && entry.text && entry.button && entry.cost, `${id} is described`);
  const body = { actorId: s.ids[who], ...entry.send, ...Object.fromEntries(entry.fields.map(field => [field.id, filled(field)])), ...values };
  return s.play(body, rolls, user);
}
const hurt = (s, who = 'hero', hp = 10) => s.edit((b, of) => { of(who).hp = hp; });
const row = (s, change) => { const stored = s.db.prepare('SELECT data FROM character_statistics WHERE character_id = 1').get(), stats = JSON.parse(stored.data); change(stats); s.db.prepare('UPDATE character_statistics SET data = ? WHERE character_id = 1').run(JSON.stringify(stats)); };

const paladin = (level = 5) => ({ classId: 'paladin', level, values: { str: 16, cha: 16 }, spells: [] });
test('Lay on Hands: healing, curing poison, and nothing once the pool is empty', () => on({ hero: paladin() }, s => {
  assert.ok(!ids(s).some(id => id.startsWith('lay-on-hands')), 'nobody is hurt or poisoned');
  hurt(s, 'friend', 20);
  use(s, 'lay-on-hands-heal', { amount: 12 });
  assert.equal(s.fighter('friend').hp, 32);
  assert.ok(!ids(s).some(id => id.startsWith('lay-on-hands')), 'the Bonus Action is used');
  s.edit((b, of) => { of('hero').bonus = ''; of('friend').manualConditions = ['poisoned']; });
  use(s, 'lay-on-hands-poison', { targetId: s.ids.friend });
  assert.deepEqual(s.fighter('friend').manualConditions, []);
  s.edit((b, of) => { of('hero').bonus = ''; });
  assert.match(list(s).find(entry => entry.id === 'lay-on-hands-heal').uses, /8\/25/);
  s.set('hero', state => { state.pools = { ...state.pools }; state.layOnHandsSpent = 25; state.pools['lay-on-hands'] = 25; });
  assert.ok(!ids(s).includes('lay-on-hands-heal'));
}));
test('Divine Sense spends Channel Divinity and is not offered while it lasts', () => on({ hero: paladin() }, s => {
  use(s, 'divine-sense');
  assert.ok(s.fighter('hero').divineSense.expiresAt > Date.now());
  s.edit((b, of) => { of('hero').bonus = ''; });
  assert.ok(!ids(s).includes('divine-sense'));
}));

const cleric = (level = 5, subclass = 'Life Domain') => ({ classId: 'cleric', subclass, level, values: { wis: 16, str: 10 }, spells: [] });
test('Divine Spark heals or harms, Turn Undead and Preserve Life use the same pool', () => {
  on({ hero: cleric() }, s => { hurt(s, 'friend', 20); use(s, 'cleric-spark-heal', { targetIds: [s.ids.friend], rolls: [5] }); assert.equal(s.fighter('friend').hp, 28); assert.ok(!ids(s).includes('cleric-spark-heal')); });
  on({ hero: cleric() }, s => { use(s, 'cleric-spark-damage', { targetIds: [s.ids.ogre] }); assert.equal(s.fighter('hero').action !== '', true); });
  on({ hero: cleric() }, s => { s.edit((b, of) => { of('ogre').creatureType = 'Undead'; }); use(s, 'cleric-turn-undead'); assert.ok(s.fighter('hero').action); });
  on({ hero: cleric() }, s => {
    hurt(s, 'friend', 5); hurt(s, 'hero', 10);
    use(s, 'cleric-preserve-life', { amounts: { [s.ids.friend]: 15, [s.ids.hero]: 10 } });
    assert.deepEqual([s.fighter('friend').hp, s.fighter('hero').hp], [20, 20]);
  });
  on({ hero: cleric(5, 'Light Domain') }, s => { hurt(s, 'friend', 5); assert.ok(!ids(s).includes('cleric-preserve-life')); });
});
test('Preserve Life never gives more than the budget or half of the maximum', () => on({ hero: cleric() }, s => {
  hurt(s, 'friend', 5);
  const entry = list(s).find(candidate => candidate.id === 'cleric-preserve-life'), send = amounts => s.call('act', { ...entry.send, amounts }, s.player).status;
  assert.deepEqual([entry.fields[0].total, entry.fields[0].options], [25, [{ value: s.ids.friend, label: s.fighter('friend').name, max: 25 }]]);
  assert.equal(send({ [s.ids.friend]: 26 }), 409);
  assert.equal(send({}), 409);
}));

const druid = (level, subclass = '', traits = {}) => ({ classId: 'druid', subclass, level, values: { wis: 16, con: 12 }, spells: [], traits: { druidForms: ['wolf', 'rat', 'spider', 'riding-horse'], ...traits } });
test('Wild Shape and the way back', () => on({ hero: druid(5) }, s => {
  use(s, 'wild-shape', { formId: 'wolf' });
  assert.equal(s.fighter('hero').wildShape.formId, 'wolf');
  s.edit((b, of) => { of('hero').bonus = ''; });
  use(s, 'wild-shape-end');
  assert.equal(s.fighter('hero').wildShape, null);
}));
test('Wild Resurgence both ways and Nature Magician', () => {
  on({ hero: druid(5) }, s => { use(s, 'wild-resurgence-slot'); assert.ok(!ids(s).includes('wild-resurgence-slot'), 'once per Long Rest'); });
  on({ hero: { ...druid(5), resources: { wildShapeUses: 0 } } }, s => {
    assert.ok(!ids(s).includes('wild-shape'));
    use(s, 'wild-resurgence-shape', { level: 1 });
    assert.ok(ids(s).includes('wild-shape')); assert.ok(!ids(s).includes('wild-resurgence-shape'));
  });
  on({ hero: druid(20) }, s => { use(s, 'nature-magician', { uses: 2 }); assert.ok(!ids(s).includes('nature-magician')); });
});
test('Circle of the Moon: Moonlight Step, alone or with somebody, and its recovery', () => {
  on({ hero: druid(10, 'Circle of the Moon') }, s => {
    use(s, 'moonlight-step'); assert.equal(s.fighter('hero').moonlightStepAdvantage, true);
    use(s, 'moonlight-step-recover', { level: 2 });
    assert.ok(!ids(s).includes('moonlight-step-recover'));
  });
  on({ hero: druid(14, 'Circle of the Moon') }, s => { use(s, 'moonlight-step', { targetId: s.ids.friend }); });
  on({ hero: druid(14, 'Circle of the Moon') }, s => { use(s, 'moonlight-step', { targetId: '' }); });
});
test('Circle of the Land: Land’s Aid, Nature’s Sanctuary, moving it, and the GM names who is inside', () => {
  on({ hero: druid(5, 'Circle of the Land') }, s => { hurt(s, 'friend', 20); use(s, 'lands-aid', { targetIds: [s.ids.ogre], healTargetId: s.ids.friend, healRolls: [3, 3] }); assert.ok(s.fighter('hero').action); });
  on({ hero: druid(14, 'Circle of the Land') }, s => {
    row(s, stats => { stats.spells.choices = { ...stats.spells.choices, land: 'polar', landType: 'polar' }; });
    use(s, 'nature-sanctuary', { targetIds: [s.ids.hero] });
    use(s, 'nature-sanctuary-move', { targetIds: [s.ids.hero, s.ids.friend] });
    assert.equal(s.fighter('friend').natureSanctuaryCover, true);
    use(s, 'nature-sanctuary-members', { targetIds: [] }, s.gm);
    assert.equal(s.fighter('friend').natureSanctuaryCover, false);
  });
});

test('fighter, monk, orc and dragonborn: what used to be scattered over the forms of the turn', () => {
  on({ hero: { classId: 'fighter', level: 5 } }, s => {
    hurt(s); use(s, 'second-wind', { roll: 5, shiftFeet: 10 }); assert.equal(s.fighter('hero').hp, 20);
    use(s, 'action-surge'); assert.equal(s.fighter('hero').surgeAction, ''); assert.ok(!ids(s).includes('action-surge'));
  });
  for (const id of ['monk-martial-arts', 'monk-flurry']) on({ hero: { classId: 'monk', level: 5, values: { dex: 16 }, weapons: [] } }, s => { use(s, id); assert.equal(s.fighter('hero').monkBonusAttacksLeft, id === 'monk-flurry' ? 2 : 1); });
  on({ hero: { classId: 'fighter', level: 5, species: 'Ork (Orc)' } }, s => { use(s, 'adrenaline-rush'); assert.equal(s.fighter('hero').tempHp, 3); });
  on({ hero: { classId: 'fighter', level: 5, species: 'Smokowiec (Dragonborn)', traits: { dragonbornAncestry: ['fire'] } } }, s => { use(s, 'draconic-flight'); assert.ok(!ids(s).includes('draconic-flight')); });
});
test('a Warlock binds a weapon; a Rogue has Cunning Action', () => {
  on({ hero: { classId: 'warlock', level: 5, values: { cha: 16 }, spells: [], weapons: ['longsword'], traits: { invocations: ['pact-of-the-blade'] } } }, s => { use(s, 'pact-weapon'); assert.equal(s.fighter('hero').attacks[0].pact, true); });
  on({ hero: { classId: 'rogue', level: 2, values: { dex: 16 } } }, s => { assert.deepEqual(ids(s), ['cunning-dash', 'cunning-disengage', 'cunning-hide']); use(s, 'cunning-hide'); assert.ok(ids(s).includes('hide-end')); use(s, 'hide-end'); });
});
test('Tactical Mind appears after a failed check, also outside the own turn', () => on({ hero: { classId: 'fighter', level: 2 }, first: 'ogre' }, s => {
  assert.deepEqual(ids(s), []);
  s.act({ kind: 'ability-check', ability: 'str', actorId: s.ids.hero, roll: 2, dc: 15 }, s.player);
  assert.deepEqual(ids(s), ['tactical-mind']);
  use(s, 'tactical-mind'); assert.deepEqual(ids(s), []);
}));
test('the GM names the enemies next to the Wolf', () => on({ hero: { classId: 'barbarian', subclass: 'Path of the Wild Heart', level: 3, values: { str: 16, con: 14 } } }, s => {
  s.act({ kind: 'rage', feet: 0, animal: 'wolf' }, s.player);
  assert.ok(!ids(s).includes('wolf-aura'), 'the player does not decide');
  use(s, 'wolf-aura', { targetIds: [s.ids.ogre] }, s.gm);
  assert.deepEqual(s.fighter('hero').rage.wolfTargets, [s.ids.ogre]);
}));

test('only the owner and the GM get the list, and only in the right moment', () => on({ hero: paladin(6), friend: { classId: 'fighter', level: 5 } }, s => {
  hurt(s, 'friend', 20);
  assert.ok(ids(s).includes('lay-on-hands-heal'));
  assert.equal(s.call('', {}, s.other).abilities[s.ids.hero], undefined, 'another player');
  assert.ok(!ids(s, s.gm).includes('lay-on-hands-heal'), 'the GM does not play the character');
  assert.ok(ids(s, s.gm).includes('aura-members'));
  assert.deepEqual(ids(s, s.other, 'friend'), [], 'not the turn of the friend');
  s.act({ kind: 'condition', actorId: s.ids.hero, condition: 'stunned', enabled: true });
  assert.deepEqual(ids(s), [], 'Incapacitated');
}));
test('Slow allows an action or a Bonus Action, and the list follows', () => on({ hero: { classId: 'rogue', level: 2, values: { dex: 16 } } }, s => {
  s.edit((b, of) => { of('hero').timedEffects = [{ id: 'x', castingId: 'x', spellId: 'slow', name: 'Slow', createdAt: 1, expiresAt: Date.now() + 1e6, modifiers: { slow: true } }]; of('hero').action = 'Zryw'; });
  assert.deepEqual(ids(s), []);
}));
