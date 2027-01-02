import assert from 'node:assert/strict';
import test from 'node:test';
import beasts from '../shared/beast-forms.json' with { type: 'json' };
import { monsterAttacks, srdMonster } from './monsters.mjs';
import { handleSpellResources, publicCaster, resourceState } from './spell-resources.mjs';
import { scene } from './test-fixtures/scene.mjs';

function on(options, work) { const s = scene(options); try { return work(s); } finally { s.db.close(); } }
const wizard = (level = 9, more = {}) => ({ classId: 'wizard', level, values: { int: 18, wis: 10 }, spells: ['polymorph', 'shield'], ...more });
const change = (s, target, form, more = {}, plan = {}) => s.play({ kind: 'cast', slot: 'action', spellId: 'polymorph', source: 'slot', level: 4, targetIds: [s.ids[target]], effectChoice: form, confirmed: true, willing: true, ...more }, plan, s.player);
const turnOf = (s, who) => s.edit((b, of) => { b.turn = b.fighters.indexOf(of(who)); });
function sheet(s, body, id = 1) {
  let reply;
  handleSpellResources(s.db, { id: s.users[id].id, role: 'player' }, `/api/characters/${id}/spell-resources`, 'POST', { version: resourceState(s.db, id).version, ...body }, (status, data) => { reply = { status, ...data }; });
  return reply;
}
// What a creature is, without what happens to it during the battle.
const self = f => Object.fromEntries(Object.entries(f).filter(([key, value]) => !['timedEffects', 'tempHp', 'form', 'hp', 'action', 'attacksLeft', 'usedWeapons', 'usedLightWeapons', 'attackRollMade', 'epicBlinkReady', 'treeGift', 'masterySap', 'studiedTargets', 'damageTaken', 'multiattack'].includes(key) && value != null && value !== false));

test('Lista bestii zgadza się z bestiariuszem SRD', () => {
  assert.equal(beasts.length, 90);
  for (const beast of beasts) {
    const card = srdMonster(`srd521-${beast.id}`), [a, b = 1] = card.statBlock.challengeRating.split('/').map(Number);
    assert.deepEqual([beast.name, beast.hp, beast.cr, card.statBlock.type], [card.name, card.hp, a / b, 'Beast']);
    // Only the Seahorse has no attack of its own.
    assert.equal(monsterAttacks(card.statBlock).length > 0, beast.id !== 'seahorse', beast.name);
  }
});

test('Polymorph wymienia statystyki postaci na kartę bestii i po czarze oddaje wszystko', () => on({ hero: wizard(), friend: { classId: 'barbarian', subclass: 'Path of the Berserker', level: 7, values: { str: 18, con: 16 }, feats: ['Great Weapon Master'], weapons: ['greataxe'] } }, s => {
  const before = s.fighter('friend');
  change(s, 'friend', 'giant-crocodile');
  const croc = s.fighter('friend');
  assert.deepEqual([croc.ac, croc.speed, croc.swimSpeed, croc.size, croc.tempHp, croc.hp, croc.maxHp, croc.creatureType], [14, 30, 50, 'Huge', 85, 60, 60, before.creatureType]);
  assert.deepEqual([croc.attacks, croc.rageUses, croc.rageProfile.recklessAttack, croc.saves.str], [[], 0, false, 5]);
  turnOf(s, 'friend');
  const view = s.call('', {}, s.other);
  assert.deepEqual(view.abilities[s.ids.friend] ?? [], []);
  const seen = view.battle.fighters.find(f => f.id === s.ids.friend);
  assert.deepEqual([seen.form, seen.attacks.map(attack => attack.name), seen.monsterMultiattack.groups.length], [{ id: 'giant-crocodile', name: 'Giant Crocodile', spell: 'Polymorph' }, ['Bite', 'Tail'], 2]);
  for (const body of [{ kind: 'rage', slot: 'bonus' }, { kind: 'equipment', mode: 'interact' }, { kind: 'cast', spellId: 'shield', slot: 'action', source: 'slot', level: 1 }, { kind: 'ready', response: 'spell', trigger: 'x' }]) assert.match(s.call('act', body, s.other).error, /w tej postaci nie mówisz/, body.kind);
  // Multiattack: one Bite and one Tail.
  s.act({ kind: 'monster-multiattack' }, s.other);
  const strike = attackId => s.play({ kind: 'attack', slot: 'action', attackId, targetId: s.ids.ogre, roll: 15, attackRange: 'melee' }, {}, s.other);
  strike('monster:1');
  assert.deepEqual([s.raw().pending.attack.sides, s.raw().pending.attack.damageBonus, s.raw().pending.riders], [10, 5, undefined]);
  s.damage({}, undefined, s.other);
  assert.equal(s.call('act', { kind: 'attack', slot: 'action', attackId: 'monster:1', targetId: s.ids.ogre, roll: 15, attackRange: 'melee' }, s.other).status, 409, 'drugi Bite');
  strike('monster:2');
  s.damage({}, undefined, s.other);
  s.act({ kind: 'end-concentration', actorId: s.ids.hero }, s.player);
  const after = s.fighter('friend');
  assert.equal(after.form, null);
  assert.equal(after.tempHp, 0);
  assert.deepEqual(self(after), self(before));
}));

