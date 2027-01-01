import assert from 'node:assert/strict';
import test from 'node:test';
import { spellEffects } from '../shared/combat-spells.mjs';
import { companionSources } from '../shared/companions.mjs';
import known from '../shared/spell-automation.json' with { type: 'json' };
import { automationLabels, spellAutomation } from '../shared/spell-automation.mjs';
import { spellById } from '../shared/spellcasting.mjs';
import { scene } from './test-fixtures/scene.mjs';

// Settled by their own code: two in server/spell-combat.mjs, called creatures, and reactions.
const separate = ['hex', 'misty-step', ...Object.values(companionSources).flatMap(source => source.spell ?? []), 'backlash', 'divine-shield', 'guided-prayer', 'time-dilation', 'reweave-fate', 'moment-of-prescience'];

test('Każdy czar katalogu ma jedną etykietę zgodną z tym, co robi aplikacja', () => {
  const listed = [...known.auto, ...known.partial];
  assert.equal(new Set(listed).size, listed.length);
  assert.deepEqual([...listed].sort(), [...new Set([...Object.keys(spellEffects), ...separate])].sort());
  for (const id of listed) assert.ok(spellById.has(id), id);
  for (const id of spellById.keys()) assert.ok(automationLabels[spellAutomation(id)], id);
  // What is left to the GM is named in the note that the player sees.
  for (const id of known.partial) assert.match(spellEffects[id].gmNote, /MG/, id);
});

test('Czar opisowy trafia do MG, a automatyczny nie', () => {
  for (const [spellId, waits] of [['silent-image', true], ['misty-step', false]]) {
    const s = scene({ hero: { classId: 'wizard', level: 5, values: { int: 16 }, spells: [spellId] } });
    assert.equal(spellAutomation(spellId), waits ? 'described' : 'auto');
    s.play({ kind: 'cast', slot: waits ? 'action' : 'bonus', spellId, source: 'slot', level: waits ? 1 : 2, targetIds: [] }, {}, s.player);
    assert.equal(s.raw().pending?.kind === 'request', waits, spellId);
    s.db.close();
  }
});
