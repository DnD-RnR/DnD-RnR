import assert from 'node:assert/strict';
import test from 'node:test';
import { hasCondition, isHiding } from '../shared/conditions.mjs';
import { scene } from './test-fixtures/scene.mjs';

function on(options, work) { const s = scene(options); try { return work(s); } finally { s.db.close(); } }
const check = roll => ({ forms: { check: () => ({ action: { roll, roll2: roll, bonus: 0 } }) } });
const hide = (s, roll, extra = {}, user = s.player) => s.play({ kind: 'hide', slot: 'action', ...extra }, check(roll), user);
const rogue = (level = 2) => ({ classId: 'rogue', level, values: { dex: 16, wis: 12 } });

test('Hide: DC 15, the Invisible condition and the total that an enemy has to beat', () => on({ hero: rogue() }, s => {
  const { asked } = hide(s, 19), question = asked.find(q => q.kind === 'check');
  assert.deepEqual([question.skill, question.dc], ['stealth', 15]);
  const hero = s.fighter('hero');
  assert.ok(isHiding(hero) && hasCondition(hero, 'invisible'));
  assert.equal(hero.hideDC, 19 + question.bonus);
  assert.equal(hero.action, 'Ukrycie');
  const shown = s.call('act', { kind: 'reaction-settings', actorId: s.ids.hero, always: false, muted: [], chosen: [] }, s.player).battle.fighters.find(f => f.id === s.ids.hero);
  assert.equal(shown.hidden, undefined, 'the card of the character stays complete');
}));
test('a failed Hide costs the action and hides nobody', () => on({ hero: rogue() }, s => {
  hide(s, 2); assert.ok(!isHiding(s.fighter('hero'))); assert.equal(s.fighter('hero').action, 'Ukrycie');
  assert.equal(s.call('act', { kind: 'hide', slot: 'action' }, s.player).status, 409);
}));
test('only the GM says whether there is a place to hide, whatever the request of the player claims', () => {
  for (const extra of [{}, { confirmed: true }, { confirmed: true, slot: 'bonus' }]) on({ hero: rogue() }, s => {
    const sent = s.act({ kind: 'hide', slot: 'action', ...extra }, s.player), { flow } = sent.battle, [question] = s.call('', {}, s.gm).battle.flow.questions;
    assert.equal(question.kind, 'facts'); assert.equal(question.to ?? null, null, 'the question goes to the GM');
    assert.match(question.facts[0], /przesłonięte/);
    assert.equal(s.call('act', { kind: 'flow-answer', flowId: flow.id, key: question.key, yes: true }, s.player).status, 409, 'the player cannot answer it');
    assert.equal(s.call('act', { kind: 'flow-answer', flowId: flow.id, key: question.key, yes: true }, s.other).status, 409);
    assert.ok(!isHiding(s.fighter('hero')) && !s.fighter('hero').action && !s.fighter('hero').bonus, 'nothing happens before the answer');
    s.act({ kind: 'flow-answer', flowId: flow.id, key: question.key, yes: false });
    const hero = s.fighter('hero');
    assert.ok(!s.raw().flow && !hero.action && !hero.bonus && !isHiding(hero), 'a refusal costs nothing');
    assert.ok(s.call('', {}, s.gm).battle.log.some(line => /nie można się teraz ukryć/.test(line)));
    hide(s, 19); assert.ok(isHiding(s.fighter('hero')), 'and the next try asks again');
  });
});
test('the GM who hides a monster has already decided', () => on({ first: 'ogre' }, s => {
  const { asked } = hide(s, 16, {}, s.gm);
  assert.deepEqual(asked.map(question => question.kind), ['check']);
}));
test('a Halfling hides in the same way, with a word about Naturally Stealthy; the old request with a ready total is refused', () => on({ hero: { ...rogue(), species: 'Niziołek (Halfling)' } }, s => {
  assert.equal(s.call('act', { kind: 'species-hide', actorId: s.ids.hero, total: 30, confirmed: true }, s.player).status, 409);
  const { asked } = hide(s, 19);
  assert.match(asked[0].facts[0], /Naturally Stealthy/);
}));
test('the extra action of Haste asks the GM too', () => on({ hero: rogue() }, s => {
  s.set('hero', state => { state.activeEffects = [{ id: 'haste', castingId: 'c', spellId: 'haste', name: 'Haste', sourceCharacterId: 1, sourceFighterId: s.ids.hero, concentrationKey: null, endRound: null, remainingSeconds: null, createdAt: 1, modifiers: { haste: true } }]; });
  const { asked } = hide(s, 19, { useHaste: true, hasteAction: 'hide', confirmed: true });
  assert.equal(asked[0].kind, 'facts');
}));
test('Cunning Action: Dash, Disengage and Hide as a Bonus Action, only for a Rogue of level 2', () => {
  for (const kind of ['dash', 'disengage', 'hide']) on({ hero: rogue() }, s => {
    s.play({ kind, slot: 'bonus' }, check(19), s.player);
    assert.equal(s.fighter('hero').action, ''); assert.ok(s.fighter('hero').bonus);
  });
  on({ hero: rogue(1) }, s => { hide(s, 19, { slot: 'bonus' }); assert.equal(s.fighter('hero').bonus, ''); assert.equal(s.fighter('hero').action, 'Ukrycie'); });
});
test('an attack ends the hiding after giving Advantage', () => on({ hero: rogue() }, s => {
  hide(s, 19, { slot: 'bonus' });
  s.play({ kind: 'attack', slot: 'action', attackId: 'unarmed', targetId: s.ids.ogre, roll: 3, roll2: 4, attackRange: 'melee' }, {}, s.player);
  assert.ok(!isHiding(s.fighter('hero')));
}));
test('a monster hides; a character who searches does not learn the DC and finds it with a high enough total', () => on({ hero: { classId: 'fighter', level: 2, values: { wis: 14 } }, first: 'ogre' }, s => {
  hide(s, 16, {}, s.gm);
  assert.equal(s.fighter('ogre').hideDC, 16);
  s.answer(s.call('next', {}, s.gm));
  const search = (roll, plan = {}) => s.play({ kind: 'search', slot: 'action', skill: 'perception', targetId: s.ids.ogre }, { ...check(roll), ...plan }, s.player);
  const sent = s.act({ kind: 'search', slot: 'action', skill: 'perception', targetId: s.ids.ogre }, s.player);
  assert.equal(sent.battle.flow.questions[0].dc, null, 'the DC stays with the GM');
  s.answer(sent, check(3));
  assert.ok(isHiding(s.fighter('ogre')));
  assert.ok(s.call('act', { kind: 'tactical-mind', actorId: s.ids.hero, roll: 10 }, s.player).status === 200);
  assert.ok(isHiding(s.fighter('ogre')), '3 + 2 + 10 is not enough');
  s.edit((b, of) => { of('hero').action = ''; });
  search(18);
  assert.ok(!isHiding(s.fighter('ogre')));
}));
test('Tactical Mind that turns a failed Hide into a success hides the character', () => on({ hero: { classId: 'fighter', level: 2, values: { dex: 14 } } }, s => {
  hide(s, 8);
  const before = s.fighter('hero').secondWindUses;
  s.act({ kind: 'tactical-mind', actorId: s.ids.hero, roll: 9 }, s.player);
  assert.ok(isHiding(s.fighter('hero')));
  assert.equal(s.fighter('hero').secondWindUses, before - 1);
  assert.equal(s.resources('hero').secondWindUses, before - 1);
}));
test('a search of another kind has no DC: the GM reads the total', () => on({ hero: rogue() }, s => {
  const { asked } = s.play({ kind: 'search', slot: 'action', skill: 'survival' }, check(12), s.player);
  assert.equal(asked[0].dc, null);
  assert.ok(s.call('', {}, s.gm).battle.log.some(line => /Szukanie \(Search\), wynik \d+\.$/.test(line)));
  assert.equal(s.call('act', { kind: 'search', slot: 'action', skill: 'arcana' }, s.player).status, 409);
}));
test('the player and the GM may end the hiding, another player may not', () => on({ hero: rogue() }, s => {
  for (const user of [s.player, s.gm]) { s.edit((b, of) => { of('hero').action = ''; }); hide(s, 19); assert.equal(s.call('act', { kind: 'hide-end', actorId: s.ids.hero }, s.other).status, 409); s.act({ kind: 'hide-end', actorId: s.ids.hero }, user); assert.ok(!isHiding(s.fighter('hero'))); }
}));
test('armor that hinders Stealth gives Disadvantage', () => on({ hero: { classId: 'fighter', level: 2, values: { dex: 14 } } }, s => {
  s.edit((b, of) => { of('hero').stealthDisadvantage = true; });
  const { asked } = hide(s, 12);
  assert.equal(asked.find(question => question.kind === 'check').disadvantage, true);
}));
