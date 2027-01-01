import assert from 'node:assert/strict';
import { test } from 'node:test';
import { handleSpellResources, publicCaster, resourceState } from './spell-resources.mjs';
import { scene } from './test-fixtures/scene.mjs';

const wizard = (prepared, values = {}, more = {}) => ({ classId: 'wizard', level: 9, values: { int: 18, ...values }, spells: prepared, ...more });
const warlock = (invocations, more = {}) => ({ classId: 'warlock', level: 9, values: { cha: 18 }, traits: { invocations }, ...more });
function sheet(s, body, id = 1) {
  let reply;
  handleSpellResources(s.db, { id: s.users[id].id, role: 'player' }, `/api/characters/${id}/spell-resources`, 'POST', { version: resourceState(s.db, id).version, ...body }, (status, data) => { reply = { status, ...data }; });
  return reply;
}
const end = s => s.call('end', { discardUnresolved: true }, s.gm);
const start = (s, companion, extra = {}, others = {}) => s.call('start', { fighters: [{ memberId: 1, initiative: 20 }, { enemyId: 'ogre', initiative: 10, ...others }, { memberId: 2, initiative: 5 }, { companionOf: 1, companionId: companion.id, ...extra }] });
const names = b => b.fighters.map(f => f.name);
const called = (s, kind) => s.raw().fighters.find(f => f.summon?.kind === kind);

test('Find Familiar stays with the character and takes part in battles with its own initiative', () => {
  const s = scene({ hero: wizard(['find-familiar']) });
  assert.equal(end(s).status, 200);
  const cast = sheet(s, { kind: 'cast-outside-combat', spellId: 'find-familiar', level: 1, source: 'ritual', confirmed: true, companion: { form: 'owl', spirit: 'Celestial', name: 'Pluszka' } });
  assert.equal(cast.status, 200, cast.error);
  const [owl] = cast.spellcasting.companions;
  assert.deepEqual([owl.name, owl.kind, owl.spirit, owl.hp, owl.ac, owl.movement.fly], ['Pluszka', 'familiar', 'Celestial', 1, 11, 60]);
  assert.equal(sheet(s, { kind: 'companion-dismiss', companionId: owl.id }).status, 200);
  assert.equal(start(s, owl, { initiativeRoll: 15 }).status, 409, 'odesłany chowaniec nie wchodzi do walki');
  assert.equal(sheet(s, { kind: 'companion-recall', companionId: owl.id }).status, 200);
  assert.equal(start(s, owl).status, 409, 'bez inicjatywy');
  const started = start(s, owl, { initiativeRoll: 15 });
  assert.equal(started.status, 200, started.error);
  assert.deepEqual(names(s.raw()).slice(0, 2), ['Bohater', 'Pluszka'].map((name, i) => i ? name : s.raw().fighters[0].name));
  const f = called(s, 'familiar');
  assert.equal(f.initiative, 16);
  // The owner sees and controls it; it cannot attack on its own.
  const view = s.call('', {}, s.player);
  assert.ok(view.controlledIds.includes(f.id));
  assert.equal(view.battle.fighters.find(own => own.id === f.id).hp, 1);
  assert.ok(view.battle.monsterStatBlocks[`companion:${owl.id}`]);
  assert.equal(Object.keys(view.battle.monsterStatBlocks).length, 1, 'gracz nie widzi kart potworów');
  assert.equal(s.call('next', {}, s.player).status, 200);
  const ogre = s.raw().fighters.find(own => !own.ownerId);
  assert.match(s.call('act', { kind: 'attack', slot: 'action', attackId: 'monster:0', targetId: ogre.id, roll: 15 }, s.player).error, /nie atakuje sam/);
  assert.equal(s.call('act', { kind: 'help' }, s.player).status, 200);
  // It disappears at 0 Hit Points and has to be called again.
  s.db.prepare('UPDATE session_battles SET data = ?').run(JSON.stringify({ ...s.raw(), fighters: s.raw().fighters.map(own => own.summon ? { ...own, hp: 0 } : own) }));
  assert.equal(s.call('next', {}, s.player).status, 200);
  assert.equal(called(s, 'familiar'), undefined);
  assert.deepEqual(publicCaster(s.db, 1).companions, []);
});

