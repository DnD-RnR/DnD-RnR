import assert from 'node:assert/strict';
import test from 'node:test';
import { abilityKinds } from './class-abilities.mjs';
import { companionKinds } from './companions.mjs';
import { druidConversionKinds } from './druid.mjs';
import { handleSpellResources, publicCaster, resourceState } from './spell-resources.mjs';
import './outside-abilities.mjs';
import { handleSceneSheet } from './scene-sheet.mjs';
import { scene } from './test-fixtures/scene.mjs';

// Nothing of the sheet works in the shape of a beast, whatever the page sends
// (FORM-01). What was cast earlier goes on, and the GM confirms it (FORM-05).
function on(options, work) { const s = scene(options); try { return work(s); } finally { s.db.close(); } }
const form = { id: 'e1', castingId: 'c1', spellId: 'polymorph', name: 'Polymorph', sourceCharacterId: 1, sourceFighterId: null, concentrationKey: null, endRound: null, remainingSeconds: null, createdAt: 1, modifiers: { form: 'black-bear' } };
// Changes the hero as an ally's spell would.
function become(s, more = {}) {
  s.set('hero', state => { state.activeEffects = [...(state.activeEffects ?? []), { ...form, ...more }]; });
  s.edit((b, of) => { Object.assign(of('hero'), { tempHp: 19, tempHpSource: { name: 'Polymorph', effectId: 'e1' } }); });
  const stats = JSON.parse(s.db.prepare('SELECT data FROM character_statistics WHERE character_id = 1').get().data);
  Object.assign(stats, { tempHpSource: { name: 'Polymorph', effectId: 'e1' } }); stats.values.tempHp = 19;
  s.db.prepare('UPDATE character_statistics SET data = ? WHERE character_id = 1').run(JSON.stringify(stats));
  // Any action settles the battle.
  s.act({ kind: 'condition', actorId: s.ids.ogre, condition: 'prone', enabled: true });
  assert.equal(s.fighter('hero').form.name, 'Black Bear');
}
const leave = s => { assert.equal(s.call('end', { discardUnresolved: true }, s.gm).status, 200); };
function send(s, body) {
  let reply;
  handleSpellResources(s.db, { id: s.users[1].id, role: 'player' }, '/api/characters/1/spell-resources', 'POST', { version: resourceState(s.db, 1).version, ...body }, (status, data) => { reply = { status, ...data }; });
  return reply;
}
const stored = s => [s.db.prepare('SELECT data FROM character_statistics WHERE character_id = 1').get().data, JSON.stringify(s.resources('hero'))];

const outside = [
  ...druidConversionKinds, ...abilityKinds, 'companion-summon', 'bard-font', 'encouraging-song', 'fast-craft', 'ritual', 'cast-outside-combat',
  'dark-ones-own-luck', 'magical-cunning', 'contact-patron', 'fiendish-resilience', 'clairvoyant-recover', 'awakened-mind',
  'lay-on-hands', 'divine-sense', 'cleric-spark', 'cleric-preserve-life', 'wild-shape', 'wild-shape-end', 'moonlight-step', 'moonlight-step-recover', 'lands-aid', 'second-wind',
].map(kind => ({ kind }));
const species = ['species-adrenaline', 'species-stonecunning', 'species-healing-hands', 'species-revelation', 'species-large', 'species-flight', 'species-end', 'ranger-tireless', 'gnome-device', 'gnome-dismantle', 'understanding-of-death'].map(ability => ({ kind: 'species-outside', ability, confirmed: true }));

test('Poza walką API odmawia w postaci bestii każdej zdolności z karty i nic nie zużywa', () => on({ hero: { classId: 'paladin', level: 11 } }, s => {
  become(s); leave(s);
  const before = stored(s);
  for (const body of [...outside, ...species, { kind: 'cast-outside-combat', spellId: 'bless', source: 'divine-intervention', level: 1, confirmed: true }, { kind: 'nieznane' }]) {
    const reply = send(s, { confirmed: true, level: 1, targetId: 'character:1', mode: 'heal', amount: 1, ...body });
    assert.equal(reply.status, 409, JSON.stringify(body));
    assert.match(reply.error, /w tej postaci nie mówisz, nie rzucasz czarów i nie używasz zdolności/, JSON.stringify(body));
  }
  assert.deepEqual(stored(s), before);
}));

