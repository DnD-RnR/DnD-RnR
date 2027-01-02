import assert from 'node:assert/strict';
import test from 'node:test';
import { handleSpellResources, passTime, resourceState } from './spell-resources.mjs';
import { scene } from './test-fixtures/scene.mjs';

// An earlier version, put back for a while, changes Temporary Hit Points and leaves
// their source. Here its writes are made by hand; tests/emulator/rollback.test.mjs
// runs its real code.
function on(options, work) { const s = scene(options); try { return work(s); } finally { s.db.close(); } }
const wizard = { classId: 'wizard', level: 9, values: { int: 18 }, spells: ['polymorph'] };
const table = { hero: wizard, friend: { classId: 'fighter', level: 5 } };
const unknown = 'źródło nieustalone';
const card = s => JSON.parse(s.db.prepare('SELECT data FROM character_statistics WHERE character_id = 2').get().data);
const pool = s => [card(s).values.tempHp, card(s).tempHpSource?.name];
const inBattle = s => [s.fighter('friend').tempHp, s.fighter('friend').tempHpSource?.name];
const change = s => s.play({ kind: 'cast', slot: 'action', spellId: 'polymorph', source: 'slot', level: 4, targetIds: [s.ids.friend], effectChoice: 'black-bear', confirmed: true, willing: true }, {}, s.player);
const back = s => s.act({ kind: 'end-concentration', actorId: s.ids.hero }, s.player);
const leave = s => assert.equal(s.call('end', { discardUnresolved: true }, s.gm).status, 200);
const read = s => { let reply; handleSpellResources(s.db, s.other, '/api/characters/2/spell-resources', 'GET', null, (status, data) => { reply = { status, ...data }; }); return reply; };
// What the earlier version writes: the number, and its own count of saves.
const olderSheet = (s, tempHp, { saves = 1, change: more = () => {} } = {}) => {
  const stats = card(s); stats.values.tempHp = tempHp;
  s.db.prepare('UPDATE character_statistics SET data = ? WHERE character_id = 2').run(JSON.stringify(stats));
  const state = resourceState(s.db, 2); more(state); state.version += saves;
  s.db.prepare('UPDATE character_spell_resources SET data = ? WHERE character_id = 2').run(JSON.stringify(state));
};
const withoutEffect = state => { state.activeEffects = []; };

test('Karta: pula, którą zmieniła starsza wersja, zostaje, także gdy liczba jest ta sama', () => {
  for (const tempHp of [25, 12, 19]) on(table, s => {
    change(s); leave(s);
    olderSheet(s, tempHp, { change: withoutEffect });
    assert.equal(read(s).status, 200);
    assert.deepEqual(pool(s), [tempHp, unknown]);
    passTime(s.db, [1, 2], 3600); read(s);
    assert.deepEqual(pool(s), [tempHp, unknown], 'żaden efekt już jej nie zabierze');
  });
});
test('Karta: sama zmieniona liczba też wystarcza', () => on(table, s => {
  change(s); leave(s);
  olderSheet(s, 12, { saves: 0 });
  passTime(s.db, [1, 2], 3600);
  assert.deepEqual(pool(s), [12, unknown]);
}));
test('Karta: bez zapisu starszej wersji pula nadal kończy się z czarem', () => on(table, s => {
  change(s); leave(s);
  for (let i = 0; i < 5; i++) s.set('friend', state => { state.castHistory = []; });
  passTime(s.db, [1, 2], 3600);
  assert.deepEqual(pool(s), [0, undefined]);
}));
test('Karta: nieustalona pula wchodzi do walki i zostaje po końcu przemiany', () => on(table, s => {
  change(s); leave(s);
  olderSheet(s, 25);
  const started = s.call('start', { fighters: [{ memberId: 1, initiative: 20 }, { enemyId: 'ogre', initiative: 10 }, { memberId: 2, initiative: 5 }] }, s.gm);
  assert.equal(started.status, 200, started.error);
  for (const f of started.battle.fighters) if (f.characterId) s.ids[f.characterId === 1 ? 'hero' : 'friend'] = f.id;
  assert.deepEqual([...inBattle(s), s.fighter('friend').form.name], [25, unknown, 'Black Bear']);
  back(s);
  assert.deepEqual([...inBattle(s), ...pool(s)], [25, unknown, 25, unknown]);
}));

test('Walka: pula zmieniona przez starszą wersję zostaje, a MG widzi dlaczego', () => {
  // Another number; or the same one after damage, when another pool has come since.
  for (const [tempHp, taken] of [[25, 0], [4, 19], [19, 19], [19, 6]]) on(table, s => {
    change(s);
    s.edit((b, of) => { const f = of('friend'); f.tempHp = tempHp; f.damageTaken = (f.damageTaken ?? 0) + taken; b.version++; });
    assert.equal(s.call('', {}, s.gm).battle.fighters.find(f => f.id === s.ids.friend).tempHpSource.name, unknown);
    back(s);
    assert.deepEqual([s.fighter('friend').form, ...inBattle(s), ...pool(s)], [null, tempHp, unknown, tempHp, unknown]);
    assert.equal(s.raw().fighters.length && s.call('', {}, s.gm).battle.log.filter(line => line.includes('nie wiadomo, skąd pochodzą tymczasowe PW')).length, 1, 'jedna wiadomość');
    s.act({ kind: 'condition', actorId: s.ids.ogre, condition: 'prone', enabled: true });
    leave(s); read(s);
    assert.deepEqual(pool(s), [tempHp, unknown]);
  });
});
test('Walka: pula, którą starsza wersja tylko uszczupliła obrażeniami, kończy się z czarem', () => on(table, s => {
  change(s);
  s.play({ kind: 'resolve', targetId: s.ids.friend, effect: 'damage', amount: 4, damageType: 'ogień', note: 'Ogień' });
  // Damage of the earlier version: the pool falls by exactly what has been taken.
  s.edit((b, of) => { const f = of('friend'); f.tempHp -= 5; f.damageTaken += 5; b.round += 1; });
  assert.deepEqual(inBattle(s), [10, 'Polymorph']);
  back(s);
  assert.deepEqual([...inBattle(s), ...pool(s)], [0, undefined, 0, undefined]);
}));
