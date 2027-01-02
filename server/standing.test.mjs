import assert from 'node:assert/strict';
import test from 'node:test';
import { scene } from './test-fixtures/scene.mjs';

// The Wolf and the Lion go with the Barbarian, Nature's Sanctuary stays where it is.
// The GM names those inside once, and again only after a change that matters.
function on(options, work) { const s = scene(options); try { return work(s); } finally { s.db.close(); } }
const wildHeart = (level = 14) => ({ classId: 'barbarian', subclass: 'Path of the Wild Heart', level, values: { str: 16, con: 14 }, weapons: ['greatsword'] });
const druid = { classId: 'druid', level: 14, subclass: 'Circle of the Land', values: { wis: 16 } };
const turnOf = (s, who) => s.edit((b, of) => { b.turn = b.fighters.indexOf(of(who)); for (const f of b.fighters) Object.assign(f, { action: '', bonus: '', moved: 0 }); });
const ruling = (s, id, user = s.gm) => s.call('', {}, user).abilities?.[s.ids.hero]?.find(entry => entry.id === id);
const due = (s, id) => ruling(s, id)?.due ?? '';
const name = (s, who) => s.fighter(who).name;
const step = (s, who, user) => { turnOf(s, who); s.play({ kind: 'move', feet: 5, mode: 'walk' }, {}, user ?? s.gm); };
const moved = (s, who, source) => s.act({ kind: 'event-report', event: 'moved', moverIds: [s.ids[who]], source });
const names = (s, id, ...who) => s.act({ kind: id, actorId: s.ids.hero, targetIds: who.map(key => s.ids[key]), confirmed: true });

const auras = { 'wolf-aura': 'wolfTargets', 'barb-lion-targets': 'lionTargets' };
const raging = (work, options = {}) => on({ hero: wildHeart(), foes: 2, ...options }, s => {
  s.act({ kind: 'rage', feet: 0, animal: 'wolf', power: 'lion' }, s.player);
  s.edit((b, of) => { of('ogre').name = 'Ogr A'; of('ogre2').name = 'Ogr B'; });
  work(s);
});
const near = (s, list) => s.fighter('hero').rage[list].map(id => Object.keys(s.ids).find(who => s.ids[who] === id)).sort();

for (const [id, list] of Object.entries(auras)) {
  test(`${id}: ruch wroga unieważnia tylko tego wroga`, () => raging(s => {
    names(s, id, 'ogre', 'ogre2');
    assert.equal(due(s, id), '');
    step(s, 'ogre');
    assert.deepEqual(near(s, list), ['ogre2']);
    assert.ok(due(s, id).includes('Ogr A') && !due(s, id).includes('Ogr B'), due(s, id));
    names(s, id, 'ogre', 'ogre2');
    assert.deepEqual([near(s, list), due(s, id)], [['ogre', 'ogre2'], '']);
  }));
  test(`${id}: ruch barbarzyńcy unieważnia wszystkich`, () => raging(s => {
    names(s, id, 'ogre');
    step(s, 'hero', s.player);
    assert.deepEqual(near(s, list), []);
    assert.match(due(s, id), /Ogr A, Ogr B/, 'także wróg, który stał poza zasięgiem, może teraz stać obok');
  }));
  test(`${id}: teleportacja i wymuszony ruch działają jak ruch`, () => {
    for (const source of ['forced', 'teleport', 'own']) for (const who of ['ogre', 'hero']) raging(s => {
      names(s, id, 'ogre');
      moved(s, who, source);
      assert.deepEqual(near(s, list), [], `${source} ${who}`);
      assert.match(due(s, id), /Ogr A/);
    });
  });
  test(`${id}: to, co nie zmienia miejsca, o nic nie pyta`, () => raging(s => {
    names(s, id, 'ogre');
    s.act({ kind: 'condition', actorId: s.ids.ogre, condition: 'prone', enabled: true });
    s.play({ kind: 'resolve', targetId: s.ids.ogre, effect: 'damage', amount: 3, damageType: 'ogień', note: 'Ogień' });
    for (let i = 0; i < 4; i++) assert.equal(s.call('next', {}, s.gm).status, 200);
    step(s, 'friend', s.other);
    assert.deepEqual([near(s, list), due(s, id)], [['ogre'], '']);
  }));
  test(`${id}: lista zapisana przez wcześniejszą wersję działa do pierwszego ruchu`, () => raging(s => {
    s.edit((b, of) => { of('hero').rage[list] = [s.ids.ogre]; });
    s.act({ kind: 'condition', actorId: s.ids.ogre2, condition: 'prone', enabled: true });
    assert.deepEqual(near(s, list), ['ogre']);
    step(s, 'ogre');
    assert.deepEqual(near(s, list), []);
    assert.match(due(s, id), /Ogr A/);
  }));
  test(`${id}: gracz nie wskazuje sam`, () => raging(s => {
    assert.equal(ruling(s, id, s.player), undefined);
    assert.equal(s.call('act', { kind: id, actorId: s.ids.hero, targetIds: [s.ids.ogre], confirmed: true }, s.player).status, 409);
  }));
}

