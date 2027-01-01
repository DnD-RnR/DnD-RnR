import assert from 'node:assert/strict';
import test from 'node:test';
import { scene } from './test-fixtures/scene.mjs';

const kinds = asked => asked.map(question => question.kind);
const hitWith = (roll = 18, rolls) => ({ attack: q => ({ action: { attackId: q.attackIds[0], roll, roll2: roll, attackRange: 'melee', attack: { name: 'Cios', bonus: 5, dice: 1, sides: 6, damageBonus: 2, type: 'obuchowe' } } }), ...(rolls && { damage: () => ({ action: { rolls } }) }) });
function on(options, work) { const s = scene(options); try { work(s); } finally { s.db.close(); } }

test('an opportunity attack comes before the move, and the one that is stopped costs nothing', () => on({ hero: { feats: ['Sentinel'] }, first: 'ogre' }, s => {
  const { asked } = s.play({ kind: 'move', feet: 20, leaves: [s.ids.hero] }, { use: { hero: { 'opportunity-attack': {} } }, forms: hitWith() });
  assert.deepEqual(kinds(asked), ['choice', 'attack', 'damage'], 'the GM moves the ogre, so nothing has to be confirmed');
  assert.equal(s.fighter('ogre').moved, 0);
  assert.ok(s.fighter('ogre').marks.some(mark => mark.kind === 'speed-zero'), 'Halt');
  assert.equal(s.fighter('hero').reaction, 'Atak okazyjny');
  assert.equal(s.call('act', { kind: 'move', feet: 5 }).status, 409);
  assert.match(s.call().battle.log.join('\n'), /ruch przerwany/);
}));

test('without a report of leaving reach nobody is asked, and Disengage prevents opportunity attacks but not Sentinel', () => {
  on({ first: 'ogre' }, s => {
    assert.equal(s.act({ kind: 'move', feet: 10 }).battle.flow, undefined);
    s.act({ kind: 'disengage' });
    assert.equal(s.act({ kind: 'move', feet: 10, leaves: [s.ids.hero] }).battle.flow, undefined);
    assert.match(s.call('act', { kind: 'event-report', event: 'leave-reach', moverId: s.ids.ogre, reactorIds: [s.ids.hero] }).error, /Wycofaniu/);
  });
  on({ hero: { feats: ['Sentinel', 'War Caster'] }, first: 'ogre' }, s => {
    const { options } = s.play({ kind: 'disengage' }, { use: { hero: { 'sentinel-guardian': {} } }, forms: hitWith() });
    assert.deepEqual(options.map(option => option.id), ['sentinel-guardian'], 'War Caster does not replace this attack');
    assert.equal(s.call('act', { kind: 'move', feet: 5 }).status, 409, 'the hit stops the ogre');
  });
});

test('a player can claim an opportunity attack; the GM confirms it before any cost', () => on({ first: 'ogre' }, s => {
  const claim = { kind: 'event-report', event: 'leave-reach', moverId: s.ids.ogre, actorId: s.ids.hero };
  assert.equal(s.call('act', claim, s.other).status, 409, 'only for one’s own creature');
  let played = s.play(claim, { use: { hero: { 'opportunity-attack': {} } }, facts: false }, s.player);
  assert.deepEqual(kinds(played.asked), ['choice', 'facts']);
  assert.match(played.asked[1].facts.join(), /własnym ruchem/);
  assert.equal(s.fighter('hero').reaction, '');
  played = s.play(claim, { use: { hero: { 'opportunity-attack': {} } }, forms: hitWith(18, [4]) }, s.player);
  assert.equal(s.fighter('hero').reaction, 'Atak okazyjny');
  assert.equal(s.fighter('ogre').damageTaken, 7);
  assert.equal(s.act(claim, s.player).battle.flow, undefined, 'one reaction');
}));

test('forced movement and teleportation call no opportunity attack, but enter the reach of a polearm', () => on({ hero: { feats: ['Polearm Master', 'Sentinel', 'War Caster'], weapons: ['spear'] }, first: 'ogre' }, s => {
  const report = { kind: 'event-report', moverId: s.ids.ogre, reactorIds: [s.ids.hero] };
  for (const source of ['forced', 'teleport']) assert.equal(s.call('act', { ...report, event: 'leave-reach', source }).status, 409);
  const { options, asked } = s.play({ ...report, event: 'enter-reach', source: 'teleport' }, { use: { hero: { 'reactive-strike': {} } }, forms: hitWith() });
  assert.deepEqual(options.map(option => option.id), ['reactive-strike']);
  assert.deepEqual(asked.find(q => q.kind === 'attack').attackIds, [String(s.db.prepare("SELECT id FROM character_items WHERE weapon_id = 'spear'").get().id)], 'only the polearm');
  assert.equal(s.fighter('ogre').marks, undefined, 'it is not an opportunity attack, so no Halt');
}));