test('Polymorph kończy się wraz z tymczasowymi PW, a nadmiar obrażeń przechodzi na PW', () => on({ hero: wizard(), friend: { classId: 'fighter', level: 5 } }, s => {
  change(s, 'friend', 'black-bear');
  assert.equal(s.fighter('friend').tempHp, 19);
  turnOf(s, 'ogre');
  s.strike('friend', {}, { roll: 19 });
  s.damage({}, sides => sides);
  const hurt = s.fighter('friend');
  assert.deepEqual([hurt.form, hurt.tempHp, hurt.hp, hurt.ac], [null, 0, 59, 15], '20 obrażeń: 19 z puli i 1 z PW');
  assert.equal(s.fighter('hero').concentration, null);
  assert.equal(s.resources('friend').activeEffects.length, 0);
}));

test('Własna większa pula tymczasowych PW zostaje po końcu Polymorph', () => on({ hero: wizard(), friend: { classId: 'fighter', level: 5 } }, s => {
  s.edit((b, of) => { of('friend').tempHp = 25; });
  change(s, 'friend', 'black-bear');
  assert.equal(s.fighter('friend').tempHp, 25, 'pule się nie sumują');
  turnOf(s, 'ogre');
  s.strike('friend', {}, { roll: 19 });
  s.damage({}, sides => sides);
  const left = s.fighter('friend').tempHp;
  assert.ok(left > 0 && left < 19, `zostało ${left}`);
  s.act({ kind: 'end-concentration', actorId: s.ids.hero }, s.player);
  assert.deepEqual([s.fighter('friend').form, s.fighter('friend').tempHp], [null, left]);
}));

test('Polymorph wroga: Skala Wyzwania, rzut obronny i karta wroga ukryta przed graczem', () => on({ hero: wizard(), foe: 'srd521-ogre' }, s => {
  const cast = { kind: 'cast', slot: 'action', spellId: 'polymorph', source: 'slot', level: 4, targetIds: [s.ids.ogre], confirmed: true, willing: false };
  assert.match(s.call('act', { ...cast, effectChoice: 'giant-scorpion' }, s.player).error, /wyższą Skalę Wyzwania/);
  assert.equal(s.resources('hero').spent[4] ?? 0, 0, 'odmowa nic nie kosztuje');
  const before = s.fighter('ogre');
  change(s, 'ogre', 'frog', { willing: false });
  s.play({ kind: 'spell-save', targetId: s.ids.ogre, roll: 2 });
  s.play({ kind: 'spell-defense', targetId: s.ids.ogre, multiplier: 1, conditionImmune: false });
  s.play({ kind: 'spell-effect', rolls: [] }, {}, s.player);
  const frog = s.fighter('ogre');
  assert.equal(frog.form?.name, 'Frog');
  assert.deepEqual([frog.ac, frog.tempHp, frog.hp, frog.monsterStatBlockId], [srdMonster('srd521-frog').ac, 1, before.hp, 'form:frog']);
  const view = s.call('', {}, s.player), seen = view.battle.fighters.find(f => f.id === s.ids.ogre);
  assert.deepEqual([seen.form.name, seen.ac, seen.attacks], ['Frog', undefined, undefined]);
  assert.deepEqual(Object.keys(view.battle.monsterStatBlocks), ['form:frog']);
  s.act({ kind: 'end-concentration', actorId: s.ids.hero }, s.player);
  const after = s.fighter('ogre');
  assert.deepEqual([after.ac, after.monsterStatBlockId, after.tempHp, after.saves], [before.ac, before.monsterStatBlockId, 0, before.saves]);
}));

