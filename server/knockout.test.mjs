import { test } from 'node:test';
import assert from 'node:assert/strict';
import catalog from '../shared/spell-catalog.json' with { type: 'json' };
import { spellEffects as combatSpells } from '../shared/combat-spells.mjs';
import { conditionsOf } from '../shared/conditions.mjs';
import { meleeAttackSpells } from '../shared/knockout.mjs';
import { battleFixture } from './test-fixtures/battle.mjs';
import { completeRest, restRequestWithRations } from './test-fixtures/rest.mjs';
import { handleGames } from './games.mjs';
import { handleGmVitals } from './gm-vitals.mjs';
import { handleSpellResources, resourceState } from './spell-resources.mjs';

const club = { name: 'Club', bonus: 20, dice: 1, sides: 8, damageBonus: 4, type: 'obuchowe', melee: true };
const [HERO, OGRE, OTHER] = [0, 1, 2];

// `change` edits the stored battle before the hero's first turn.
function using(change, check) {
  const f = battleFixture({});
  const { fighters } = f.start().battle;
  const ids = fighters.map(x => x.id);
  const mutate = edit => {
    const battle = JSON.parse(f.db.prepare('SELECT data FROM session_battles').get().data);
    edit(battle.fighters, battle);
    f.db.prepare('UPDATE session_battles SET data = ?').run(JSON.stringify(battle));
  };
  if (change) mutate(change);
  // Answers with the GM's view, because a player's view hides the monster's values.
  const act = (kind, body = {}, user = f.gm) => {
    const result = f.call('act', { kind, ...body }, user);
    return result.battle ? { ...f.call(), status: result.status } : result;
  };
  const swing = (attackId, body = {}, rolls = [8]) => {
    const hit = act('attack', { slot: 'action', attackId, targetId: ids[OGRE], roll: 15, ...body }, f.player);
    assert.equal(hit.battle?.pending?.kind, 'damage', hit.error);
    return (extra = {}) => act('damage', { rolls, ...extra }, f.player);
  };
  const clubHero = (body = {}) => {
    const hit = act('attack', { slot: 'action', targetId: ids[HERO], attack: club, attackRange: 'melee', roll: 15, ...body });
    assert.equal(hit.battle?.pending?.kind, 'damage', hit.error);
  };
  const request = (handler, path, method, body, user) => { let result; assert.equal(handler(f.db, user, path, method, body, (status, data) => { result = { status, ...data }; }), true); return result; };
  const resources = (body, user = f.player) => request(handleSpellResources, '/api/characters/1/spell-resources', body ? 'POST' : 'GET', body && { version: resourceState(f.db, 1).version, ...body }, user);
  const rest = body => request(completeRest, '/api/games/1/spell-rest', 'POST', body, f.gm);
  const vitals = body => request(handleGmVitals, '/api/games/1/vitals', 'POST', { characterId: 1, version: resourceState(f.db, 1).version, ...body }, f.gm);
  const party = () => request(handleGames, '/api/games/1', 'GET', undefined, f.gm);
  try { check({ ...f, ids, mutate, act, swing, clubHero, resources, rest, vitals, party }); } finally { f.db.close(); }
}
const weakOgre = fighters => { fighters[OGRE].hp = 5; };
const ogreDown = fighters => { fighters[OGRE].hp = 1; fighters[OGRE].knockedOut = { remainingSeconds: 3600 }; };

test('a melee weapon hit can knock a creature out at 1 Hit Point instead of killing it', () => using(weakOgre, f => {
  const { battle } = f.swing('1')({ knockOut: true });
  const ogre = battle.fighters[OGRE];
  assert.equal(battle.fighters.length, 3);
  assert.equal(ogre.hp, 1);
  assert.ok(ogre.knockedOut);
  assert.equal(ogre.sparing, undefined);
  assert.equal(ogre.lastDamage.excess, 0);
  assert.deepEqual(['unconscious', 'prone', 'incapacitated'].filter(c => !conditionsOf(ogre).has(c)), []);
  assert.match(battle.log.join('\n'), /Ogre traci przytomność zamiast zginąć/);
  assert.equal(battle.defeatedMonsters, undefined);
}));