test('Wild Companion outside a battle costs a use of Wild Shape or a spell slot', () => {
  const s = scene({ hero: { classId: 'druid', level: 5, values: { wis: 16 } } });
  end(s);
  const before = publicCaster(s.db, 1), uses = before.druid.uses, slots = before.slots[0].remaining;
  const paid = sheet(s, { kind: 'companion-summon', via: 'wild-companion', form: 'owl', source: 'wild-shape' });
  assert.equal(paid.status, 200, paid.error);
  assert.deepEqual([paid.spellcasting.companions[0].form, paid.spellcasting.companions[0].spirit, paid.spellcasting.druid.uses], ['owl', 'Fey', uses - 1]);
  const again = sheet(s, { kind: 'companion-summon', via: 'wild-companion', form: 'rat', source: 'slot', level: 1 });
  assert.deepEqual([again.spellcasting.companions.map(own => own.form), again.spellcasting.slots[0].remaining, again.spellcasting.druid.uses], [['rat'], slots - 1, uses - 1]);
  assert.match(sheet(s, { kind: 'companion-summon', via: 'wild-companion', form: 'rat', source: 'slot', level: 9 }).error, /Brak miejsca/);
  // A wrong form is refused before anything is paid.
  assert.equal(sheet(s, { kind: 'companion-summon', via: 'wild-companion', form: 'dragon', source: 'slot', level: 1 }).status, 409);
  assert.equal(publicCaster(s.db, 1).slots[0].remaining, slots - 1);
});

test('Only one familiar exists; a new casting gives it another form', () => {
  const s = scene({ hero: warlock(['pact-of-the-chain']) });
  end(s);
  assert.equal(sheet(s, { kind: 'companion-summon', via: 'pact-of-the-chain', form: 'imp', spirit: 'Fiend' }).status, 200);
  const again = sheet(s, { kind: 'companion-summon', via: 'pact-of-the-chain', form: 'raven', spirit: 'Fey' });
  assert.deepEqual(again.spellcasting.companions.map(entry => entry.form), ['raven']);
  assert.match(sheet(s, { kind: 'companion-summon', via: 'pact-of-the-legion', form: 'fel-imp' }).error, /nie zna tej inwokacji/);
  assert.match(sheet(s, { kind: 'companion-summon', via: 'find-familiar', form: 'owl' }).error, /wymaga rzucenia czaru/);
});

test('A form missing from SRD needs a card in the bestiary of the GM', () => {
  const s = scene({ hero: warlock(['pact-of-the-legion']) });
  end(s);
  assert.match(sheet(s, { kind: 'companion-summon', via: 'pact-of-the-legion', form: 'fel-imp' }).error, /nie zna jej statystyk/);
  s.db.prepare('INSERT INTO gm_monsters (gm_id, id, data) VALUES (?, ?, ?)').run(s.gm.id, 'fel-1', JSON.stringify({ id: 'fel-1', name: 'Fel Imp', hp: 17, ac: 14, speed: 20, notes: '', saves: { str: 0, dex: 3, con: 1, int: 0, wis: 0, cha: 2 } }));
  const ready = sheet(s, { kind: 'companion-summon', via: 'pact-of-the-legion', form: 'fel-imp' });
  assert.equal(ready.status, 200, ready.error);
  assert.deepEqual([ready.spellcasting.companions[0].hp, ready.spellcasting.companions[0].ac], [17, 14]);
});