test('War Caster: the spell is settled before the creature leaves, with its slot and without Halt', () => on({ hero: { classId: 'wizard', level: 5, values: { int: 18 }, spells: ['hold-person', 'magic-missile'], selections: { cantrips: ['fire-bolt'] }, feats: ['War Caster', 'Sentinel'] }, first: 'ogre' }, s => {
  const { asked } = s.play({ kind: 'move', feet: 10, leaves: [s.ids.hero] }, { use: { hero: { 'war-caster': {} } }, forms: { cast: () => ({ action: { spellId: 'fire-bolt', source: 'cantrip', level: 0 } }) } });
  const cast = asked.find(q => q.kind === 'cast');
  assert.ok(cast.spells.includes('fire-bolt') && cast.targetId === s.ids.ogre);
  assert.equal(s.fighter('ogre').moved, 0, 'the move waits');
  assert.equal(s.raw().pending.spellId, 'fire-bolt');
  assert.match(s.fighter('hero').reaction, /Fire Bolt/);
  s.act({ kind: 'spell-attack', roll: 15 }, s.player);
  s.act({ kind: 'spell-defense', targetId: s.ids.ogre, multiplier: 1 });
  s.act({ kind: 'spell-effect', rolls: [5, 5] }, s.player);
  assert.equal(s.fighter('ogre').damageTaken, 10);
  assert.equal(s.act({ kind: 'move', feet: 10, leaves: [s.ids.hero] }).battle.flow, undefined);
  assert.equal(s.fighter('ogre').moved, 10);
}));

test('Dissonant Whispers: a forced move with its own counter, which can call an opportunity attack', () => on({ hero: { classId: 'bard', values: { cha: 16 }, spells: ['dissonant-whispers'] } }, s => {
  s.act({ kind: 'cast', slot: 'action', spellId: 'dissonant-whispers', source: 'slot', level: 1, targetIds: [s.ids.ogre] }, s.player);
  s.act({ kind: 'spell-save', targetId: s.ids.ogre, roll: 1 });
  s.act({ kind: 'spell-defense', targetId: s.ids.ogre, multiplier: 1 });
  let stretch = 0;
  const { asked } = s.play({ kind: 'spell-effect', rolls: [1, 1, 1] }, { use: { friend: { 'opportunity-attack': {} } }, forms: { ...hitWith(),
    move: q => { assert.equal(q.required, true); return { action: { feet: 15 } }; },
    form: q => /ruch 15 stóp/.test(q.title) ? { values: { leaves: stretch++ ? [] : [s.ids.friend], closed: stretch > 1, reason: 'Ściana' } } : null } }, s.player);
  assert.equal(asked.filter(q => q.kind === 'move').length, 2);
  assert.ok(asked.some(q => q.kind === 'attack' && q.to === s.ids.friend));
  assert.equal(s.fighter('ogre').moved, 0, 'the ordinary movement stays');
  assert.match(s.fighter('ogre').reaction, /Dissonant Whispers/);
}));

test('Relentless Avenger: both effects are chosen after a hit and do not repeat Halt', () => on({ hero: { classId: 'paladin', subclass: 'Oath of Vengeance', level: 7 }, first: 'ogre' }, s => {
  const { asked } = s.play({ kind: 'move', feet: 10, leaves: [s.ids.hero] }, { use: { hero: { 'opportunity-attack': {}, 'relentless-avenger': {} } }, forms: { ...hitWith(), move: () => ({ action: { feet: 15 } }) } });
  const offer = asked.find(q => q.options?.[0].id === 'relentless-avenger').options[0];
  assert.deepEqual(offer.fields.map(field => [field.id, field.value]), [['stop', true], ['move', true]]);
  assert.equal(asked.filter(q => q.kind === 'move').length, 1, 'half of 30 feet has been used');
  assert.equal(s.fighter('hero').moved, 0);
  assert.equal(s.call('act', { kind: 'move', feet: 5 }).status, 409);
}));

