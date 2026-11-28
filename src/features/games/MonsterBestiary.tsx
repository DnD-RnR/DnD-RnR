import { useEffect, useState } from 'react';
import { Card } from '../../components/ui/Card';
import { MonsterStatBlock } from './MonsterStatBlock';
import { readBestiary, type Enemy, type SrdMonster } from './monster-library';

const initialFilters = { name: '', challengeRating: '', type: '', size: '' };
const crNumber = (value: string) => {
  const [numerator, denominator = 1] = value.split('/').map(Number);
  return numerator / denominator;
};
const options = (values: string[]) => [...new Set(values)];

export function MonsterBestiary({ monsters, canCopy, onCopy }: { monsters: Enemy[]; canCopy: boolean; onCopy: (id: string) => void }) {
  const [catalog, setCatalog] = useState<SrdMonster[] | null>(null);
  const [catalogError, setCatalogError] = useState('');
  const [catalogAttempt, setCatalogAttempt] = useState(0);
  const [filters, setFilters] = useState(initialFilters);
  const [id, setId] = useState('');

  useEffect(() => {
    let current = true;
    readBestiary()
      .then(cards => { if (current) { setCatalog([...cards].sort((a, b) => a.name.localeCompare(b.name, 'en'))); setCatalogError(''); } })
      .catch(() => { if (current) setCatalogError('Nie udało się wczytać bestiariusza.'); });
    return () => { current = false; };
  }, [catalogAttempt]);

  function filter(field: keyof typeof filters, value: string) {
    setFilters(previous => ({ ...previous, [field]: value }));
    setId('');
  }

  const name = filters.name.trim().toLocaleLowerCase('en');
  const matches = catalog?.filter(entry => entry.name.toLocaleLowerCase('en').includes(name)
    && (!filters.challengeRating || entry.challengeRating === filters.challengeRating)
    && (!filters.type || entry.type === filters.type)
    && (!filters.size || entry.size.split(' or ').includes(filters.size))) ?? [];
  const copied = monsters.some(entry => entry.id === id && entry.statBlock);
  const monster = catalog?.find(card => card.id === id);

  return <section id="monster-bestiary" className="monster-bestiary" aria-label="Bestiariusz SRD 5.2.1">
    <Card title="Bestiariusz SRD 5.2.1">
      {catalogError && <><p className="form-error" role="alert">{catalogError}</p><button type="button" className="text-button" onClick={() => { setCatalogError(''); setCatalogAttempt(value => value + 1); }}>Ponów wczytanie</button></>}
      {!catalog && !catalogError && <p role="status">Wczytywanie bestiariusza…</p>}
      {catalog && <div className="stack-form">
        <label>Nazwa potwora<input type="search" value={filters.name} onChange={e => filter('name', e.target.value)} /></label>
        <div className="battle-fields">
          <label>CR<select value={filters.challengeRating} onChange={e => filter('challengeRating', e.target.value)}>
            <option value="">Dowolny</option>
            {options(catalog.map(entry => entry.challengeRating)).sort((a, b) => crNumber(a) - crNumber(b)).map(cr => <option key={cr}>{cr}</option>)}
          </select></label>
          <label>Typ<select value={filters.type} onChange={e => filter('type', e.target.value)}>
            <option value="">Dowolny</option>
            {options(catalog.map(entry => entry.type)).sort().map(type => <option key={type}>{type}</option>)}
          </select></label>
          <label>Rozmiar<select value={filters.size} onChange={e => filter('size', e.target.value)}>
            <option value="">Dowolny</option>
            {['Tiny', 'Small', 'Medium', 'Large', 'Huge', 'Gargantuan'].map(size => <option key={size}>{size}</option>)}
          </select></label>
        </div>
        <label>Potwór z SRD<select disabled={!matches.length} value={id} onChange={e => setId(e.target.value)}>
          <option value="">Wybierz potwora</option>
          {matches.map(entry => <option value={entry.id} key={entry.id}>{entry.name} · CR {entry.challengeRating}</option>)}
        </select></label>
        <p className="statistics-help" role="status">{matches.length ? `Wyniki: ${matches.length} z ${catalog.length}` : 'Brak potworów pasujących do filtrów.'}</p>
      </div>}
    </Card>
    {monster && <Card title={monster.name}>
      <dl className="gm-vitals"><div><dt>Maksymalne PW</dt><dd>{monster.hp}</dd></div><div><dt>Klasa pancerza</dt><dd>{monster.ac}</dd></div></dl>
      <button type="button" className="primary-button" disabled={!canCopy || copied} onClick={() => onCopy(monster.id)}>{copied ? 'Skopiowano do prywatnego katalogu' : 'Skopiuj do prywatnego katalogu'}</button>
      <MonsterStatBlock monster={monster} saves={monster.savingThrows} walkingSpeed={monster.movement.walk ?? 0} />
    </Card>}
    <p className="monster-attribution" lang="en">This work includes material from the <a href="https://www.dndbeyond.com/srd">System Reference Document 5.2.1 (“SRD 5.2.1”)</a> by Wizards of the Coast LLC. The SRD 5.2.1 is licensed under the <a href="https://creativecommons.org/licenses/by/4.0/legalcode">Creative Commons Attribution 4.0 International License</a>.</p>
  </section>;
}