test('an unarmed strike and a critical hit can knock out as well', () => {
  using(fighters => { fighters[OGRE].hp = 2; }, f => {
    const { battle, error } = f.swing('unarmed', {}, [])({ knockOut: true });
    assert.equal(battle?.fighters[OGRE].hp, 1, error);
    assert.ok(battle.fighters[OGRE].knockedOut);
  });
  using(weakOgre, f => {
    const { battle } = f.swing('1', { roll: 20 }, [8, 8])({ knockOut: true });
    assert.equal(battle.fighters[OGRE].hp, 1);
    assert.equal(battle.fighters.length, 3);
  });
});

test('without the choice the creature dies, and the choice changes nothing when Hit Points remain', () => {
  using(weakOgre, f => {
    const { battle } = f.swing('1')();
    assert.deepEqual(battle.defeatedMonsters.map(m => m.name), ['Ogre']);
  });
  using(null, f => {
    const { battle } = f.swing('1')({ knockOut: true });
    assert.equal(battle.fighters[OGRE].hp, 80 - 11);
    assert.ok(!battle.fighters[OGRE].knockedOut);
  });
});

test('ranged attacks and malformed choices are refused without losing the hit', () => using(weakOgre, f => {
  const finish = f.swing('1', { attackRange: 'ranged' });
  assert.match(finish({ knockOut: true }).error, /tylko atakiem wręcz/);
  assert.equal(finish({ knockOut: 'yes' }).status, 409);
  assert.equal(finish().status, 200);
}));

test('Graze can knock out, because the damage comes from a melee attack', () => using(fighters => {
  fighters[OGRE].hp = 2;
  Object.assign(fighters[HERO].attacks.find(a => a.id === '1'), { mastery: 'Graze' });
}, f => {
  const { battle, error } = f.act('attack', { slot: 'action', attackId: '1', targetId: f.ids[OGRE], roll: 2 }, f.player).status === 200
    ? f.act('graze', { knockOut: true }, f.player) : {};
  assert.equal(battle?.fighters[OGRE].hp, 1, error);
  assert.ok(battle.fighters[OGRE].knockedOut);
}));

const pendingSpell = (spellId, targetId, extra = {}) => (fighters, b) => {
  fighters[OGRE].hp = 5;
  b.pending = { kind: 'spell', stage: 'effect', actorId: fighters[HERO].id, spellId, spellName: spellId, castingId: 'test', dc: 13, attackBonus: 5, attackTotal: 20,
    critical: false, hexDice: 0, spec: { ...combatSpells[spellId], bonus: 0 }, targets: [{ id: fighters[OGRE].id, multiplier: 1, defenseReady: true }], ...extra };
};

test('a melee spell attack can knock out, a ranged spell attack cannot', () => {
  using(pendingSpell('shocking-grasp'), f => {
    const { battle, error } = f.act('spell-effect', { rolls: [8], knockOut: true }, f.player);
    assert.equal(battle?.fighters[OGRE].hp, 1, error);
    assert.ok(battle.fighters[OGRE].knockedOut);
  });
  for (const extra of [{}, { hit: { melee: true } }]) using(pendingSpell('fire-bolt', null, extra), f => {
    assert.match(f.act('spell-effect', { rolls: [8], knockOut: true }, f.player).error, /tylko atakiem wręcz/);
    assert.equal(f.act('spell-effect', { rolls: [8] }, f.player).battle.defeatedMonsters.length, 1);
  });
});

test('extra spell damage of the same attack does not kill the spared creature', () => using((fighters, b) => {
  pendingSpell('shocking-grasp', null, { hexDice: 1 })(fighters, b);
}, f => {
  const { battle, error } = f.act('spell-effect', { rolls: [8], hexRolls: [6], knockOut: true }, f.player);
  assert.equal(battle?.fighters[OGRE]?.hp, 1, error);
  assert.ok(battle.fighters[OGRE].knockedOut);
}));

