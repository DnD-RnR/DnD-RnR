import assert from 'node:assert/strict';
import test from 'node:test';
import { scene } from './test-fixtures/scene.mjs';

// A flight that ends in the air: the GM hears about it, unless something else still
// gives a Fly Speed.
function on(options, work) { const s = scene(options); try { return work(s); } finally { s.db.close(); } }
const druid = (more = {}) => ({ classId: 'druid', level: 9, values: { wis: 16 }, traits: { druidForms: ['eagle', 'rat', 'spider', 'wolf', 'cat', 'deer', 'riding-horse', 'giant-bat'] }, ...more });
const wizard = { classId: 'wizard', level: 9, values: { int: 18 }, spells: ['polymorph', 'fly'] };
const turnOf = (s, who) => s.edit((b, of) => { b.turn = b.fighters.indexOf(of(who)); for (const f of b.fighters) Object.assign(f, { action: '', bonus: '', spellTurnEnded: null }); b.slotCasters = []; });
const shape = (s, formId) => { turnOf(s, 'hero'); s.play({ kind: 'wild-shape', formId, equipment: 'merge' }, {}, s.player); };
const up = (s, who = 'hero') => s.act({ kind: 'flight-state', actorId: s.ids[who], aloft: true });
const review = (s, who = 'hero') => Boolean(s.fighter(who).flightNeedsReview);
const flying = (s, on = true) => { s.set('hero', state => { state.activeEffects = on ? [{ id: 'fly1', castingId: 'c1', spellId: 'fly', name: 'Fly', sourceCharacterId: 2, concentrationKey: null, endRound: null, remainingSeconds: null, createdAt: 1, modifiers: { flySpeed: 60, hover: true } }] : []; }); s.act({ kind: 'condition', actorId: s.ids.ogre, condition: 'prone', enabled: on }); };
const end = s => { turnOf(s, 'hero'); s.play({ kind: 'wild-shape-end' }, {}, s.player); };

const endings = {
  'koniec przemiany przez gracza': end,
  'upływ czasu Wild Shape': s => { s.edit((b, of) => { of('hero').wildShape.expiresAt = 1; }); s.act({ kind: 'condition', actorId: s.ids.ogre, condition: 'prone', enabled: true }); },
  'zmiana na formę bez lotu': s => shape(s, 'wolf'),
  'Incapacitated': s => s.act({ kind: 'condition', actorId: s.ids.hero, condition: 'incapacitated', enabled: true }),
  '0 PW': s => s.play({ kind: 'resolve', targetId: s.ids.hero, effect: 'damage', amount: 200, damageType: 'ogień', note: 'Ogień' }),
};
for (const [name, work] of Object.entries(endings)) test(`${name}: MG dostaje powiadomienie o utracie lotu`, () => on({ hero: druid() }, s => {
  shape(s, 'eagle'); up(s);
  assert.equal(review(s), false);
  work(s);
  assert.equal(review(s), true);
  assert.equal(s.call('', {}, s.gm).battle.fighters.find(f => f.id === s.ids.hero).flightNeedsReview, true);
  s.act({ kind: 'flight-state', actorId: s.ids.hero, aloft: false });
  assert.equal(review(s), false);
}));

test('Na ziemi, w formie bez lotu i przy zmianie na inną latającą nie ma powiadomienia', () => {
  on({ hero: druid() }, s => { shape(s, 'eagle'); end(s); assert.equal(review(s), false); });
  on({ hero: druid() }, s => { shape(s, 'wolf'); end(s); assert.equal(review(s), false); });
  on({ hero: druid() }, s => { shape(s, 'eagle'); up(s); shape(s, 'giant-bat'); assert.equal(review(s), false); });
});
test('Czar Fly podtrzymuje lot po Wild Shape, a jego późniejszy koniec już nie', () => on({ hero: druid() }, s => {
  flying(s); shape(s, 'eagle'); up(s); end(s);
  assert.equal(review(s), false);
  flying(s, false);
  assert.equal(review(s), true);
}));
test('Koniec Fly w latającej formie niczego nie zgłasza', () => on({ hero: druid() }, s => {
  flying(s); shape(s, 'eagle'); up(s); flying(s, false);
  assert.equal(review(s), false);
}));
test('Skrzydła gatunku podtrzymują lot po Wild Shape', () => on({ hero: druid({ species: 'Smokowiec (Dragonborn)', traits: { ...druid().traits, dragonbornAncestry: ['fire'] } }) }, s => {
  turnOf(s, 'hero');
  s.play({ kind: 'species-flight', slot: 'bonus' }, {}, s.player);
  shape(s, 'eagle'); up(s); end(s);
  assert.equal(review(s), false);
}));
test('Wild Shape zakończony pod Polymorph nie zgłasza lotu, którego i tak nie było', () => on({ hero: wizard, friend: druid() }, s => {
  const cast = effectChoice => { turnOf(s, 'hero'); s.play({ kind: 'cast', slot: 'action', spellId: 'polymorph', source: 'slot', level: 4, targetIds: [s.ids.friend], effectChoice, confirmed: true, willing: true }, {}, s.player); };
  turnOf(s, 'friend'); s.play({ kind: 'wild-shape', formId: 'eagle', equipment: 'merge' }, {}, s.other); up(s, 'friend');
  cast('black-bear');
  assert.equal(review(s, 'friend'), true, 'niedźwiedź nie lata');
  s.act({ kind: 'flight-state', actorId: s.ids.friend, aloft: false });
  s.edit((b, of) => { of('friend').form.original.wildShape.expiresAt = 1; });
  s.act({ kind: 'condition', actorId: s.ids.ogre, condition: 'prone', enabled: true });
  assert.deepEqual([s.fighter('friend').form.original.wildShape, review(s, 'friend')], [null, false]);
}));