test('Mantle of Inspiration: temporary HP for all, then a move for each one’s own reaction', () => on({ hero: { classId: 'bard', subclass: 'College of Glamour', level: 5, values: { cha: 16 } } }, s => {
  const mantle = { kind: 'bard-mantle', targetIds: [s.ids.friend] };
  assert.equal(s.call('act', { ...mantle, targetIds: [s.ids.hero] }, s.player).status, 409);
  let played = s.play(mantle, { facts: false }, s.player);
  assert.equal(s.fighter('hero').bonus, '', 'too far: nothing is spent');
  assert.equal(s.resources('hero').bardicSpent ?? 0, 0);
  played = s.play(mantle, { dice: () => [6], use: { friend: { 'mantle-move': {} } }, forms: { move: q => ({ action: { feet: q.limits.walk } }) } }, s.player);
  assert.equal(s.fighter('friend').tempHp, 12);
  assert.equal(s.fighter('friend').reaction, 'Mantle of Inspiration');
  assert.equal(s.fighter('friend').moved, 0);
  assert.equal(s.resources('hero').bardicSpent, 1);
  assert.match(played.asked.find(q => q.kind === 'move').detail, /Bez ataków okazyjnych/);
}));

test('Inspiring Movement: the strike and the move in the chosen order, then one ally', () => on({ hero: { classId: 'bard', subclass: 'College of Dance', level: 6, values: { cha: 16, dex: 16 }, weapons: [] }, first: 'ogre' }, s => {
  const order = [];
  const next = s.call('next');
  s.answer(next, { use: { hero: { 'inspiring-movement': { strike: 'during' } }, friend: { move: {} } }, forms: {
    attack: q => { order.push('strike'); assert.deepEqual(q.attackIds, ['unarmed']); return { action: { attackId: 'unarmed', roll: 2, attackRange: 'melee' } }; },
    move: q => { order.push(q.to === s.ids.hero ? 'bard' : 'ally'); return order.at(-1) === 'bard' && order.includes('strike') ? { pass: true } : { action: { feet: 5 } }; },
    form: q => q.title.includes('sojusznik') ? { values: { ally: s.ids.friend } } : null } });
  assert.deepEqual(order.slice(0, 3), ['bard', 'strike', 'bard']);
  assert.ok(order.includes('ally'));
  assert.equal(s.resources('hero').bardicSpent, 1);
  assert.equal(s.raw().turn, 1, 'the turn has passed on');
}));

test('Power Word Heal lets a prone target stand up at once with its reaction', () => on({ hero: { classId: 'bard', level: 17, values: { cha: 18 }, spells: ['power-word-heal'] } }, s => {
  s.edit((b, f) => { f('friend').hp = 5; f('friend').prone = true; });
  s.act({ kind: 'cast', slot: 'action', spellId: 'power-word-heal', source: 'slot', level: 9, targetIds: [s.ids.friend] }, s.player);
  s.play({ kind: 'spell-effect', rolls: [] }, { use: { friend: { 'stand-up': {} } } }, s.player);
  const friend = s.fighter('friend');
  assert.deepEqual([friend.hp, Boolean(friend.prone), friend.moved], [friend.maxHp, false, 0]);
  assert.match(friend.reaction, /Power Word Heal/);
}));

test('Wall of Stone: the GM names who is closed in; a success allows one move out', () => on({ hero: { classId: 'wizard', level: 9, values: { int: 18 }, spells: ['wall-of-stone'] } }, s => {
  const { asked } = s.play({ kind: 'cast', slot: 'action', spellId: 'wall-of-stone', source: 'slot', level: 5 }, { use: { friend: { 'escape-wall': {} } }, forms: {
    form: q => /zamyka ze wszystkich stron/.test(q.title) ? { values: { near: [s.ids.friend, s.ids.ogre] } } : null,
    save: q => ({ action: { roll: q.to === s.ids.friend ? 20 : 1, roll2: 1 } }), move: q => ({ action: { feet: q.limits.walk - q.used } }) } }, s.player);
  assert.deepEqual(asked.filter(q => q.kind === 'save').map(q => q.to).sort(), [s.ids.friend, s.ids.ogre].sort());
  assert.ok(asked.some(q => q.kind === 'choice' && q.to === s.ids.friend) && !asked.some(q => q.kind === 'choice' && q.to === s.ids.ogre));
  assert.equal(s.fighter('friend').moved, 0);
  assert.equal(s.raw().pending.kind, 'request', 'the wall itself is still settled by the GM');
}));

test('an opportunity attack is always a melee attack, whatever range the request names', () => on({ hero: { feats: ['Defensive Duelist'], weapons: ['rapier'], values: { dex: 16 } } }, s => {
  const ranged = q => ({ action: { ...hitWith(11).attack(q).action, attackRange: 'ranged' } });
  const { asked, options } = s.play({ kind: 'move', feet: 10, leaves: [s.ids.ogre] }, { use: { ogre: { 'opportunity-attack': {} } }, forms: { attack: ranged } }, s.player);
  assert.equal(asked.find(question => question.kind === 'attack').melee, true, 'the form does not ask for the range');
  assert.ok(options.some(option => option.id === 'defensive-duelist'), 'answers only a melee attack');
}));
