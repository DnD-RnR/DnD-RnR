import assert from 'node:assert/strict';
import test from 'node:test';
import { initiativeMode } from './battle/initiative.mjs';
import { scene } from './test-fixtures/scene.mjs';

// One field in the description of a spell is enough to change a d20 test.
function on(options, work) { const s = scene(options); try { return work(s); } finally { s.db.close(); } }
const caster = (classId, cantrips, prepared, extra = {}) => ({ classId, level: 5, values: { wis: 16, int: 16, cha: 16, dex: 14 }, spells: prepared, selections: { cantrips }, ...extra });
const cast = (s, spellId, level, targets, more = {}, user = s.player, plan = {}) => s.play({ kind: 'cast', slot: 'action', spellId, source: level ? 'slot' : 'cantrip', level, targetIds: targets.map(id => s.ids[id]), confirmed: true, willing: true, ...more }, plan, user);
const check = (s, who, skill, dice, plan = {}, user = who === 'hero' ? s.player : s.other, more = {}) => s.play({ kind: 'ability-check', actorId: s.ids[who], ability: 'dex', skill, ...dice, ...more }, plan, user);

test('Guidance dodaje k4 tylko do testów wybranej umiejętności', () => on({ hero: caster('cleric', ['guidance'], []) }, s => {
  assert.equal(s.call('act', { kind: 'cast', slot: 'action', spellId: 'guidance', source: 'cantrip', level: 0, targetIds: [s.ids.friend], willing: true, effectChoice: 'flying' }, s.player).status, 409);
  cast(s, 'guidance', 0, ['friend'], { effectChoice: 'stealth' });
  assert.equal(s.fighter('friend').timedEffects[0].modifiers.skill, 'stealth');
  const base = check(s, 'friend', 'perception', { roll: 10 });
  assert.equal(base.asked.length, 0);
  const before = s.raw().lastRoll.total;
  const guided = check(s, 'friend', 'stealth', { rollLater: true }, { dice: question => /Guidance/.test(question.title) ? [3] : null, forms: { roll: question => { assert.equal(question.bonus, 3); return { action: { roll: 10 } }; } } });
  assert.ok(guided.asked.some(question => /Guidance/.test(question.title)));
  assert.ok(Number.isInteger(before) && s.raw().lastRoll.total >= 13);
}));

test('Guidance: kości testu rzuconego zbyt wcześnie nie liczą się przed k4', () => on({ hero: caster('cleric', ['guidance'], []) }, s => {
  cast(s, 'guidance', 0, ['hero'], { effectChoice: 'stealth' });
  assert.ok(s.call('', {}, s.player).battle.rollsLater[s.ids.hero].includes('check'));
  const result = check(s, 'hero', 'stealth', { roll: 20 }, { dice: () => [1], forms: { roll: () => ({ action: { roll: 2 } }) } });
  assert.ok(result.asked.some(question => question.kind === 'roll'));
}));

test('Enhance Ability: inna cecha dla każdego celu i ułatwienie tylko w jej testach', () => on({ hero: caster('druid', [], ['enhance-ability']) }, s => {
  cast(s, 'enhance-ability', 3, ['hero', 'friend'], { effectChoice: 'wis', effectChoices: { [s.ids.friend]: 'dex' } });
  assert.equal(s.fighter('hero').timedEffects[0].modifiers.checkAdvantage, 'wis');
  assert.equal(s.fighter('friend').timedEffects[0].modifiers.checkAdvantage, 'dex');
  check(s, 'friend', 'acrobatics', { roll: 5, roll2: 15 });
  const high = s.raw().lastRoll.total;
  check(s, 'friend', 'perception', { roll: 5, roll2: 15 });
  assert.ok(high >= 15 && s.raw().lastRoll.total < 15);
}));

test('Pass without Trace dodaje 10 do Skradania się rzucającemu i wybranym', () => on({ hero: caster('druid', [], ['pass-without-trace']) }, s => {
  check(s, 'friend', 'stealth', { roll: 5 });
  const before = s.raw().lastRoll.total;
  cast(s, 'pass-without-trace', 2, ['friend']);
  assert.ok(s.fighter('hero').timedEffects.length === 1);
  check(s, 'friend', 'stealth', { roll: 5 });
  assert.equal(s.raw().lastRoll.total, before + 10);
}));