function chain(invocations = ['pact-of-the-chain', 'investment-of-the-chain-master']) {
  const s = scene({ hero: warlock(invocations) });
  end(s);
  const made = sheet(s, { kind: 'companion-summon', via: 'pact-of-the-chain', form: 'imp', spirit: 'Fiend', travel: 'swim' });
  assert.equal(made.status, 200, made.error);
  const [imp] = made.spellcasting.companions, started = start(s, imp, { initiativeRoll: 1 });
  assert.equal(started.status, 200, started.error);
  for (const f of s.raw().fighters) s.ids[f.summon ? 'imp' : f.characterId === 1 ? 'hero' : f.characterId === 2 ? 'friend' : 'ogre'] = f.id;
  return s;
}
test('Pact of the Chain: an attack of the owner becomes an attack of the familiar with its reaction', () => {
  const s = chain();
  assert.equal(s.fighter('imp').swimSpeed, 40);
  const { battle } = s.play({ kind: 'companion-attack', companionId: s.ids.imp, targetId: s.ids.ogre, damageType: 'Radiant' }, { forms: { attack: q => ({ action: { attackId: q.attackIds[0], roll: 15 } }),
    damage: q => { assert.equal(q.pending.attack.type, 'promieniste'); return { action: { rolls: [4], extraDamageRolls: [3, 3] } }; } } }, s.player);
  assert.equal(s.fighter('ogre').damageTaken, 13);
  assert.deepEqual([s.fighter('imp').reaction, s.fighter('hero').action, s.fighter('hero').attacksLeft], ['Atak na rozkaz', 'Atak', 0]);
  assert.equal(battle.fighters.find(f => f.summon).summon.damageType, 'promieniste');
  // Quick Attack is a Bonus Action and needs no reaction; the last choice stays.
  s.play({ kind: 'companion-attack', slot: 'bonus', companionId: s.ids.imp, targetId: s.ids.ogre }, { forms: { attack: q => ({ action: { attackId: q.attackIds[0], roll: 2 } }) } }, s.player);
  assert.match(s.fighter('hero').bonus, /Quick Attack/);
  assert.equal(s.call('act', { kind: 'companion-attack', slot: 'bonus', companionId: s.ids.imp, targetId: s.ids.ogre }, s.player).status, 409);
});
test('Investment of the Chain Master: the owner gives the familiar Resistance with a reaction', () => {
  const s = chain();
  s.call('next', {}, s.player);
  s.strike('imp');
  s.damage({ use: { hero: { 'familiar-shield': {} } } }, () => 4);
  assert.equal(s.fighter('imp').hp, 21 - 6);
  assert.equal(s.fighter('hero').reaction, 'Investment of the Chain Master');
});
test('A familiar delivers a spell with a range of Touch and loses its reaction', () => {
  const s = scene({ hero: { ...wizard(['find-familiar', 'invisibility', 'magic-missile']) } });
  end(s);
  sheet(s, { kind: 'cast-outside-combat', spellId: 'find-familiar', level: 1, source: 'ritual', confirmed: true, companion: { form: 'raven', spirit: 'Fey' } });
  const started = start(s, publicCaster(s.db, 1).companions[0], { initiativeRoll: 1 });
  for (const f of started.battle.fighters) s.ids[f.summon ? 'raven' : f.characterId === 1 ? 'hero' : f.characterId === 2 ? 'friend' : 'ogre'] = f.id;
  const cast = { kind: 'cast', spellId: 'invisibility', slot: 'action', source: 'slot', level: 2, targetIds: [s.ids.friend], deliverBy: s.ids.raven, willing: true };
  s.play(cast, { facts: false }, s.player);
  assert.deepEqual([s.fighter('hero').action, s.fighter('raven').reaction, s.resources('hero').spent[1] ?? 0], ['', '', 0], 'odmowa MG nic nie kosztuje');
  assert.match(s.call('act', { ...cast, spellId: 'magic-missile', level: 1, targetIds: Array(3).fill(s.ids.ogre) }, s.player).error, /zasięgu Touch/);
  s.play(cast, {}, s.player);
  assert.match(s.fighter('raven').reaction, /Dostarcza/);
  assert.equal(s.resources('hero').spent[1], 1);
});

function construct(form, more = {}) {
  const s = scene({ hero: wizard(['summon-construct'], {}, { weapons: [] }), ...more });
  const { result } = s.play({ kind: 'cast', spellId: 'summon-construct', slot: 'action', source: 'slot', level: 4, form }, {}, s.player);
  assert.equal(result.battle.pending, null);
  s.ids.spirit = called(s, 'construct').id;
  return s;
}
test('Summon Construct acts right after its caster and ends with the concentration', () => {
  const s = construct('clay');
  const b = s.raw(), spirit = s.fighter('spirit');
  assert.equal(b.fighters.findIndex(f => f.id === s.ids.spirit), b.fighters.findIndex(f => f.id === s.ids.hero) + 1);
  assert.deepEqual([spirit.ac, spirit.hp, spirit.maxAttacks, b.fighters[b.turn].id], [17, 40, 2, s.ids.hero]);
  s.act({ kind: 'end-concentration', actorId: s.ids.hero }, s.player);
  assert.equal(called(s, 'construct'), undefined);
  assert.deepEqual(publicCaster(s.db, 1).companions, []);
  assert.ok(!s.raw().defeatedMonsters?.length);
});
test('Clay: Berserk Lashing strikes back, or moves when the attacker is out of reach', () => {
  for (const near of [true, false]) {
    const s = construct('clay');
    s.call('next', {}, s.player); s.call('next', {}, s.player);
    s.strike('spirit', {}, { ranged: !near });
    s.damage({ use: { spirit: { 'berserk-lashing': {} } }, facts: q => near || !/Berserk/.test(q.title), forms: { attack: q => ({ action: { attackId: q.attackIds[0], roll: 15 } }), move: () => ({ action: { feet: 15 } }) } });
    assert.equal(s.fighter('spirit').reaction, 'Berserk Lashing');
    assert.equal((s.fighter('ogre').damageTaken ?? 0) > 0, near);
    assert.equal(s.fighter('spirit').moved, 0);
  }
});
test('Metal burns whoever hits it in melee, Stone slows whoever starts near it', () => {
  const metal = construct('metal');
  metal.call('next', {}, metal.player); metal.call('next', {}, metal.player);
  metal.strike('spirit');
  metal.damage({ dice: () => [7] });
  assert.equal(metal.fighter('ogre').damageTaken, 7);
  assert.equal(metal.fighter('spirit').reaction, '');
  const stone = construct('stone');
  stone.call('next', {}, stone.player);
  const passed = stone.call('next', {}, stone.player);
  stone.answer(passed, { use: { spirit: { 'stony-lethargy': {} } }, forms: { save: () => ({ action: { roll: 2, roll2: 2 } }) } });
  assert.ok(stone.fighter('ogre').marks.some(mark => mark.kind === 'lethargy'));
  const speed = stone.call('', {}, stone.gm).battle.fighters.find(f => f.id === stone.ids.ogre).speed;
  assert.equal(speed, Math.floor(stone.fighter('ogre').speed / 2));
});

