import assert from 'node:assert/strict';
import test from 'node:test';
import { vowAttackAdvantage } from './paladin.mjs';
import { handleSpellResources, resourceState } from './spell-resources.mjs';
import { scene } from './test-fixtures/scene.mjs';

// What goes on under Polymorph: nothing of the class or the species works, but its
// time passes, and what has ended does not come back with the creature (FORM-01–FORM-03).
function on(options, work) { const s = scene(options); try { return work(s); } finally { s.db.close(); } }
const wizard = { classId: 'wizard', level: 9, values: { int: 18 }, spells: ['polymorph'] };
const barbarian = (more = {}) => ({ classId: 'barbarian', level: 7, values: { str: 18, con: 16 }, weapons: ['greatsword'], ...more });
const druid = { classId: 'druid', level: 5, values: { wis: 16 }, traits: { druidForms: ['wolf', 'rat', 'spider', 'riding-horse', 'cat', 'deer'] } };
const turnOf = (s, who) => s.edit((b, of) => { b.turn = b.fighters.indexOf(of(who)); });
const change = (s, form = 'black-bear') => { turnOf(s, 'hero'); s.play({ kind: 'cast', slot: 'action', spellId: 'polymorph', source: 'slot', level: 4, targetIds: [s.ids.friend], effectChoice: form, confirmed: true, willing: true }, {}, s.player); };
const back = s => s.act({ kind: 'end-concentration', actorId: s.ids.hero }, s.player);
const own = s => s.fighter('friend').form.original;
const shown = s => s.call('', {}, s.other).battle.fighters.find(f => f.id === s.ids.friend).form;
const round = s => { for (let i = 0; i < 3; i++) assert.equal(s.call('next', {}, s.gm).status, 200); };
const rage = (s, more = {}) => { turnOf(s, 'friend'); s.play({ kind: 'rage', slot: 'bonus', ...more }, {}, s.other); };

test('Szał pod Polymorph nie daje premii, a bez ataku wygasa i nie wraca', () => on({ hero: wizard, friend: barbarian() }, s => {
  rage(s);
  const { rageUses } = s.fighter('friend');
  change(s);
  assert.equal(s.fighter('friend').rage, null);
  assert.equal(own(s).rage.expiresRound, 2);
  assert.match(shown(s).suspended.join(), /Szał/);
  assert.equal(shown(s).raging, true);
  turnOf(s, 'friend');
  assert.equal(s.call('act', { kind: 'rage-extend', slot: 'bonus' }, s.other).status, 409, 'akcja dodatkowa Szału to zdolność klasy');
  round(s);
  assert.equal(own(s).rage?.expiresRound, 2, 'runda 2 jeszcze trwa');
  round(s);
  assert.equal(own(s).rage, null);
  assert.match(s.call('', {}, s.gm).battle.log.join(), /Szał wygasł/);
  back(s);
  assert.deepEqual([s.fighter('friend').rage, s.fighter('friend').rageUses], [null, rageUses], 'użycia nie wracają');
}));

test('Atak bestii na wroga podtrzymuje Szał, który wraca po przemianie', () => on({ hero: wizard, friend: barbarian() }, s => {
  rage(s);
  change(s);
  turnOf(s, 'friend');
  for (let i = 0; i < 2; i++) {
    s.play({ kind: 'attack', slot: 'action', attackId: 'monster:1', targetId: s.ids.ogre, roll: 2, attackRange: 'melee' }, {}, s.other);
    round(s);
  }
  assert.equal(own(s).rage.expiresRound, 3);
  back(s);
  assert.equal(s.fighter('friend').rage.expiresRound, 3);
  assert.ok(s.fighter('friend').rageProfile.damage > 0);
}));

test('Obezwładnienie, 0 PW i koniec walki kończą Szał także pod przemianą', () => {
  on({ hero: wizard, friend: barbarian() }, s => {
    rage(s); change(s);
    s.act({ kind: 'condition', actorId: s.ids.friend, condition: 'incapacitated', enabled: true });
    assert.equal(own(s).rage, null);
    back(s);
    assert.equal(s.fighter('friend').rage, null);
  });
  on({ hero: wizard, friend: barbarian({ level: 15 }) }, s => {
    rage(s); change(s);
    s.act({ kind: 'condition', actorId: s.ids.friend, condition: 'incapacitated', enabled: true });
    assert.ok(own(s).rage, 'Persistent Rage trwa mimo obezwładnienia');
    s.act({ kind: 'condition', actorId: s.ids.friend, condition: 'unconscious', enabled: true });
    assert.equal(own(s).rage, null);
  });
  on({ hero: wizard, friend: barbarian() }, s => {
    rage(s); change(s);
    s.play({ kind: 'resolve', targetId: s.ids.friend, effect: 'damage', amount: 200, damageType: 'ogień', note: 'Lawa' });
    assert.deepEqual([s.fighter('friend').form, s.fighter('friend').hp, s.fighter('friend').rage], [null, 0, null]);
  });
  on({ hero: wizard, friend: barbarian() }, s => {
    rage(s); change(s);
    assert.equal(s.call('end', { discardUnresolved: true }, s.gm).status, 200);
    assert.equal(own(s).rage, null);
  });
});

