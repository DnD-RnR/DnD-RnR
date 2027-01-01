import { checkDieFor, hasTimedModifier } from '../../shared/timed-effects.mjs';
import { beforeEveryRoll } from './d20.mjs';
import { confirmed, within } from './facts.mjs';
import { rollFor } from './questions.mjs';

// Lasting effects that change a d20 test and need a die or an answer. Those that
// only give Advantage, Disadvantage or a number are read from shared/timed-effects.mjs
// and shared/conditions.mjs, so the interface knows them before the roll.
beforeEveryRoll(event => {
  const { f, target } = event;
  if (event.kind === 'check') for (const { name, die } of checkDieFor(f, event.skill)) event.bonus += rollFor(f, `${name}: dodaj k${die} do tego testu`, 1, die);
  // Blindsight and Truesight see through Blur, but only within their range.
  if (event.kind === 'attack' && hasTimedModifier(target, 'blurred') && f.keenSight && !event.melee
    && !confirmed(f, [within(f, target, f.keenSight)], `ślepowidzenie albo prawdziwe widzenie do ${f.keenSight} stóp`, { byGm: false })) event.disadvantage = true;
});