test('Ułatwienie Wilka znika z ataku sojusznika razem z pewnością, gdzie stoi wróg', () => raging(s => {
  names(s, 'wolf-aura', 'ogre');
  turnOf(s, 'friend');
  const attack = { kind: 'attack', slot: 'action', attackId: 'unarmed', targetId: s.ids.ogre, roll: 2, attackRange: 'melee' };
  assert.match(s.call('act', attack, s.other).error, /k20|kości|rzut/);
  moved(s, 'ogre', 'forced');
  const rolled = s.call('act', attack, s.other);
  assert.equal(rolled.status, 200, rolled.error);
}));

const sanctuary = work => on({ hero: druid }, s => {
  const stats = JSON.parse(s.db.prepare('SELECT data FROM character_statistics WHERE character_id = 1').get().data);
  stats.spells.choices = { ...stats.spells.choices, land: 'polar' };
  s.db.prepare('UPDATE character_statistics SET data = ? WHERE character_id = 1').run(JSON.stringify(stats));
  turnOf(s, 'hero');
  s.play({ kind: 'nature-sanctuary', targetIds: [s.ids.hero, s.ids.friend], confirmed: true }, {}, s.player);
  work(s);
});
const members = 'nature-sanctuary-members';
const covered = s => ['hero', 'friend'].filter(who => s.fighter(who).natureSanctuaryCover);

test('Sanktuarium stoi w miejscu: kto się ruszy, tego dotyczy pytanie, także druida', () => sanctuary(s => {
  assert.deepEqual([covered(s), due(s, members)], [['hero', 'friend'], '']);
  step(s, 'hero', s.player);
  assert.deepEqual(covered(s), ['friend'], 'ruch druida nie przesuwa sanktuarium');
  assert.ok(due(s, members).includes(name(s, 'hero')) && !due(s, members).includes(name(s, 'friend')), due(s, members));
  names(s, members, 'hero', 'friend');
  assert.deepEqual([covered(s), due(s, members)], [['hero', 'friend'], '']);
  moved(s, 'friend', 'forced');
  assert.deepEqual(covered(s), ['hero']);
  assert.deepEqual(s.fighter('friend').natureSanctuaryResistances, [], 'odporność znika razem z osłoną');
  names(s, members, 'hero');
  assert.deepEqual([covered(s), due(s, members)], [['hero'], ''], 'poza sanktuarium też jest odpowiedzią');
}));
test('Przesunięcie sanktuarium: MG raz potwierdza, kto stoi w nowym miejscu', () => sanctuary(s => {
  turnOf(s, 'hero');
  const move = { kind: 'nature-sanctuary-move', targetIds: [s.ids.friend], confirmed: true };
  const asked = s.act(move, s.player);
  assert.deepEqual(covered(s), ['hero', 'friend'], 'do odpowiedzi nic się nie zmienia');
  const question = s.raw().flow.questions[0];
  assert.equal(question.to ?? null, null, 'pytanie jest do MG');
  assert.ok(JSON.stringify(question).includes(name(s, 'friend')));
  const refused = s.answer(asked, { facts: false }, move);
  assert.ok(refused);
  assert.deepEqual([covered(s), s.fighter('hero').bonus], [['hero', 'friend'], ''], 'odmowa nic nie kosztuje');
  s.play(move, {}, s.player);
  assert.deepEqual([covered(s), due(s, members), s.fighter('hero').bonus !== ''], [['friend'], '', true]);
  step(s, 'hero', s.player);
  assert.deepEqual([covered(s), due(s, members).includes(name(s, 'friend'))], [['friend'], false]);
}));
test('Sanktuarium z walki zaczętej we wcześniejszej wersji działa do pierwszego ruchu', () => sanctuary(s => {
  s.edit(b => { for (const zone of b.natureSanctuaries) { delete zone.standing; delete zone.place; } });
  s.act({ kind: 'condition', actorId: s.ids.ogre, condition: 'prone', enabled: true });
  assert.deepEqual(covered(s), ['hero', 'friend']);
  step(s, 'friend', s.other);
  assert.deepEqual(covered(s), ['hero']);
}));