test('Homunculus Servant follows its owner, delivers Touch spells and evades', () => {
  const s = scene({ hero: { classId: 'cleric', level: 9, values: { wis: 18 }, spells: ['cure-wounds'] } });
  // The application has no Artificer, so the GM calls it for the character.
  assert.equal(s.call('act', { kind: 'companion-call', ownerId: s.ids.hero, via: 'homunculus-servant', form: 'homunculus', level: 2 }, s.player).status, 409);
  s.act({ kind: 'companion-call', ownerId: s.ids.hero, via: 'homunculus-servant', form: 'homunculus', level: 2, name: 'Trybik' });
  const f = called(s, 'homunculus');
  s.ids.homunculus = f.id;
  assert.deepEqual([f.name, f.hp, f.ac, f.saves.dex, names(s.raw())[1]], ['Trybik', 15, 13, 4, 'Trybik']);
  s.play({ kind: 'cast', spellId: 'cure-wounds', slot: 'action', source: 'slot', level: 1, targetIds: [s.ids.hero], deliverBy: f.id }, {}, s.player);
  assert.match(called(s, 'homunculus').reaction, /Dostarcza/);
  s.edit((b, find) => { b.pending = null; find('hero').action = ''; });
  assert.equal(publicCaster(s.db, 1).companions[0].hp, 15);
});
test('The GM gives any creature to a player and takes it back', () => {
  const s = scene({ foes: 2 });
  assert.equal(s.call('act', { kind: 'companion-give', fighterId: s.ids.ogre2, ownerId: s.ids.friend, follows: true }, s.other).status, 409);
  s.act({ kind: 'companion-give', fighterId: s.ids.ogre2, ownerId: s.ids.friend, follows: true });
  const b = s.raw();
  assert.equal(b.fighters.findIndex(f => f.id === s.ids.ogre2), b.fighters.findIndex(f => f.id === s.ids.friend) + 1);
  assert.ok(s.call('', {}, s.other).controlledIds.includes(s.ids.ogre2));
  assert.ok(!s.call('', {}, s.player).controlledIds.includes(s.ids.ogre2));
  s.act({ kind: 'companion-give', fighterId: s.ids.ogre2, ownerId: null });
  assert.ok(!s.call('', {}, s.other).controlledIds.includes(s.ids.ogre2));
});

