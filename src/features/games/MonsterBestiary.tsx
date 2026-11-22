import { useEffect, useState } from 'react';
import { api } from '../../api';
import { Card } from '../../components/ui/Card';
import { MonsterStatBlock } from './MonsterStatBlock';
import type { BestiaryEntry, Enemy, SrdMonster } from './monster-library';

const initialFilters = { name: '', challengeRating: '', type: '', size: '' };
const crNumber = (value: string) => {
  const [numerator, denominator = 1] = value.split('/').map(Number);
  return numerator / denominator;
};
const options = (values: string[]) => [...new Set(values)];

export function MonsterBestiary({ monsters, canCopy, onCopy }: { monsters: Enemy[]; canCopy: boolean; onCopy: (id: string) => void }) {
  const [catalog, setCatalog] = useState<BestiaryEntry[] | null>(null);
  const [catalogError, setCatalogError] = useState('');
  const [catalogAttempt, setCatalogAttempt] = useState(0);
  const [filters, setFilters] = useState(initialFilters);
  const [id, setId] = useState('');
  const [monster, setMonster] = useState<SrdMonster | null>(null);
  const [detailError, setDetailError] = useState('');
  const [detailAttempt, setDetailAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    api<{ monsters: BestiaryEntry[] }>('/monsters/srd')
      .then(data => { if (current) { setCatalog(data.monsters); setCatalogError(''); } })
      .catch(() => { if (current) setCatalogError('Nie udało się wczytać bestiariusza.'); });
    return () => { current = false; };
  }, [catalogAttempt]);

  useEffect(() => {
    if (!id) return;
    let current = true;
    api<{ monster: SrdMonster }>(`/monsters/srd/${id}`)
      .then(data => { if (current) setMonster(data.monster); })
      .catch(() => { if (current) setDetailError('Nie udało się wczytać karty potwora.'); });
    return () => { current = false; };
  }, [id, detailAttempt]);

  function choose(next: string) {
    setId(next);
    setMonster(null);
    setDetailError('');
  }

  function filter(field: keyof typeof filters, value: string) {
    setFilters(previous => ({ ...previous, [field]: value }));
    choose('');
  }

  const name = filters.name.trim().toLocaleLowerCase('en');
  const matches = catalog?.filter(entry => entry.name.toLocaleLowerCase('en').includes(name)
    && (!filters.challengeRating || entry.challengeRating === filters.challengeRating)
    && (!filters.type || entry.type === filters.type)
    && (!filters.size || entry.size.split(' or ').includes(filters.size))) ?? [];
  const copied = monsters.some(entry => entry.id === id && entry.statBlock);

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
        <label>Potwór z SRD<select disabled={!matches.length} value={id} onChange={e => choose(e.target.value)}>
          <option value="">Wybierz potwora</option>
          {matches.map(entry => <option value={entry.id} key={entry.id}>{entry.name} · CR {entry.challengeRating}</option>)}
        </select></label>
        <p className="statistics-help" role="status">{matches.length ? `Wyniki: ${matches.length} z ${catalog.length}` : 'Brak potworów pasujących do filtrów.'}</p>
      </div>}
    </Card>
    {detailError && <><p className="form-error" role="alert">{detailError}</p><button type="button" className="text-button" onClick={() => { setDetailError(''); setDetailAttempt(value => value + 1); }}>Ponów wczytanie karty</button></>}
    {id && !monster && !detailError && <p role="status">Wczytywanie karty…</p>}
    {monster && <Card title={monster.name}>
      <dl className="gm-vitals"><div><dt>Maksymalne PW</dt><dd>{monster.hp}</dd></div><div><dt>Klasa pancerza</dt><dd>{monster.ac}</dd></div></dl>
      <button type="button" className="primary-button" disabled={!canCopy || copied} onClick={() => onCopy(monster.id)}>{copied ? 'W kampanii' : 'Dodaj do kampanii'}</button>
      <MonsterStatBlock monster={monster} saves={monster.savingThrows} walkingSpeed={monster.movement.walk ?? 0} />
    </Card>}
    <p className="monster-attribution" lang="en">This work includes material from the <a href="https://www.dndbeyond.com/srd">System Reference Document 5.2.1 (“SRD 5.2.1”)</a> by Wizards of the Coast LLC. The SRD 5.2.1 is licensed under the <a href="https://creativecommons.org/licenses/by/4.0/legalcode">Creative Commons Attribution 4.0 International License</a>.</p>
  </section>;
}