test('Zgoda wroga na Polymorph i nieznana Skala Wyzwania należą do MG', () => on({ hero: wizard() }, s => {
  const body = { kind: 'cast', slot: 'action', spellId: 'polymorph', source: 'slot', level: 4, targetIds: [s.ids.ogre], effectChoice: 'giant-ape', confirmed: true, willing: true };
  const asked = s.act(body, s.player);
  assert.ok(s.call('', {}, s.gm).battle.flow.questions.some(question => question.kind === 'facts' && /Skala Wyzwania/.test(question.facts.join())));
  s.answer(asked, {}, body);
  assert.equal(s.fighter('ogre').form.name, 'Giant Ape');
}));

test('Przemieniona postać przechodzi między walkami bez odnawiania puli', () => on({ hero: wizard(), friend: { classId: 'fighter', level: 5 } }, s => {
  change(s, 'friend', 'black-bear');
  turnOf(s, 'ogre');
  s.strike('friend', {}, { roll: 19 });
  s.damage({}, () => 1);
  assert.equal(s.fighter('friend').tempHp, 13);
  assert.equal(s.call('end', { discardUnresolved: true }, s.gm).status, 200);
  const card = publicCaster(s.db, 2);
  assert.deepEqual([card.effectiveStats.ac, card.effectiveStats.speed, card.effectiveStats.climbSpeed, card.effectiveStats.size], [11, 30, 30, 'Medium']);
  assert.match(sheet(s, { kind: 'cast-outside-combat', spellId: 'light', confirmed: true }, 2).error, /./);
  const again = s.call('start', { fighters: [{ memberId: 1, initiative: 20 }, { enemyId: 'ogre', initiative: 10 }, { memberId: 2, initiativeRoll: 10 }] }, s.gm);
  assert.equal(again.status, 200, again.error);
  const bear = s.raw().fighters.find(f => f.characterId === 2);
  assert.deepEqual([bear.form.name, bear.tempHp, bear.ac, bear.initiative], ['Black Bear', 13, 11, 11]);
  assert.ok(s.raw().monsterStatBlocks['form:black-bear']);
  s.ids.hero = s.raw().fighters[0].id;
  s.act({ kind: 'end-concentration', actorId: s.ids.hero }, s.player);
  const back = s.raw().fighters.find(f => f.characterId === 2);
  assert.deepEqual([back.form, back.tempHp, back.secondWindMax > 0, back.attacks.length > 0], [null, 0, true, true]);
}));

test('Polymorph na sobie poza walką: pula, karta i zakaz czarów do końca czaru', () => on({ hero: wizard() }, s => {
  s.call('end', { discardUnresolved: true }, s.gm);
  const cast = { kind: 'cast-outside-combat', spellId: 'polymorph', source: 'slot', level: 4, confirmed: true };
  assert.match(sheet(s, { ...cast, effectChoice: 'unicorn' }).error, /Skalę Wyzwania/);
  const done = sheet(s, { ...cast, effectChoice: 'giant-ape' });
  assert.equal(done.status, 200, done.error);
  const stats = () => JSON.parse(s.db.prepare('SELECT data FROM character_statistics WHERE character_id = 1').get().data).values;
  assert.deepEqual([stats().tempHp, stats().hp, done.spellcasting.effectiveStats.ac, done.spellcasting.effectiveStats.climbSpeed], [168, 60, 12, 40]);
  assert.match(sheet(s, { kind: 'cast-outside-combat', spellId: 'shield', source: 'slot', level: 1, confirmed: true }).error, /nie rzucasz czarów/);
  const ended = sheet(s, { kind: 'end-concentration' });
  assert.equal(ended.status, 200, ended.error);
  assert.deepEqual([stats().tempHp, ended.spellcasting.activeEffects.length], [0, 0]);
}));

