import { test } from 'node:test';
import assert from 'node:assert/strict';
import { battleFixture } from './test-fixtures/battle.mjs';
import { dodging } from './dodge.mjs';

const club = { name: 'Club', bonus: 5, dice: 1, sides: 8, damageBonus: 4, type: 'obuchowe' };
// The hero dodges; `change` then edits the stored battle, e.g. adds a condition.
function dodgingHero(change = () => {}) {
  const f = battleFixture({});
  const [hero, ogre, other] = f.start().battle.fighters;
  assert.equal(f.call('act', { kind: 'dodge' }, f.player).status, 200);
  const mutate = edit => {
    const battle = JSON.parse(f.db.prepare('SELECT data FROM session_battles').get().data);
    edit(battle.fighters[0], battle.fighters[1], battle);
    f.db.prepare('UPDATE session_battles SET data = ?').run(JSON.stringify(battle));
  };
  mutate(change);
  const save = (body, ability = 'dex') => f.call('act', { kind: 'saving-throw', actorId: hero.id, ability, ...body }, f.player);
  const attack = body => f.call('act', { kind: 'attack', slot: 'action', targetId: hero.id, attack: club, ...body });
  return { ...f, hero, ogre, other, mutate, save, attack };
}
const run = (change, check) => { const f = dodgingHero(change); try { check(f); } finally { f.db.close(); } };

test('Dodge gives Advantage on Dexterity saves only, until the start of the next own turn', () => {
  run(undefined, f => {
    assert.equal(f.save({ roll: 2 }).status, 409);
    assert.match(f.save({ roll: 2, roll2: 18 }).battle.log.at(-1), /19\./);
    assert.equal(f.save({ roll: 9 }, 'wis').status, 200);
    f.call('next', {}, f.player);
    assert.equal(f.save({ roll: 9 }).status, 409);
    f.call('next'); const own = f.call('next', {}, f.other && { id: 3, role: 'player' });
    assert.equal(own.battle.turn, 0, own.error);
    assert.equal(own.battle.fighters[0].dodge, false);
    assert.equal(f.save({ roll: 9 }).status, 200);
  });
});

test('one Disadvantage cancels Dodge on a save, and several Advantages do not outweigh it', () => {
  run(undefined, f => {
    assert.match(f.save({ roll: 9, disadvantage: true }).battle.log.at(-1), /10\./);
    assert.match(f.save({ roll: 9, advantage: true, disadvantage: true }).battle.log.at(-1), /10\./);
  });
});

test('a Dexterity spell save of a dodging creature needs two dice', () => {
  const spell = target => (hero, ogre, battle) => {
    battle.pending = { kind: 'spell', actorId: ogre.id, spellId: 'fireball', spellName: 'Fireball', stage: 'save', dc: 15,
      spec: { mode: 'save', save: target, dice: 8, sides: 6, half: true, bonus: 0, type: 'Fire' }, targets: [{ id: hero.id }] };
  };
  for (const [save, extra, needsTwo] of [['dex', {}, true], ['dex', { disadvantage: true }, false], ['con', {}, false]]) run(spell(save), f => {
    const body = { kind: 'spell-save', targetId: f.hero.id, roll: 3, ...extra };
    assert.equal(f.call('act', body, f.player).status, needsTwo ? 409 : 200, save);
    if (!needsTwo) return;
    const saved = f.call('act', { ...body, roll2: 17 }, f.player);
    assert.equal(saved.status, 200, saved.error);
    assert.equal(f.call().battle.pending.targets[0].saved, true);
  });
});

test('Dodge imposes Disadvantage on attackers the creature can see', () => {
  run(undefined, f => {
    f.call('next', {}, f.player);
    assert.equal(f.attack({ roll: 19 }).status, 409);
    assert.equal(f.attack({ roll: 19, roll2: 2 }).battle.pending, null);
  });
  run(undefined, f => {
    f.call('next', {}, f.player);
    // Advantage and Disadvantage cancel out: a single die decides.
    assert.equal(f.attack({ roll: 19, advantage: true }).battle.pending.kind, 'damage');
  });
  // An unseen attacker has Advantage and Dodge does not cancel it.
  for (const change of [hero => { hero.manualConditions = ['blinded']; }, (hero, ogre) => { ogre.manualConditions = ['invisible']; }]) run(change, f => {
    f.call('next', {}, f.player);
    assert.equal(f.attack({ roll: 2 }).status, 409);
    assert.equal(f.attack({ roll: 2, roll2: 19 }).battle.pending.kind, 'damage');
  });
});

test('Dodge stops working while Incapacitated or at Speed 0 and returns with the Speed', () => {
  for (const change of [
    hero => { hero.manualConditions = ['incapacitated']; },
    hero => { hero.manualConditions = ['grappled']; },
    hero => { hero.speed = 20; hero.exhaustion = 4; },
  ]) run(change, f => {
    assert.equal(f.call().battle.fighters[0].dodge, false);
    assert.equal(f.save({ roll: 15 }).status, 200);
    f.mutate(hero => { Object.assign(hero, { manualConditions: [], exhaustion: 0, speed: 30 }); });
    assert.equal(f.call().battle.fighters[0].dodge, true);
    assert.equal(f.save({ roll: 15 }).status, 409);
  });
  assert.equal(dodging({ dodge: true, hp: 0, speed: 30 }), false);
  assert.equal(dodging({ hp: 5, speed: 30 }), false);
});

test('a player learns only whether attacks against a hidden monster have Disadvantage', () => {
  const f = battleFixture({});
  try {
    const [, ogre] = f.start().battle.fighters;
    f.call('next', {}, f.player);
    assert.equal(f.call('act', { kind: 'dodge' }).status, 200);
    f.call('next');
    const seen = f.call('', {}, f.other).battle.fighters.find(fighter => fighter.id === ogre.id);
    assert.equal(seen.attackDisadvantage, true);
    assert.equal('dodge' in seen, false);
  } finally { f.db.close(); }
});
