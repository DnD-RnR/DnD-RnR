import definitions from '../../../shared/statistics.json' with { type: 'json' };
import type { MonsterFeature, MonsterStatBlock as StatBlock } from './monster-library';

const signed = (value: number) => value >= 0 ? `+${value}` : String(value);
const formatXp = new Intl.NumberFormat('pl-PL');
const movementModes = { walk: 'Chód', burrow: 'Kopanie', climb: 'Wspinaczka', fly: 'Lot', swim: 'Pływanie' } as const;
const senseNames: Record<string, string> = { darkvision: 'Widzenie w ciemności', blindsight: 'Ślepowidzenie', tremorsense: 'Wyczuwanie drgań', truesight: 'Prawdziwe widzenie' };

function featureLabel(feature: MonsterFeature) {
  if (feature.label) return feature.label;
  if (feature.recharge) return `${feature.name} (Recharge ${feature.recharge})`;
  const usage = feature.uses_per_day;
  return usage ? `${feature.name} (${usage.uses}/Day${usage.uses_lair ? `, or ${usage.uses_lair}/Day in Lair` : ''})` : feature.name;
}

// A creature made by a spell has a shorter card than a monster of the bestiary, also in battles saved before.
const shortCard = { skills: {}, senses: {}, tags: [], languages: [], gear: '', hpDice: '', lairActions: [], xpInLair: null, traits: [], bonusActions: [], reactions: [] };
export function MonsterStatBlock({ monster: card, saves, walkingSpeed }: { monster: Pick<StatBlock, 'size' | 'type' | 'abilities' | 'movement'> & Partial<StatBlock>; saves: Record<string, number | null>; walkingSpeed: number }) {
  const monster = { ...shortCard, ...card } as StatBlock;
  const movement = monster.movementNote && walkingSpeed === (monster.movement.walk ?? 0)
    ? monster.movementNote
    : (Object.keys(movementModes) as Array<keyof typeof movementModes>).flatMap(mode => {
      const distance = mode === 'walk' ? walkingSpeed : monster.movement[mode];
      if (distance == null || (mode === 'walk' && distance === 0)) return [];
      const hover = mode === 'fly' && monster.movement.hover ? ' (zawis)' : '';
      return `${movementModes[mode]} ${distance} stóp${hover}`;
    }).join(', ');
  const senses = monster.sensesNote || Object.entries(monster.senses).map(([name, distance]) => `${senseNames[name] ?? name} ${distance} stóp`).join(', ');
  const features = [
    { title: 'Zdolności i cechy', entries: monster.traits },
    { title: 'Akcje', entries: monster.actions },
    { title: 'Akcje dodatkowe', entries: monster.bonusActions },
    { title: 'Reakcje', entries: monster.reactions },
    { title: 'Akcje legendarne', entries: monster.legendaryActions.actions, intro: monster.legendaryActions.description },
    { title: 'Akcje leża', entries: monster.lairActions },
  ];
  const details = [
    ['Szybkość', movement || '0 stóp'],
    ['Inicjatywa', `${signed(monster.initiativeModifier)} (${monster.initiativeScore ?? 10 + monster.initiativeModifier})`],
    ['Kości PW', monster.hpDice], ['Premia z biegłości', signed(monster.profBonus)],
    ['Umiejętności', Object.entries(monster.skills).map(([name, value]) => `${name.replaceAll('_', ' ')} ${signed(value)}`).join(', ')],
    ['Zmysły', [senses, `Pasywna Percepcja ${monster.passivePerception}`].filter(Boolean).join(' · ')],
    ['Języki', monster.languages.join(', ')], ['Wyposażenie', monster.gear],
    ['Wrażliwości na obrażenia', monster.damageVulnerabilities.join(', ')], ['Odporności na obrażenia', monster.damageResistances.join(', ')],
    ['Niewrażliwości na obrażenia', monster.damageImmunities.join(', ')], ['Niewrażliwości na stany', monster.conditionImmunities.join(', ')],
  ];
  return <div className="monster-stat-block">
    <p>{monster.size} {monster.swarm ?? monster.type}{monster.tags.length > 0 && ` (${monster.tags.join(', ')})`}{monster.alignment && ` · ${monster.alignment}`}</p>
    <dl className="gm-vitals">
      <div><dt>CR</dt><dd>{monster.challengeRating}</dd></div>
      <div><dt>XP</dt><dd>{formatXp.format(monster.xp)}</dd></div>
      {monster.xpInLair !== null && <div><dt>XP w leżu</dt><dd>{formatXp.format(monster.xpInLair)}</dd></div>}
    </dl>
    <dl className="gm-secondary gm-exploration">{definitions.abilities.map(ability => {
      const save = saves[ability.id];
      return <div key={ability.id}><dt>{ability.short} / rzut obronny</dt><dd>{monster.abilities[ability.id]} / {save == null ? '—' : signed(save)}</dd></div>;
    })}</dl>
    <dl className="monster-facts">{details.filter(([, value]) => value).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    {features.filter(({ entries }) => entries.length).map(({ title, intro, entries }) => <section key={title}>
      <h3>{title}</h3>
      {intro && <p className="item-description" lang="en">{intro}</p>}
      <ul className="monster-features" lang="en">{entries.map((feature, index) => <li key={`${feature.name}-${index}`}>
        <strong>{featureLabel(feature)}.</strong> {feature.description}
      </li>)}</ul>
    </section>)}
  </div>;
}