test('Dominate: the caster orders a reaction, which costs both; damage brings a new save', () => {
  const s = scene({ hero: wizard(['dominate-monster'], {}, { level: 17 }), foes: 2 });
  s.play({ kind: 'cast', spellId: 'dominate-monster', slot: 'action', source: 'slot', level: 8, targetIds: [s.ids.ogre] }, {}, s.player);
  s.act({ kind: 'spell-save', targetId: s.ids.ogre, roll: 2, roll2: 3 });
  s.act({ kind: 'spell-defense', targetId: s.ids.ogre, multiplier: 1 });
  s.act({ kind: 'spell-effect', rolls: [] }, s.player);
  assert.ok(s.fighter('ogre').timedEffects.some(effect => effect.modifiers.dominate));
  s.act({ kind: 'dominate-order', targetId: s.ids.ogre, order: 'Broń nas' }, s.player);
  assert.equal(s.fighter('ogre').order, 'Broń nas');
  // The player learns whom they command, and still nothing else about the monster.
  const seen = s.call('', {}, s.player).battle.fighters.find(own => own.id === s.ids.ogre);
  assert.deepEqual([seen.masterId, seen.order, seen.hidden, seen.hp, seen.timedEffects], [s.ids.hero, 'Broń nas', true, undefined, undefined]);
  // The other ogre leaves the reach of the dominated one.
  const asked = [];
  const report = s.act({ kind: 'event-report', event: 'leave-reach', moverId: s.ids.ogre2, reactorIds: [s.ids.ogre] });
  const [question] = report.battle.flow.questions;
  asked.push(question);
  assert.equal(question.to, s.ids.hero);
  assert.match(question.title, /Dominate/);
  s.answer(report, { use: { hero: { 'opportunity-attack': {} } } });
  assert.ok(s.fighter('ogre').reaction && /Dominate/.test(s.fighter('hero').reaction));
  assert.ok(s.fighter('ogre2').damageTaken > 0);
  // Damage: WIS save, and a success ends the spell and the concentration.
  s.edit((b, f) => { f('hero').action = ''; f('ogre2').reaction = 'x'; });
  s.play({ kind: 'attack', slot: 'action', attackId: 'unarmed', targetId: s.ids.ogre, roll: 15, roll2: 15 }, {}, s.player);
  s.damage({ forms: { save: () => ({ action: { roll: 20, roll2: 20 } }) } }, () => 1, s.player);
  assert.ok(!s.fighter('ogre').timedEffects.some(effect => effect.modifiers.dominate));
  assert.equal(s.fighter('hero').concentration, null);
});

test('Call of the Void: the Voidwalker gets Resistance from a reaction of its owner', () => {
  const s = scene({ hero: warlock(['pact-of-the-legion', 'call-of-the-void']) });
  end(s);
  s.db.prepare('INSERT INTO gm_monsters (gm_id, id, data) VALUES (?, ?, ?)').run(s.gm.id, 'void-1', JSON.stringify({ id: 'void-1', name: 'Voidwalker', hp: 30, ac: 12, speed: 30, notes: '', saves: { str: 2, dex: 0, con: 2, int: 0, wis: 0, cha: 0 } }));
  const made = sheet(s, { kind: 'companion-summon', via: 'pact-of-the-legion', form: 'voidwalker' });
  assert.equal(made.status, 200, made.error);
  assert.equal(start(s, made.spellcasting.companions[0], { initiativeRoll: 1 }).status, 200);
  for (const f of s.raw().fighters) s.ids[f.summon ? 'void' : f.characterId === 1 ? 'hero' : f.characterId === 2 ? 'friend' : 'ogre'] = f.id;
  s.call('next', {}, s.player);
  s.strike('void');
  s.damage({ use: { hero: { 'familiar-shield': {} } } }, () => 4);
  assert.equal(s.fighter('void').hp, 30 - 6);
  assert.equal(s.fighter('hero').reaction, 'Shadow Shield');
});

test('Flyby: a flying owl leaves a reach without an Opportunity Attack, a walking one does not', () => {
  for (const [movementMode, asked] of [['fly', false], ['walk', true]]) {
    const s = scene({ hero: wizard(['find-familiar']) });
    end(s);
    const made = sheet(s, { kind: 'cast-outside-combat', spellId: 'find-familiar', source: 'ritual', level: 1, confirmed: true, companion: { form: 'owl', spirit: 'Fey' } });
    assert.equal(made.status, 200, made.error);
    assert.equal(start(s, made.spellcasting.companions[0], { initiativeRoll: 20 }).status, 200);
    while (!s.raw().fighters[s.raw().turn].summon) assert.equal(s.call('next').status, 200);
    const b = s.raw(), owl = b.fighters[b.turn], ogre = b.fighters.find(f => f.name === 'Ogre');
    const moved = s.call('act', { kind: 'move', feet: 5, movementMode, leaves: [ogre.id] }, s.player);
    assert.equal(moved.status, 200, moved.error);
    assert.equal(Boolean(s.raw().flow), asked, movementMode);
    if (!asked) assert.equal(called(s, 'familiar').moved, 5);
    assert.equal(owl.summon.ownerId, b.fighters.find(f => f.characterId === 1).id);
  }
});