test('the list of melee spells matches the catalog', () => {
  const described = (catalog.spells ?? Object.values(catalog)).filter(spell => combatSpells[spell.id]?.mode === 'attack' && /melee spell attack/i.test(JSON.stringify(spell))).map(spell => spell.id);
  assert.deepEqual([...meleeAttackSpells].sort(), described.sort());
});

test('the GM can spare the target of a described melee attack', () => using(weakOgre, f => {
  const { battle, error } = f.act('resolve', { note: 'Flame Blade', targetId: f.ids[OGRE], effect: 'damage', amount: 30, damageType: 'ogień', knockOut: true });
  assert.equal(battle?.fighters[OGRE].hp, 1, error);
}));

test('a second hit kills the unconscious creature, healing wakes it but leaves it prone', () => {
  using(ogreDown, f => assert.equal(f.swing('1', { roll2: 15, within5Feet: true }, [1, 1])().battle.defeatedMonsters.length, 1));
  using(ogreDown, f => {
    const { battle } = f.act('resolve', { note: 'Potion', targetId: f.ids[OGRE], effect: 'heal', amount: 4 });
    const ogre = battle.fighters[OGRE];
    assert.equal(ogre.hp, 5);
    assert.equal(ogre.knockedOut, null);
    assert.equal(conditionsOf(ogre).has('unconscious'), false);
    assert.match(battle.log.at(-1), /Ogre odzyskuje przytomność/);
  });
});

test('first aid takes an action and wakes the creature on a Medicine check of 10', () => using(ogreDown, f => {
  assert.equal(f.act('first-aid', { targetId: f.ids[OTHER], roll: 15 }, f.player).status, 409);
  assert.equal(f.act('first-aid', { targetId: f.ids[OGRE], roll: 15 }, f.other).status, 409);
  const failed = f.act('first-aid', { targetId: f.ids[OGRE], roll: 9 }, f.player);
  assert.equal(failed.battle?.fighters[HERO].action, 'Pierwsza pomoc', failed.error);
  assert.equal(conditionsOf(failed.battle.fighters[OGRE]).has('unconscious'), true);
  assert.equal(f.act('first-aid', { targetId: f.ids[OGRE], roll: 15 }, f.player).status, 409);
  // The ogre cannot act; its turn is passed on.
  assert.equal(f.call('next', {}, f.player).status, 200);
  assert.equal(f.act('attack', { slot: 'action', targetId: f.ids[HERO], attack: club, attackRange: 'melee', roll: 15 }).status, 409);
  assert.equal(f.call('next').status, 200);
  const helped = f.act('first-aid', { targetId: f.ids[OGRE], roll: 10 }, f.other);
  assert.equal(conditionsOf(helped.battle?.fighters[OGRE]).has('unconscious'), false, helped.error);
  assert.equal(conditionsOf(helped.battle.fighters[OGRE]).has('prone'), true);
}));

test('Tactical Mind can still turn failed first aid into a success', () => using(ogreDown, f => {
  f.act('first-aid', { targetId: f.ids[OGRE], roll: 9 }, f.player);
  const saved = f.act('tactical-mind', { roll: 5 }, f.player);
  assert.equal(conditionsOf(saved.battle?.fighters[OGRE]).has('unconscious'), false, saved.error);
}));

test('a monster gives first aid with a total entered by the GM', () => using((fighters, b) => {
  b.turn = OGRE; fighters[OTHER].hp = 1; fighters[OTHER].knockedOut = { remainingSeconds: 3600 };
}, f => {
  assert.equal(f.act('first-aid', { targetId: f.ids[OTHER] }).status, 409);
  assert.equal(f.act('first-aid', { targetId: f.ids[OTHER], total: 12 }).battle.fighters[OTHER].knockedOut, null);
}));

test('players see that a monster is unconscious, never its Hit Points', () => using(ogreDown, f => {
  const ogre = f.call('', {}, f.player).battle.fighters[OGRE];
  assert.equal(ogre.hidden, true);
  assert.equal(ogre.knockedOut, true);
  assert.equal(ogre.hp, undefined);
  assert.equal(JSON.stringify(ogre).includes('remainingSeconds'), false);
}));