test('Rage of the Gods pod przemianą kończy się o czasie', () => on({ hero: { ...wizard, level: 17 }, friend: barbarian({ level: 14, subclass: 'Path of the Zealot' }) }, s => {
  rage(s, { divineForm: true });
  assert.ok(s.fighter('friend').divineForm);
  change(s);
  assert.equal(s.fighter('friend').divineForm, null);
  s.edit((b, of) => { of('friend').form.original.divineForm.expiresAt = Date.now() - 1; });
  back(s);
  assert.equal(s.fighter('friend').divineForm, null);
}));

const wolf = s => { turnOf(s, 'friend'); s.play({ kind: 'wild-shape', formId: 'wolf', equipment: 'merge' }, {}, s.other); };
test('Wild Shape pod Polymorph: trwające wraca, zakończone nie wraca', () => {
  on({ hero: wizard, friend: druid }, s => {
    wolf(s); change(s);
    assert.match(shown(s).suspended.join(), /Wild Shape: Wolf/);
    back(s);
    assert.equal(s.fighter('friend').wildShape.formId, 'wolf');
  });
  on({ hero: wizard, friend: druid }, s => {
    const before = s.fighter('friend');
    wolf(s); change(s);
    s.edit((b, of) => { of('friend').form.original.wildShape.expiresAt = Date.now() - 1; });
    back(s);
    const after = s.fighter('friend');
    assert.deepEqual([after.wildShape, after.ac, after.speed, after.attacks.map(a => a.id), s.resources('friend').wildShape], [null, before.ac, before.speed, before.attacks.map(a => a.id), null]);
  });
  on({ hero: wizard, friend: druid }, s => {
    wolf(s); change(s);
    s.act({ kind: 'condition', actorId: s.ids.friend, condition: 'incapacitated', enabled: true });
    back(s);
    assert.deepEqual([s.fighter('friend').wildShape, s.resources('friend').wildShape], [null, null]);
  });
});

test('Moonbeam cofa Polymorph razem z Wild Shape pod spodem', () => on({ hero: { classId: 'druid', level: 9, values: { wis: 18 }, spells: ['moonbeam'] }, friend: druid }, s => {
  const before = s.fighter('friend');
  wolf(s);
  s.edit((b, of) => { of('friend').tempHp = 19; });
  s.set('friend', state => { state.activeEffects = [{ id: 'e1', castingId: 'c1', spellId: 'polymorph', name: 'Polymorph', sourceCharacterId: 2, sourceFighterId: s.ids.friend, concentrationKey: null, endRound: null, remainingSeconds: null, createdAt: 1, modifiers: { form: 'black-bear' } }]; });
  turnOf(s, 'hero');
  s.play({ kind: 'cast', slot: 'action', spellId: 'moonbeam', source: 'slot', level: 2, targetIds: [s.ids.friend], confirmed: true }, {}, s.player);
  assert.equal(own(s).wildShape.formId, 'wolf');
  s.play({ kind: 'spell-save', targetId: s.ids.friend, roll: 2 }, {}, s.other);
  s.play({ kind: 'spell-defense', targetId: s.ids.friend, multiplier: 1 });
  s.play({ kind: 'spell-effect', rolls: [3, 3] });
  const after = s.fighter('friend');
  assert.deepEqual([after.form, after.wildShape, after.speed, s.resources('friend').wildShape], [null, null, before.speed, null]);
}));

