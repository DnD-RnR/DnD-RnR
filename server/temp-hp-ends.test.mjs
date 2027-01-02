import assert from 'node:assert/strict';
import test from 'node:test';
import { handleSpellResources, passTime, resourceState } from './spell-resources.mjs';
import { scene } from './test-fixtures/scene.mjs';

// Polymorph that ends outside a battle takes its own Temporary Hit Points at once,
// whoever ends it and however, and never a pool from another source (FORM-04). The
// sheet of the target is read straight from the database: nobody has opened it since.
function on(options, work) { const s = scene(options); try { return work(s); } finally { s.db.close(); } }
const wizard = { classId: 'wizard', level: 9, values: { int: 18, dex: 14 }, spells: ['polymorph', 'fly'] };
const fighter = { classId: 'fighter', level: 5 };
const card = (s, id) => JSON.parse(s.db.prepare('SELECT data FROM character_statistics WHERE character_id = ?').get(id).data);
const pool = (s, id = 2) => [card(s, id).values.tempHp, card(s, id).tempHpSource?.name];
const give = (s, who, amount, name) => s.edit((b, of) => { Object.assign(of(who), { tempHp: amount, tempHpSource: { name } }); });
const change = (s, who) => s.play({ kind: 'cast', slot: 'action', spellId: 'polymorph', source: 'slot', level: 4, targetIds: [s.ids[who]], effectChoice: 'black-bear', confirmed: true, willing: true }, {}, s.player);
const leave = s => assert.equal(s.call('end', { discardUnresolved: true }, s.gm).status, 200);
const send = (s, body, id = 1) => {
  let reply;
  handleSpellResources(s.db, id === 1 ? s.player : s.other, `/api/characters/${id}/spell-resources`, body ? 'POST' : 'GET', body && { version: resourceState(s.db, id).version, ...body }, (status, data) => { reply = { status, ...data }; });
  assert.equal(reply.status, 200, reply.error);
  return reply;
};
const castingOf = (s, id) => resourceState(s.db, id).activeEffects.find(e => e.modifiers.form).castingId;

// How the spell ends, and whether the caster has to be its own target for it.
const endings = {
  'odwołanie czaru z karty': (s, id) => send(s, { kind: 'dismiss-effect', castingId: castingOf(s, id) }),
  'koniec koncentracji': s => send(s, { kind: 'end-concentration' }),
  'upływ czasu': s => passTime(s.db, [1, 2], 3600),
  'krótszy upływ czasu niż czar, potem odwołanie': (s, id) => { passTime(s.db, [1, 2], 600); assert.equal(pool(s, id)[1], 'Polymorph'); send(s, { kind: 'dismiss-effect', castingId: castingOf(s, id) }); },
};
for (const [name, end] of Object.entries(endings)) for (const [who, id] of [['friend', 2], ['hero', 1]]) test(`${name}: pula bestii znika z karty (${id === 1 ? 'własna postać' : 'inna postać'})`, () => on({ hero: wizard, friend: fighter }, s => {
  change(s, who); leave(s);
  assert.deepEqual(pool(s, id), [19, 'Polymorph']);
  end(s, id);
  assert.deepEqual([...pool(s, id), card(s, id).tempHpSource], [0, undefined, undefined]);
  assert.equal(send(s, null, id).spellcasting.shape, undefined);
  assert.equal(card(s, id).values.hp, 60, 'zwykłe PW się nie zmieniają');
}));

for (const [name, end] of Object.entries(endings).slice(0, 3)) for (const amount of [19, 30]) test(`${name}: pula z innego źródła zostaje (${amount})`, () => on({ hero: wizard, friend: fighter }, s => {
  give(s, 'friend', amount, 'Inspiring Leader');
  change(s, 'friend'); leave(s);
  end(s, 2);
  assert.deepEqual(pool(s), [amount, 'Inspiring Leader']);
  assert.equal(send(s, null, 2).spellcasting.shape, undefined);
  assert.deepEqual(pool(s), [amount, 'Inspiring Leader']);
}));

test('Nowy czar z koncentracją i 0 PW rzucającego też kończą pulę, zanim ktokolwiek jej użyje', () => {
  on({ hero: wizard, friend: fighter }, s => {
    change(s, 'friend'); leave(s);
    send(s, { kind: 'cast-outside-combat', spellId: 'fly', source: 'slot', level: 3, confirmed: true });
    assert.equal(send(s, null, 2).spellcasting.shape, undefined);
    assert.deepEqual(pool(s), [0, undefined]);
  });
  on({ hero: wizard, friend: fighter }, s => {
    change(s, 'friend'); leave(s);
    s.set('hero', state => { state.concentration = null; state.concentrationKey = null; });
    const started = s.call('start', { fighters: [{ memberId: 1, initiative: 20 }, { enemyId: 'ogre', initiative: 10 }, { memberId: 2, initiative: 5 }] }, s.gm);
    assert.equal(started.status, 200, started.error);
    const f = started.battle.fighters.find(f => f.characterId === 2);
    assert.deepEqual([f.tempHp, f.tempHpSource, f.form], [0, undefined, undefined]);
  });
});

test('Pula, której efekt zniknął z listy wcześniej, też się rozlicza', () => on({ hero: wizard, friend: fighter }, s => {
  change(s, 'friend'); leave(s);
  s.set('friend', state => { state.activeEffects = []; });
  send(s, null, 2);
  assert.deepEqual(pool(s), [0, undefined]);
}));

test('Scena bez tur: odwołanie z karty zabiera pulę bestii, a własną zostawia', () => {
  for (const own of [0, 30]) on({ hero: wizard, friend: fighter }, s => {
    if (own) give(s, 'hero', own, 'Inspiring Leader');
    change(s, 'hero'); leave(s);
    const opened = s.call('start', { scene: true, fighters: [{ memberId: 1 }, { memberId: 2 }] }, s.gm);
    assert.equal(opened.status, 200, opened.error);
    const hero = () => s.raw().fighters.find(f => f.characterId === 1);
    assert.equal(hero().form.name, 'Black Bear');
    s.act({ kind: 'sheet', characterId: 1, sheet: { kind: 'dismiss-effect', castingId: castingOf(s, 1) } }, s.player);
    assert.deepEqual([hero().form ?? null, hero().tempHp, ...pool(s, 1)], [null, own, own, own ? 'Inspiring Leader' : undefined]);
  });
});

test('Odwołanie w trwającej walce zostawia rozliczenie walce', () => on({ hero: wizard, friend: fighter }, s => {
  change(s, 'friend');
  s.act({ kind: 'dismiss-effect', actorId: s.ids.hero, castingId: castingOf(s, 2) }, s.player);
  assert.deepEqual([s.fighter('friend').form, s.fighter('friend').tempHp, ...pool(s)], [null, 0, 0, undefined]);
}));