test('Testy cech w postaci bestii używają jej karty', () => on({ hero: wizard(), friend: { classId: 'rogue', level: 5, values: { dex: 18, wis: 8 } } }, s => {
  const check = skill => { s.play({ kind: 'ability-check', actorId: s.ids.friend, ability: 'dex', skill, roll: 10 }, {}, s.other); return s.raw().lastRoll.total; };
  change(s, 'friend', 'giant-goat');
  const { statBlock } = srdMonster('srd521-giant-goat');
  assert.equal(check('perception'), 10 + statBlock.skills.perception);
  assert.equal(check('stealth'), 10 + Math.floor((statBlock.abilities.dex - 10) / 2));
}));

test('Wild Shape pod Polymorph wraca po końcu czaru', () => on({ hero: wizard(), friend: { classId: 'druid', level: 5, values: { wis: 16 }, traits: { druidForms: ['wolf', 'rat', 'spider', 'riding-horse', 'cat', 'deer'] } } }, s => {
  turnOf(s, 'friend');
  s.play({ kind: 'wild-shape', actorId: s.ids.friend, formId: 'wolf', equipment: 'merge' }, {}, s.other);
  const wolf = s.fighter('friend');
  assert.equal(wolf.wildShape.formId, 'wolf');
  turnOf(s, 'hero');
  change(s, 'friend', 'black-bear');
  assert.deepEqual([s.fighter('friend').wildShape, s.fighter('friend').form.name], [null, 'Black Bear']);
  s.act({ kind: 'end-concentration', actorId: s.ids.hero }, s.player);
  const back = s.fighter('friend');
  assert.deepEqual([back.form, back.wildShape.formId, back.ac, back.attacks.map(a => a.id)], [null, 'wolf', wolf.ac, wolf.attacks.map(a => a.id)]);
}));

const ranger = (more = {}) => ({ classId: 'druid', level: 9, values: { wis: 18 }, spells: ['summon-beast', 'moonbeam'], ...more });
const summon = (s, form, level) => { s.play({ kind: 'cast', slot: 'action', spellId: 'summon-beast', source: 'slot', level, form }, {}, s.player); const f = s.raw().fighters.find(f => f.summon?.kind === 'spirit'); s.ids.spirit = f?.id; return f; };
test('Summon Beast: liczby ducha wynikają ze środowiska i kręgu', () => {
  for (const [form, level, hp, ac, attacks, moves] of [['air', 2, 20, 13, 1, [60, 0, 0]], ['land', 3, 35, 14, 1, [0, 30, 0]], ['water', 5, 45, 16, 2, [0, 0, 30]]]) on({ hero: ranger() }, s => {
    const f = summon(s, form, level);
    assert.deepEqual([f.hp, f.maxHp, f.ac, f.maxAttacks, f.speed, [f.flySpeed, f.climbSpeed, f.swimSpeed], f.size, f.creatureType, f.darkvision], [hp, hp, ac, attacks, 30, moves, 'Small', 'Beast', 60]);
    const card = s.raw().monsterStatBlocks[f.monsterStatBlockId];
    assert.deepEqual(card.actions[0].damage, [{ dice_count: 1, dice_type: 8, modifier: 4 + level, damage_type: 'piercing' }]);
    assert.equal(card.actions[0].attack.bonus, publicCaster(s.db, 1).spells.find(spell => spell.id === 'summon-beast').attack);
    assert.deepEqual(card.traits.slice(1).map(trait => trait.name), { air: ['Flyby'], land: ['Pack Tactics'], water: ['Pack Tactics', 'Water Breathing'] }[form]);
  });
});