test('Skrzydła smoka są zawieszone, liczą czas i wracają tylko przed jego końcem', () => on({ hero: wizard, friend: { level: 5, species: 'Smokowiec (Dragonborn)' } }, s => {
  turnOf(s, 'friend');
  s.play({ kind: 'species-flight', slot: 'bonus' }, {}, s.other);
  s.edit((b, of) => { of('friend').aloft = true; });
  change(s);
  assert.deepEqual([s.fighter('friend').speciesEffects, shown(s).suspended, s.fighter('friend').flightNeedsReview], [{}, ['skrzydła gatunku'], true]);
  s.act({ kind: 'flight-state', targetId: s.ids.friend, aloft: false });
  back(s);
  assert.ok(s.fighter('friend').speciesEffects.flight);
  assert.ok(s.resources('friend').speciesEffects.flight);
  s.edit((b, of) => { for (const f of b.fighters) { f.action = ''; f.bonus = ''; } of('hero').spellTurnEnded = null; b.slotCasters = []; });
  change(s);
  s.edit((b, of) => { of('friend').form.original.speciesEffects.flight.endRound = 1; b.round = 3; });
  back(s);
  assert.deepEqual([s.fighter('friend').speciesEffects, s.resources('friend').speciesEffects], [{}, {}]);
}));

test('Arcane Ward i przysięga paladyna nie działają w postaci bestii', () => {
  on({ hero: wizard, friend: { classId: 'wizard', subclass: 'Abjurer', level: 5, resources: { arcaneWard: { hp: 12, max: 12 } } } }, s => {
    change(s);
    turnOf(s, 'ogre');
    s.strike('friend', {}, { roll: 15 });
    s.damage({}, () => 1);
    assert.equal(s.fighter('friend').tempHp, 13);
    back(s);
    assert.equal(s.fighter('friend').arcaneWard.hp, 12);
  });
  const actor = { vowOfEnmity: { targetId: 'x' } };
  assert.equal(vowAttackAdvantage(actor, { id: 'x' }), true);
  assert.equal(vowAttackAdvantage({ ...actor, form: {} }, { id: 'x' }), false);
});

test('Nowa tura czyści też to, co czeka pod przemianą', () => on({ hero: wizard, friend: { classId: 'monk', level: 5 } }, s => {
  turnOf(s, 'friend');
  s.edit((b, of) => { of('friend').monkBonusAttacksLeft = 1; });
  change(s);
  assert.equal(own(s).monkBonusAttacksLeft, 1);
  round(s); round(s);
  back(s);
  assert.equal(s.fighter('friend').monkBonusAttacksLeft, 0);
}));

test('Scena poza walką nie miesza kształtu bestii z własnymi liczbami postaci', () => on({ hero: wizard, friend: { level: 5 } }, s => {
  const before = s.fighter('friend');
  change(s);
  assert.equal(s.call('end', { discardUnresolved: true }, s.gm).status, 200);
  const opened = s.call('start', { scene: true, fighters: [{ memberId: 1 }, { memberId: 2 }, { enemyId: 'ogre' }] }, s.gm);
  assert.equal(opened.status, 200, opened.error);
  const friend = () => s.raw().fighters.find(f => f.characterId === 2);
  const bear = friend();
  assert.equal(bear.form.name, 'Black Bear');
  assert.equal(s.call('next', { seconds: 60 }, s.gm).status, 200);
  assert.deepEqual([friend().form.name, friend().ac, friend().speed, friend().monsterStatBlockId], ['Black Bear', bear.ac, bear.speed, bear.monsterStatBlockId]);
  assert.equal(s.call('next', { seconds: 3600 }, s.gm).status, 200);
  assert.deepEqual([friend().form ?? null, friend().speed, friend().tempHp, friend().attacks.length], [null, before.speed, 0, before.attacks.length]);
  assert.match(s.call('', {}, s.gm).battle.log.join(), /koniec Polymorph/);
}));

// Poza walką: ten sam zapis czasu na karcie postaci.
test('Poza walką Wild Shape pod Polymorph też się kończy', () => on({ hero: wizard, friend: druid }, s => {
  wolf(s); change(s);
  assert.equal(s.call('end', { discardUnresolved: true }, s.gm).status, 200);
  s.set('friend', state => { state.wildShape.expiresAt = Date.now() - 1; });
  let reply;
  const call = (id, method, body) => { handleSpellResources(s.db, { id: s.users[id].id, role: 'player' }, `/api/characters/${id}/spell-resources`, method, body && { version: resourceState(s.db, id).version, ...body }, (status, data) => { reply = { status, ...data }; }); return reply; };
  assert.equal(call(2, 'GET').spellcasting.shape.name, 'Black Bear');
  assert.equal(call(1, 'POST', { kind: 'end-concentration' }).status, 200);
  const { shape, effectiveStats } = call(2, 'GET').spellcasting;
  assert.deepEqual([shape, effectiveStats.speed], [undefined, 30]);
}));
