import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { companionForms } from '../shared/companions.mjs';
import { scene } from './test-fixtures/scene.mjs';

// The screen of a battle draws the card of every creature of a player, so a card it cannot draw breaks the whole battle.
const vite = await createServer({ configFile: false, envDir: false, logLevel: 'silent', appType: 'custom', server: { middlewareMode: true, hmr: false, ws: false }, optimizeDeps: { noDiscovery: true } });
after(() => vite.close());
const { MonsterStatBlock } = await vite.ssrLoadModule('/src/features/games/MonsterStatBlock.tsx');

for (const [via, level] of [['homunculus-servant', 2], ['summon-construct', 4], ['summon-beast', 3], ['find-familiar', 1]]) test(`Karta istoty daje się wyświetlić graczowi i MG: ${via}`, () => {
  for (const { id: form } of companionForms(via)) {
    const s = scene({ hero: { classId: 'wizard', level: 9, values: { int: 18 } } });
    const called = s.call('act', { kind: 'companion-call', ownerId: s.ids.hero, via, form, level, initiativeRoll: 10 }, s.gm);
    if (called.status !== 200) assert.match(called.error, /bestiariusza/);
    else for (const user of [s.player, s.gm]) {
      const { battle } = s.call('', {}, user), creature = battle.fighters.find(f => f.summon);
      if (!creature) assert.fail(JSON.stringify(battle.flow ?? battle.initiativeTies));
      const html = renderToStaticMarkup(createElement(MonsterStatBlock, { monster: battle.monsterStatBlocks[creature.monsterStatBlockId], saves: creature.saves, walkingSpeed: creature.speed }));
      assert.match(html, /Szybkość/);
      assert.doesNotMatch(html, /undefined|NaN/, form);
    }
    s.db.close();
  }
});
