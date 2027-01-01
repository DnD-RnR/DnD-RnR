import { fighterClassLevel } from '../../shared/class-levels.mjs';
import { savesFirst } from './damage.mjs';
import { context } from './flow.mjs';
import { within } from './facts.mjs';
import { select } from './questions.mjs';
import { allies, canReact, isClass, react, resources } from './world.mjs';
import { define } from './window.mjs';

// Instead of dropping to 0 Hit Points. Protections that need no reaction are
// cheaper, so they come first unless whoever's turn it is decides otherwise.
define({
  id: 'revivification', rule: 'R68', name: 'Revivification (Rage of the Gods)', on: 'dropping',
  offer(f, event) {
    if (!f.divineForm || !(f.rageUses > 0) || !canReact(f) || !isClass(f, 'Barbarian', 14, 'Path of the Zealot')) return null;
    const open = event.open;
    if (!open.length) return null;
    return { useful: open.some(({ victim, saves }) => allies(f, victim.f) && !saves.length), price: 2, cost: `reakcja, 1 z ${f.rageUses} użyć Szału`,
      fields: open.length > 1 ? [select('target', 'Kogo ratujesz', open.map(({ victim }) => ({ value: victim.f.id, label: victim.f.name })))] : [],
      facts: values => [within(f, pick(event, values).victim.f, 30)], text: `Zamiast 0 PW: ${fighterClassLevel(f, 'Barbarian')} PW.` };
  },
  use(f, event, values) {
    const { b, log } = context(), entry = pick(event, values);
    if (savesFirst(entry, `${f.name}: Revivification`)) { entry.kept = true; log(b, `${entry.victim.f.name}: najpierw ${entry.first}, Revivification bez kosztu.`); return; }
    react(f, 'Revivification');
    f.rageUses--;
    resources(f, state => { state.rageUses = f.rageUses; });
    entry.victim.guard.revive = fighterClassLevel(f, 'Barbarian');
    log(b, `${f.name}: Revivification → ${entry.victim.f.name}, ${Math.min(entry.victim.guard.revive, entry.victim.f.maxHp)} PW zamiast 0.`);
  },
});
const pick = (event, values) => event.open.find(({ victim }) => victim.f.id === values.target) ?? event.open[0];