test('a knocked out character has no death saves, loses Rage and Concentration, and keeps the state after the battle', () => using((fighters, b) => {
  b.turn = OGRE;
  Object.assign(fighters[HERO], { hp: 5, tempHp: 0, concentration: 'Bless', concentrationKey: 'k', relentlessEnduranceAvailable: true });
}, f => {
  f.clubHero();
  let { battle, error } = f.act('damage', { rolls: [8], knockOut: true });
  const hero = battle?.fighters[HERO];
  assert.equal(hero?.hp, 1, error);
  assert.equal(hero.concentration, null);
  assert.equal(hero.concentrationDC, null);
  assert.equal(hero.relentlessEnduranceAvailable, true);
  assert.equal(hero.deathFailures, 0);
  assert.ok(resourceState(f.db, 1).knockedOut);
  f.call('next'); f.call('next', {}, f.other);
  assert.equal(f.act('attack', { slot: 'action', attackId: '1', targetId: f.ids[OGRE], roll: 15 }, f.player).status, 409);
  ({ battle } = f.call('end'));
  assert.equal(battle.active, false);
  assert.equal(battle.summary.knockedOutMonsterCount, 0);

  assert.equal(f.party().members[0].knockedOut, true);
  assert.equal(f.resources().spellcasting.knockedOut, true);
  assert.match(f.resources({ kind: 'spend-hit-die', roll: 5 }).error, /nieprzytomna/);
  // The next battle remembers it too.
  assert.ok(f.start().battle.fighters[HERO].knockedOut);
  f.call('end');

  assert.equal(f.vitals({ firstAidTotal: 9 }).conscious, false);
  assert.equal(f.vitals({ firstAidTotal: 'x' }).status, 409);
  assert.equal(f.party().members[0].knockedOut, true);
  assert.equal(f.vitals({ firstAidTotal: 10 }).conscious, true);
  assert.equal(f.party().members[0].knockedOut, false);
  assert.match(f.vitals({ firstAidTotal: 10 }).error, /nie jest ogłuszona/);
}));

const heroDownAfterBattle = f => {
  f.clubHero(); assert.equal(f.act('damage', { rolls: [8], knockOut: true }).status, 200);
  assert.equal(f.call('end').status, 200);
  assert.equal(f.party().members[0].knockedOut, true);
};
const weakHero = (fighters, b) => { b.turn = OGRE; Object.assign(fighters[HERO], { hp: 5, tempHp: 0 }); };

test('a Short Rest, a Long Rest or an hour outside combat ends the state', () => {
  using(weakHero, f => {
    heroDownAfterBattle(f);
    assert.equal(f.rest({ rest: 'short' }).status, 200);
    assert.equal(f.party().members[0].knockedOut, false);
    assert.equal(f.resources().spellcasting.hitDice.open, true);
  });
  using(weakHero, f => {
    heroDownAfterBattle(f);
    assert.equal(f.rest(restRequestWithRations(f.db, 'long', [1, 2])).status, 200);
    assert.equal(f.party().members[0].knockedOut, false);
  });
  using(weakHero, f => {
    heroDownAfterBattle(f);
    f.rest({ rest: 'time', seconds: 3599 });
    assert.equal(f.party().members[0].knockedOut, true);
    f.rest({ rest: 'time', seconds: 1 });
    assert.equal(f.party().members[0].knockedOut, false);
    assert.equal(resourceState(f.db, 1).knockedOut, undefined);
  });
});

test('a character healed between battles starts the next one conscious', () => using(weakHero, f => {
  heroDownAfterBattle(f);
  f.db.exec("UPDATE character_statistics SET data = json_set(data, '$.values.hp', 12) WHERE character_id = 1");
  assert.equal(f.party().members[0].knockedOut, false);
  assert.ok(!f.start().battle.fighters[HERO].knockedOut);
  assert.equal(resourceState(f.db, 1).knockedOut, undefined);
}));
test('the GM can end the state by removing Unconscious', () => using(ogreDown, f => {
  const { battle, error } = f.act('condition', { actorId: f.ids[OGRE], condition: 'unconscious', enabled: false });
  assert.equal(battle?.fighters[OGRE].knockedOut, null, error);
}));