test('Summon Beast: duch działa po turze właściciela i znika przy 0 PW albo po końcu czaru', () => on({ hero: ranger() }, s => {
  summon(s, 'land', 4);
  const b = s.raw();
  assert.equal(b.fighters.findIndex(f => f.id === s.ids.spirit), b.fighters.findIndex(f => f.id === s.ids.hero) + 1);
  assert.match(s.call('act', { kind: 'cast', slot: 'action', spellId: 'summon-beast', source: 'slot', level: 1, form: 'land' }, s.player).error, /./);
  s.call('next', {}, s.player);
  assert.equal(s.raw().fighters[s.raw().turn].id, s.ids.spirit);
  for (let i = 0; i < 2; i++) { s.play({ kind: 'attack', slot: 'action', attackId: 'monster:0', targetId: s.ids.ogre, roll: 15 }, {}, s.player); assert.equal(s.raw().pending.attack.damageBonus, 8); s.damage({}, undefined, s.player); }
  assert.equal(s.fighter('spirit').attacksLeft, 0);
  s.edit((battle, of) => { of('spirit').hp = 0; });
  s.call('next', {}, s.player);
  assert.equal(s.fighter('spirit'), undefined);
  assert.deepEqual(publicCaster(s.db, 1).companions, []);
}));

test('Summon Beast: nowa koncentracja odsyła ducha, a za niski krąg podany przez MG jest odrzucany', () => on({ hero: ranger() }, s => {
  summon(s, 'air', 2);
  s.act({ kind: 'end-concentration', actorId: s.ids.hero }, s.player);
  assert.equal(s.fighter('spirit'), undefined);
  assert.match(s.call('act', { kind: 'companion-call', ownerId: s.ids.hero, via: 'summon-beast', form: 'air', level: 1 }).error, /co najmniej 2. kręgu/);
  s.act({ kind: 'companion-call', ownerId: s.ids.hero, via: 'summon-beast', form: 'air', level: 3, name: 'Sokół' });
  assert.equal(s.raw().fighters.find(f => f.name === 'Sokół').hp, 25);
}));

test('Moonbeam przywraca własną postać istocie pod Polymorph', () => on({ hero: ranger({ spells: ['moonbeam'] }), friend: { classId: 'fighter', level: 5 } }, s => {
  s.edit((b, of) => { const f = of('friend'); f.tempHp = 19; });
  const effect = { id: 'e1', castingId: 'c1', spellId: 'polymorph', name: 'Polymorph', sourceCharacterId: 2, sourceFighterId: s.ids.friend, concentrationKey: null, endRound: null, remainingSeconds: null, createdAt: 1, modifiers: { form: 'black-bear' } };
  s.set('friend', state => { state.activeEffects = [effect]; });
  s.play({ kind: 'cast', slot: 'action', spellId: 'moonbeam', source: 'slot', level: 2, targetIds: [s.ids.friend], confirmed: true }, {}, s.player);
  assert.equal(s.fighter('friend').form.name, 'Black Bear');
  const resolve = (body, user) => s.play(body, {}, user);
  resolve({ kind: 'spell-save', targetId: s.ids.friend, roll: 2 }, s.other);
  resolve({ kind: 'spell-defense', targetId: s.ids.friend, multiplier: 1 }, s.gm);
  resolve({ kind: 'spell-effect', rolls: [3, 3] }, s.raw().fighters.find(f => f.id === s.raw().pending.actorId).characterId === 1 ? s.player : s.gm);
  assert.equal(s.fighter('friend').form, null);
}));

test('Czar na typ istoty pyta MG, gdy aplikacja nie zna typu celu', () => on({ hero: { classId: 'druid', level: 9, values: { wis: 18 }, spells: ['dominate-beast'] } }, s => {
  const body = { kind: 'cast', slot: 'action', spellId: 'dominate-beast', source: 'slot', level: 4, targetIds: [s.ids.ogre], confirmed: true };
  s.act(body, s.player);
  const { questions } = s.call('', {}, s.gm).battle.flow;
  assert.ok(questions.some(question => question.kind === 'facts' && /Beast/.test(question.facts.join())));
}));
