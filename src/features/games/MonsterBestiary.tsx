import { useDismissOutside } from '../../lib/useDismissOutside';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { Card } from '../../components/ui/Card';
import { MonsterStatBlock } from './MonsterStatBlock';
import { readBestiary, type Enemy, type SrdMonster } from './monster-library';

const initialFilters = { name: '', challengeRating: '', type: '', size: '' };
const crNumber = (value: string) => {
  const [numerator, denominator = 1] = value.split('/').map(Number);
  return numerator / denominator;
};
const options = (values: string[]) => [...new Set(values)];
const suggestionLimit = 40;

export function MonsterBestiary({ monsters, canCopy, onCopy }: { monsters: Enemy[]; canCopy: boolean; onCopy: (id: string) => void }) {
  const [catalog, setCatalog] = useState<SrdMonster[] | null>(null);
  const [catalogError, setCatalogError] = useState('');
  const [catalogAttempt, setCatalogAttempt] = useState(0);
  const [filters, setFilters] = useState(initialFilters);
  const [id, setId] = useState('');
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  const [highlighted, setHighlighted] = useState(-1);
  const searchId = useId();
  const resultsId = `${searchId}-results`;
  const card = useRef<HTMLDivElement>(null);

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
    setHighlighted(-1);
    setSuggestionsOpen(true);
  }

  const name = filters.name.trim().toLocaleLowerCase('en');
  const matches = catalog?.filter(entry => entry.name.toLocaleLowerCase('en').includes(name)
    && (!filters.challengeRating || entry.challengeRating === filters.challengeRating)
    && (!filters.type || entry.type === filters.type)
    && (!filters.size || entry.size.split(' or ').includes(filters.size))) ?? [];
  const suggestions = matches.slice(0, suggestionLimit);
  const activeIndex = Math.min(highlighted, suggestions.length - 1);
  const visible = suggestionsOpen && suggestions.length > 0;
  const copied = monsters.some(entry => entry.id === id && entry.statBlock);
  const monster = matches.find(entry => entry.id === id);

  function closeSuggestions() {
    setSuggestionsOpen(false);
    setHighlighted(-1);
  }

  function choose(entry: SrdMonster) {
    setId(entry.id);
    closeSuggestions();
  }

  const picker = useDismissOutside<HTMLDivElement>(closeSuggestions);
  function handleSearchKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Escape' && suggestionsOpen) {
      event.preventDefault();
      closeSuggestions();
    } else if (event.key === 'Enter' && visible) {
      event.preventDefault();
      choose(suggestions[Math.max(activeIndex, 0)]);
    } else if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && suggestions.length) {
      event.preventDefault();
      setSuggestionsOpen(true);
      setHighlighted(event.key === 'ArrowDown' ? Math.min(activeIndex + 1, suggestions.length - 1)
        : activeIndex < 0 ? suggestions.length - 1 : Math.max(activeIndex - 1, 0));
    }
  }

  useEffect(() => {
    if (visible && activeIndex >= 0) document.getElementById(`${resultsId}-${activeIndex}`)?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, resultsId, visible]);

  useEffect(() => {
    if (id) card.current?.focus();
  }, [id]);

  return <section id="monster-bestiary" className="monster-bestiary" aria-label="Bestiariusz SRD 5.2.1">
    <Card title="Bestiariusz SRD 5.2.1">
      {catalogError && <><p className="form-error" role="alert">{catalogError}</p><button type="button" className="text-button" onClick={() => { setCatalogError(''); setCatalogAttempt(value => value + 1); }}>Ponów wczytanie</button></>}
      {!catalog && !catalogError && <p role="status">Wczytywanie bestiariusza…</p>}
      {catalog && <div className="stack-form" {...picker}>
        <div className="catalog-search">
          <label htmlFor={searchId}>Nazwa potwora</label>
          <input id={searchId} type="search" role="combobox" autoComplete="off" aria-autocomplete="list" aria-expanded={visible}
            aria-controls={visible ? resultsId : undefined} aria-activedescendant={visible && activeIndex >= 0 ? `${resultsId}-${activeIndex}` : undefined}
            value={filters.name} placeholder="Wpisz fragment nazwy, np. ogre" onChange={e => filter('name', e.target.value)}
            onFocus={() => setSuggestionsOpen(true)} onClick={() => setSuggestionsOpen(true)} onKeyDown={handleSearchKey} />
          {visible && <div className="catalog-results">
            <div id={resultsId} role="listbox" aria-label="Pasujące potwory z SRD">
              {suggestions.map((entry, index) => <button type="button" role="option" id={`${resultsId}-${index}`} key={entry.id}
                aria-selected={index === activeIndex} tabIndex={-1} onMouseDown={event => event.preventDefault()} onClick={() => choose(entry)}>
                <strong>{entry.name}</strong><small>CR {entry.challengeRating} · {entry.type} · {entry.size}</small>
              </button>)}
            </div>
            {matches.length > suggestionLimit && <p>{suggestionLimit} z {matches.length} wyników. Zawęź nazwę lub filtry, aby zobaczyć pozostałe.</p>}
          </div>}
        </div>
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
        <p className="statistics-help" role="status">{matches.length ? `Wyniki: ${matches.length} z ${catalog.length}` : 'Brak potworów pasujących do filtrów.'}</p>
      </div>}
    </Card>
    {monster && <div ref={card} tabIndex={-1} role="region" aria-label={monster.name}><Card title={monster.name}>
      <dl className="gm-vitals"><div><dt>Maksymalne PW</dt><dd>{monster.hp}</dd></div><div><dt>Klasa pancerza</dt><dd>{monster.ac}</dd></div></dl>
      <button type="button" className="primary-button" disabled={!canCopy || copied} onClick={() => onCopy(monster.id)}>{copied ? 'Skopiowano do prywatnego katalogu' : 'Skopiuj do prywatnego katalogu'}</button>
      <MonsterStatBlock monster={monster} saves={monster.savingThrows} walkingSpeed={monster.movement.walk ?? 0} />
    </Card></div>}
    <p className="monster-attribution" lang="en">This work includes material from the <a href="https://www.dndbeyond.com/srd">System Reference Document 5.2.1 (“SRD 5.2.1”)</a> by Wizards of the Coast LLC. The SRD 5.2.1 is licensed under the <a href="https://creativecommons.org/licenses/by/4.0/legalcode">Creative Commons Attribution 4.0 International License</a>.</p>
  </section>;
}