// Wings last for minutes, so they often end between two actions. What the first
// action after that finds is already without them.
const ally = { classId: 'fighter', level: 5 };
const wings = {
  Dragonborn: { hero: { ...ally, species: 'Smokowiec (Dragonborn)', traits: { dragonbornAncestry: ['fire'] } }, effect: 'flight', open: { kind: 'species-flight', slot: 'bonus' } },
  Aasimar: { hero: { ...ally, species: 'Aasimar', traits: { aasimarSize: ['medium'] } }, effect: 'revelation', open: { kind: 'species-revelation', form: 'wings' } },
};
const nextActions = {
  'działanie MG': s => s.act({ kind: 'condition', actorId: s.ids.ogre, condition: 'prone', enabled: true }),
  'działanie gracza': s => s.play({ kind: 'dodge', slot: 'action' }, {}, s.player),
  'koniec tury': s => assert.equal(s.call('next', {}, s.gm).status, 200),
};
const left = (s, effect) => Boolean(s.fighter('hero').speciesEffects?.[effect]);
for (const [species, { hero, effect, open }] of Object.entries(wings)) {
  const spread = work => on({ hero }, s => { turnOf(s, 'hero'); s.play(open, {}, s.player); work(s); });
  const expire = s => s.edit((b, of) => { of('hero').speciesEffects[effect].expiresAt = 1; });
  for (const [name, act] of Object.entries(nextActions)) test(`${species}: skrzydła wygasły między działaniami, a następne to ${name}`, () => spread(s => {
    up(s); act(s);
    assert.deepEqual([left(s, effect), review(s)], [true, false], 'skrzydła działają');
    turnOf(s, 'hero'); expire(s); act(s);
    assert.deepEqual([left(s, effect), review(s)], [false, true]);
    assert.equal(s.call('', {}, s.gm).battle.fighters.find(f => f.id === s.ids.hero).flightNeedsReview, true);
    s.act({ kind: 'flight-state', actorId: s.ids.hero, aloft: false });
    turnOf(s, 'hero'); act(s);
    assert.equal(review(s), false, 'po lądowaniu powiadomienie nie wraca');
  }));
  test(`${species}: skrzydła kończą się z upływem rund`, () => spread(s => {
    up(s);
    s.edit((b, of) => { of('hero').speciesEffects[effect].endRound = b.round + 1; });
    for (let turn = 0; turn < 2; turn++) { nextActions['koniec tury'](s); assert.equal(review(s), false); }
    nextActions['koniec tury'](s);
    assert.deepEqual([left(s, effect), review(s)], [false, true]);
  }));
  test(`${species}: odrzucone działanie nie gubi powiadomienia`, () => spread(s => {
    up(s); expire(s);
    assert.equal(s.call('act', { kind: 'dodge', slot: 'action' }, s.other).status >= 400, true);
    nextActions['działanie MG'](s);
    assert.equal(review(s), true);
  }));
  test(`${species}: na ziemi albo z czarem Fly wygasłe skrzydła niczego nie zgłaszają`, () => {
    spread(s => { expire(s); nextActions['działanie MG'](s); assert.deepEqual([left(s, effect), review(s)], [false, false]); });
    spread(s => {
      flying(s); up(s); expire(s); nextActions['działanie MG'](s);
      assert.deepEqual([left(s, effect), review(s)], [false, false]);
      flying(s, false);
      assert.equal(review(s), true, 'Fly było ostatnim źródłem lotu');
    });
  });
}