// For these kinds the same request works without the form, so the refusal above is not an accident.
const working = [
  [{ classId: 'fighter', level: 5 }, { kind: 'second-wind', roll: 5 }],
  [{ classId: 'paladin', level: 5 }, { kind: 'lay-on-hands', mode: 'heal', amount: 3, targetId: 'character:1' }],
  [{ classId: 'paladin', level: 5 }, { kind: 'divine-sense' }],
  [{ classId: 'druid', level: 5, values: { wis: 16 }, resources: { wildShapeUses: 1 } }, { kind: 'wild-resurgence-slot' }],
  [{ classId: 'ranger', level: 10, values: { wis: 16 } }, { kind: 'species-outside', ability: 'ranger-tireless', roll: 4 }],
  [{ level: 5, species: 'Ork (Orc)' }, { kind: 'species-outside', ability: 'species-adrenaline' }],
];
test('Te same żądania działają we własnej postaci', () => {
  for (const [hero, body] of working) {
    on({ hero: { ...hero, values: { ...hero.values, hp: 40 } } }, s => { leave(s); const reply = send(s, body); assert.equal(reply.status, 200, `${JSON.stringify(body)}: ${reply.error}`); });
    on({ hero: { ...hero, values: { ...hero.values, hp: 40 } } }, s => { become(s); leave(s); assert.equal(send(s, body).status, 409, JSON.stringify(body)); });
  }
});

test('Poza walką zostają: koniec czaru, Kości Wytrzymałości, inspiracja i wcześniej przywołany chowaniec', () => on({ hero: { classId: 'wizard', level: 9, spells: ['find-familiar'], resources: { heroicInspirationAvailable: true, companions: [{ id: 'f1', kind: 'familiar', via: 'find-familiar', form: 'owl', name: 'Sowa', level: 1, away: false, tempHp: 0, hp: 1, maxHp: 1, spirit: 'Fey' }] } } }, s => {
  become(s); leave(s);
  assert.equal(send(s, { kind: 'companion-dismiss', companionId: 'f1' }).status, 200);
  assert.equal(send(s, { kind: 'species-outside', ability: 'species-inspiration', sides: 20, roll: 12 }).status, 200);
  assert.doesNotMatch(send(s, { kind: 'spend-hit-die', roll: 3 }).error ?? '', /w tej postaci/);
  const card = publicCaster(s.db, 1);
  assert.deepEqual([card.shape, card.song, card.tireless, card.warlock.luckRemaining], [{ spell: 'Polymorph', name: 'Black Bear' }, null, null, 0]);
  assert.equal(send(s, { kind: 'dismiss-effect', castingId: 'c1' }).status, 200);
  assert.equal(publicCaster(s.db, 1).shape, undefined);
}));

test('Karta postaci w scenie trzyma się tej samej zasady', () => on({ hero: { classId: 'paladin', level: 5, values: { hp: 40 } } }, s => {
  become(s); leave(s);
  const opened = s.call('start', { scene: true, fighters: [{ memberId: 1 }, { memberId: 2 }] }, s.gm);
  assert.equal(opened.status, 200, opened.error);
  let reply;
  handleSceneSheet(s.db, s.player, '/api/characters/1/spell-resources', 'POST', { kind: 'lay-on-hands', mode: 'heal', amount: 3, targetId: 'character:1', version: resourceState(s.db, 1).version }, (status, data) => { reply = { status, ...data }; });
  assert.equal(reply.status, 409);
  assert.match(reply.error, /w tej postaci nie mówisz/);
}));

const battle = ['rage', 'rage-extend', 'rage-recover', 'action-surge', 'tactical-mind', 'second-wind', 'adrenaline-rush', 'breath-weapon', 'draconic-flight', 'monk-bonus-attacks', 'pact-weapon', 'equipment', 'cast', 'lay-on-hands', 'divine-sense',
  'vow-of-enmity-transfer', 'wild-shape', 'wild-shape-end', 'wild-companion', 'lands-aid', 'moonlight-step', 'nature-sanctuary', ...druidConversionKinds, 'cleric-spark', 'cleric-turn-undead', 'cleric-preserve-life', 'bard-inspire', 'bard-font', 'telekinetic-movement',
  'awakened-mind', 'clairvoyant-recover', 'species-healing-hands', 'species-revelation', 'species-flight', 'species-large', 'species-stonecunning', 'species-adrenaline', 'ranger-tireless', 'barb-life-gift', 'barb-travel', 'barb-heal', 'epic-blink', 'epic-shadows', 'maneuver', 'mantle-of-inspiration',
  'companion-summon', 'companion-attack', ...abilityKinds];