test('Faerie Fire: ułatwienie ataków przeciw celowi i koniec korzyści z niewidzialności', () => on({ hero: caster('bard', [], ['faerie-fire']) }, s => {
  s.edit((b, of) => { of('ogre').manualConditions = ['invisible']; });
  cast(s, 'faerie-fire', 1, ['ogre']);
  assert.equal(s.call('act', { kind: 'spell-save', targetId: s.ids.ogre, roll: 1 }, s.gm).status, 200);
  s.play({ kind: 'spell-defense', targetId: s.ids.ogre, multiplier: 1, conditionImmune: false });
  if (s.raw().pending) s.play({ kind: 'spell-effect', rolls: [] }, {}, s.player);
  assert.equal(s.fighter('ogre').timedEffects[0].spellId, 'faerie-fire');
  s.edit((b, of) => { of('hero').action = ''; });
  const seen = s.call('', {}, s.player).battle;
  assert.deepEqual(seen.attackHints[s.ids.ogre], { advantage: true, disadvantage: false });
  assert.ok(!seen.fighters.find(f => f.id === s.ids.ogre).visibleConditions?.includes('invisible'));
  assert.equal(s.call('act', { kind: 'attack', slot: 'action', attackId: 'unarmed', targetId: s.ids.ogre, roll: 2 }, s.player).status, 409);
  s.play({ kind: 'attack', slot: 'action', attackId: 'unarmed', targetId: s.ids.ogre, roll: 2, roll2: 19 }, {}, s.player);
  assert.equal(s.raw().pending?.kind, 'damage');
}));

const blurred = (s, extra = () => {}) => { cast(s, 'blur', 2, []); extra(); assert.equal(s.call('next', {}, s.gm).status, 200); };
test('Blur: utrudnienie ataków przeciw rzucającemu', () => on({ hero: caster('wizard', [], ['blur']) }, s => {
  blurred(s);
  assert.deepEqual(s.call('', {}, s.gm).battle.attackHints[s.ids.hero], { advantage: false, disadvantage: true });
  s.strike('hero', {}, { roll: 19, extra: { roll2: 1 } });
  assert.notEqual(s.raw().pending?.kind, 'damage');
}));

test('Blur nie działa na ślepowidzenie: wręcz bez pytań, z daleka po potwierdzeniu odległości przez MG', () => {
  const dragon = { hero: caster('wizard', [], ['blur']), foe: 'srd521-giant-bat' };
  on(dragon, s => {
    blurred(s);
    assert.equal(s.fighter('ogre').keenSight, 120);
    assert.ok(!s.call('', {}, s.player).battle.fighters.find(f => f.id === s.ids.ogre).keenSight, 'gracz nie widzi zmysłów potwora');
    const { asked } = s.strike('hero', {}, { roll: 19, extra: { roll2: 1 } });
    assert.equal(asked.length, 0);
    assert.equal(s.raw().pending.kind, 'damage');
  });
  on(dragon, s => {
    blurred(s);
    const { asked } = s.strike('hero', { facts: false, forms: { roll: () => ({ action: { roll: 19, roll2: 1 } }) } }, { roll: 19, ranged: true, extra: { roll2: 1 } });
    assert.ok(asked.some(question => question.kind === 'facts'));
    assert.notEqual(s.raw().pending?.kind, 'damage');
  });
});

test('Bless liczy się także w rzucie przeciw śmierci', () => on({ hero: { level: 5 }, friend: caster('cleric', [], ['bless']), first: 'friend' }, s => {
  cast(s, 'bless', 1, ['hero'], {}, s.other);
  s.edit((b, of) => { of('hero').hp = 0; b.turn = b.fighters.indexOf(of('hero')); });
  assert.match(s.call('act', { kind: 'death', roll: 8 }, s.player).error, /Bless/);
  s.act({ kind: 'death', roll: 8, blessRoll: 2 }, s.player);
  assert.equal(s.fighter('hero').deathSuccesses, 1);
}));

test('Inicjatywa: dwie kości przy ułatwieniu i utrudnieniu, które się znoszą', () => {
  const effect = (id, modifiers) => ({ id, spellId: id, createdAt: 1, modifiers });
  assert.equal(initiativeMode({ hp: 5 }), null);
  assert.equal(initiativeMode({ hp: 5, timedEffects: [effect('enhance-ability', { checkAdvantage: 'dex' })] }), 'advantage');
  assert.equal(initiativeMode({ hp: 5, timedEffects: [effect('enhance-ability', { checkAdvantage: 'str' })] }), null);
  assert.equal(initiativeMode({ hp: 5, manualConditions: ['invisible'] }), 'advantage');
  assert.equal(initiativeMode({ hp: 5, manualConditions: ['poisoned'] }), 'disadvantage');
  assert.equal(initiativeMode({ hp: 5, manualConditions: ['poisoned', 'invisible'] }), null);
});
