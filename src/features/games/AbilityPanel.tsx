import type { useBattle } from './LiveBattle';
import { AbilityList } from './AbilityList';
import { AbilityControls } from './AbilityControls';
import { BarbarianControls, CheckForm } from './BarbarianControls';
import { BarbarianFeatures } from './BarbarianFeatures';
import { PsiWarriorControls } from './PsiWarriorControls';
import { SpeciesControls } from './SpeciesControls';
import { WarlockControls } from './WarlockControls';

// Everything that the creatures of this person can use now, in one place. Passive
// features are not here: the server adds them by itself.
export function AbilityPanel({ controller, turn }: { controller: ReturnType<typeof useBattle>; turn: boolean }) {
  const { response, pending, mutate } = controller, b = response!.battle!, actor = b.fighters[b.turn];
  const own = b.fighters.filter(f => f.characterId && response!.controlledIds.includes(f.id) && f.deathFailures < 3);
  const offered = b.fighters.filter(f => response!.abilities?.[f.id]?.length);
  return <section className="card ability-panel" aria-label="Zdolności postaci"><h2>Zdolności postaci</h2>
    {offered.map(f => <section key={f.id} aria-label={`Dostępne teraz: ${f.name}`}><h3>{offered.length > 1 || response!.gm ? `${f.name}: dostępne teraz` : 'Dostępne teraz'}</h3>
      <AbilityList abilities={response!.abilities![f.id]} pending={pending} onSend={body => mutate('act', { actorId: f.id, ...body })} /></section>)}
    {turn && <AbilityControls key={actor.id} controller={controller} actor={actor} />}
    <PsiWarriorControls controller={controller} />
    <BarbarianControls controller={controller} /><BarbarianFeatures controller={controller} /><WarlockControls controller={controller} />
    <SpeciesControls controller={controller} />
    {own.map(f => <CheckForm key={`check-${f.id}`} f={f} controller={controller} title={own.length > 1 ? `Test cechy / rzut obronny: ${f.name}` : undefined} />)}
  </section>;
}