test('W walce API odmawia zdolności także wtedy, gdy żądanie podaje kogoś innego', () => on({ hero: { classId: 'paladin', level: 11 } }, s => {
  become(s);
  const before = [stored(s), s.fighter('hero')];
  for (const kind of battle) for (const actorId of [undefined, s.ids.hero, s.ids.friend, s.ids.ogre]) {
    const reply = s.call('act', { kind, slot: 'bonus', actorId, targetId: s.ids.hero, mode: 'heal', amount: 1, confirmed: true, level: 1 }, s.player);
    assert.equal(reply.status, 409, `${kind} ${actorId}`);
    if (!actorId || actorId === s.ids.hero) assert.match(reply.error, /w tej postaci nie mówisz/, kind);
  }
  assert.deepEqual([stored(s), s.fighter('hero')], before);
}));
test('Podstawienie innej istoty nie odblokowuje zdolności, którą naprawdę wykonuje bestia', () => on({ hero: { classId: 'fighter', level: 5, values: { hp: 40 } } }, s => {
  become(s);
  for (const body of [{ kind: 'second-wind', slot: 'bonus', roll: 5 }, { kind: 'equipment', mode: 'interact' }, { kind: 'maneuver', id: 'rally' }, { kind: 'companion-summon', via: 'pact-of-the-chain' }]) {
    const reply = s.call('act', { ...body, actorId: s.ids.ogre }, s.player);
    assert.match(reply.error, /w tej postaci nie mówisz/, body.kind);
  }
}));
test('Dark One’s Own Luck i Knowledge from the Dead nie pomagają bestii', () => on({ hero: { classId: 'warlock', subclass: 'Fiend Patron', level: 6, values: { cha: 16 } } }, s => {
  become(s);
  const roll = { kind: 'saving-throw', actorId: s.ids.hero, ability: 'wis', roll: 10 };
  assert.match(s.call('act', { ...roll, luckRoll: 5 }, s.player).error, /Dark One/);
  assert.equal(s.resources('hero').darkLuckSpent ?? 0, 0);
  s.play(roll, {}, s.player);
}));

const spheres = { id: 'e2', castingId: 'c2', spellId: 'elminster-s-effulgent-spheres', name: 'Elminster’s Effulgent Spheres', level: 6, attack: 7, dc: 15, ability: 4, sourceCharacterId: 1, sourceFighterId: null, concentrationKey: null, endRound: null, remainingSeconds: null, createdAt: 1, modifiers: {} };
test('Wcześniej rzucony czar działa w postaci bestii po jednej zgodzie MG (FORM-05)', () => on({ hero: { classId: 'wizard', level: 11 } }, s => {
  s.set('hero', state => { state.activeEffects = [{ ...spheres, remaining: 6, modifiers: { spheres: 6 } }]; });
  become(s);
  const blast = { kind: 'energy-blast', targetId: s.ids.ogre, damageType: 'Cold' };
  const sent = s.act(blast, s.player);
  const [question] = s.call('', {}, s.gm).battle.flow.questions;
  assert.equal(question.kind, 'facts');
  assert.match(question.facts.join(), /Black Bear: dalsze działanie Elminster.* nie wymaga ponownego rzucenia, mówienia/);
  s.answer(sent, { facts: () => false }, blast);
  assert.deepEqual([s.fighter('hero').bonus, s.raw().pending], ['', null], 'odmowa MG nic nie kosztuje');
  s.play(blast, {}, s.player);
  assert.equal(s.raw().pending.spellName, 'Energy Blast');
  assert.deepEqual(s.fighter('hero').form.allowed, ['Elminster’s Effulgent Spheres']);
  s.edit((b, of) => { b.pending = null; of('hero').bonus = ''; });
  assert.equal(s.act(blast, s.player).battle.flow, undefined, 'drugi raz bez pytania');
}));
