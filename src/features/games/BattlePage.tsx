import { randomId } from '../../lib/id';
import { useEffect, useId, useMemo, useState, type KeyboardEvent } from 'react';
import { LiveBattle, useBattle } from './LiveBattle';
import type { GameMember } from './GameMemberCard';
import { Card } from '../../components/ui/Card';

import { bestiaryEnemy, readBestiary, readMonsters, watchMonsterCatalog, type Enemy } from './monster-library';
type Fighter = { id: string; name: string; memberId?: number; enemy?: EnemyChoice; initiative: string; initiativeRoll2?: string; hp: number | null; inLair?: boolean };
type EnemyChoice = Enemy & { source: 'private' | 'srd' };
const enemyKey = (enemy: EnemyChoice) => `${enemy.source}:${enemy.id}`;
const searchName = (value: string) => value.toLocaleLowerCase('pl').normalize('NFD').replace(/\p{M}/gu, '').replaceAll('ł', 'l');
const suggestionLimit = 40;
type Battle = { stage: 'enemies' | 'players' | 'initiative' | 'battle'; fighters: Fighter[]; round: number; turn: number };
const initial: Battle = { stage: 'enemies', fighters: [], round: 1, turn: 0 };

export function BattlePage({ members, sessionId, gameId, userId }: { members: GameMember[]; sessionId: number; gameId: number; userId: number }) {
  const controller = useBattle(gameId, sessionId);
  const [error, setError] = useState('');
  const [battle, setBattle] = useState<Battle>(initial);
  const [library, setLibrary] = useState<Enemy[]>([]);
  const [bestiary, setBestiary] = useState<Enemy[]>([]);
  const [catalogError, setCatalogError] = useState('');
  const [privateLoaded, setPrivateLoaded] = useState(false);
  const [bestiaryLoaded, setBestiaryLoaded] = useState(false);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState('');
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  const [highlighted, setHighlighted] = useState(-1);
  const searchId = useId();
  const resultsId = `${searchId}-results`;
  const [preparingNew, setPreparingNew] = useState(false);
  const savedBattle = controller.response?.battle;
  const choosingEnemies = Boolean(controller.response && !savedBattle?.active && (!savedBattle || preparingNew) && battle.stage === 'enemies');
  useEffect(() => { if (controller.response?.battle?.active) setPreparingNew(false); }, [controller.response?.battle?.active]);
  useEffect(() => {
    if (!choosingEnemies) return;
    let current = true;
    async function load() {
      try { const monsters = await readMonsters(userId); if (current) { setLibrary(monsters); setError(''); } }
      catch { if (current) setError('Nie udało się odczytać prywatnego katalogu potworów.'); }
      finally { if (current) setPrivateLoaded(true); }
    }
    void load();
    const stop = watchMonsterCatalog(userId, load);
    readBestiary().then(cards => {
      if (current) { setBestiary(cards.map(bestiaryEnemy).sort((a, b) => a.name.localeCompare(b.name, 'en'))); setCatalogError(''); }
    }).catch(() => { if (current) setCatalogError('Nie udało się wczytać bestiariusza SRD.'); })
      .finally(() => { if (current) setBestiaryLoaded(true); });
    return () => { current = false; stop(); };
  }, [userId, choosingEnemies]);
  const catalog = useMemo(() => {
    const from = (entries: Enemy[], source: EnemyChoice['source']) => entries.map(enemy => ({
      enemy: { ...enemy, source }, search: searchName(enemy.name),
    }));
    return [...from(library, 'private'), ...from(bestiary, 'srd')];
  }, [library, bestiary]);
  const search = searchName(query.trim());
  const terms = search.split(/\s+/);
  const matches = search ? catalog.filter(item => terms.every(term => item.search.includes(term))) : [];
  const options = matches.slice(0, suggestionLimit);
  const activeIndex = Math.min(highlighted, options.length - 1);
  const visible = suggestionsOpen && options.length > 0;
  const selectedEnemy = selected ? catalog.find(({ enemy }) => enemyKey(enemy) === selected)?.enemy : undefined;
  function closeSuggestions() { setSuggestionsOpen(false); setHighlighted(-1); }
  function selectEnemy(enemy: EnemyChoice) {
    setSelected(enemyKey(enemy));
    setQuery(enemy.name);
    closeSuggestions();
  }
  function handleSearchKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Escape' && suggestionsOpen) {
      event.preventDefault();
      closeSuggestions();
    } else if (event.key === 'Enter' && visible) {
      event.preventDefault();
      selectEnemy(options[Math.max(activeIndex, 0)].enemy);
    } else if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && search) {
      event.preventDefault();
      setSuggestionsOpen(true);
      const next = event.key === 'ArrowDown' ? Math.min(activeIndex + 1, options.length - 1)
        : activeIndex < 0 ? options.length - 1 : Math.max(activeIndex - 1, 0);
      setHighlighted(next);
    }
  }
  useEffect(() => {
    if (visible && activeIndex >= 0) document.getElementById(`${resultsId}-${activeIndex}`)?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, resultsId, visible]);
  const participants = members.filter(m => m.participating && m.status === 'accepted');
  const missing = battle.fighters.some(f => f.memberId !== undefined && !participants.some(m => m.id === f.memberId));
  function update(id: string, patch: Partial<Fighter>) { setBattle(b => ({ ...b, fighters: b.fighters.map(f => f.id === id ? { ...f, ...patch } : f) })); }
  function stage(next: Battle['stage']) { setBattle(b => ({ ...b, stage: next })); }
  if (controller.response?.battle?.active) return <>
    <div className="battle-toolbar battle-page-toolbar">
      <a className="text-button" href={`?gmGame=${gameId}`}>← Sesja</a>
      <a className="primary-button gm-equipment-link" href={`?gmGame=${gameId}&equipment=1`} target="_blank" rel="noopener">Przydziel ekwipunek</a>
    </div>
    <LiveBattle controller={controller} onReturnToExploration={() => window.location.assign(`?gmGame=${gameId}`)} />
  </>;
  if (controller.response?.battle && !preparingNew) return <><a className="text-button" href={`?gmGame=${gameId}`}>← Sesja</a><LiveBattle controller={controller} onReturnToExploration={() => window.location.assign(`?gmGame=${gameId}`)} /><button className="primary-button" onClick={() => { setBattle(initial); setPreparingNew(true); }}>Przygotuj następną walkę</button></>;
  if (!controller.response) return <><a className="text-button" href={`?gmGame=${gameId}`}>← Wróć do sesji</a>{controller.error ? <><p role="alert" className="form-error">{controller.error}</p><button className="primary-button" onClick={() => void controller.retry()}>Ponów wczytanie walki</button></> : <p role="status">Wczytywanie zapisanej walki…</p>}</>;
  return <>
    <header className="page-heading"><a className="text-button" href={`?gmGame=${gameId}`}>← Wróć do sesji</a><p className="eyebrow">PANEL GM / WALKA</p><h1>{battle.stage === 'battle' ? `Bitwa · Runda ${battle.round}` : 'Przygotowanie walki'}</h1>
      <p>Walka jest zapisywana w Firebase. Możesz wrócić do niej po odświeżeniu lub opuszczeniu strony.</p>
    </header>
    {(error || catalogError || controller.error) && <p role="alert" className="form-error">{error || catalogError || controller.error}</p>}
    {missing && <p role="alert" className="form-error">Jedna z wybranych postaci opuściła sesję. Wróć do wyboru postaci i usuń ją z walki.</p>}
    {battle.stage === 'enemies' && <Card title="1. Przeciwnicy">
      <div className="stack-form">
        <div className="catalog-search" onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) closeSuggestions(); }}>
          <label htmlFor={searchId}>Wyszukaj przeciwnika</label>
          <input id={searchId} type="search" role="combobox" autoComplete="off" aria-autocomplete="list" aria-expanded={visible}
            aria-controls={visible ? resultsId : undefined} aria-activedescendant={visible && activeIndex >= 0 ? `${resultsId}-${activeIndex}` : undefined}
            value={query} placeholder="Wpisz fragment nazwy, np. ogr" onFocus={() => setSuggestionsOpen(true)} onKeyDown={handleSearchKey}
            onChange={event => { setQuery(event.target.value); setSelected(''); setHighlighted(-1); setSuggestionsOpen(true); }} />
          {suggestionsOpen && search && <div className="catalog-results">
            {visible ? <div id={resultsId} role="listbox" aria-label="Pasujący przeciwnicy">
              {options.map(({ enemy }, index) => <button type="button" role="option" id={`${resultsId}-${index}`} key={enemyKey(enemy)}
                aria-selected={index === activeIndex} tabIndex={-1} onMouseDown={event => event.preventDefault()} onClick={() => selectEnemy(enemy)}>
                <strong>{enemy.name}</strong>
                <small>{enemy.source === 'private' ? 'Prywatny katalog GM' : 'Bestiariusz SRD'} · KP {enemy.ac} · PW {enemy.hp}{enemy.statBlock && ` · CR ${enemy.statBlock.challengeRating}`}</small>
              </button>)}
            </div> : <p role="status">{privateLoaded && bestiaryLoaded ? 'Brak wyników. Nazwy w bestiariuszu SRD są po angielsku.' : 'Wczytywanie katalogów…'}</p>}
            {matches.length > suggestionLimit && <p role="status">{matches.length} wyników. Dopisz fragment nazwy, aby zawęzić listę.</p>}
          </div>}
          {selectedEnemy && <small role="status">Wybrano: {selectedEnemy.name} · {selectedEnemy.source === 'private' ? 'Prywatny katalog GM' : 'Bestiariusz SRD'}</small>}
        </div>
        <a className="text-button" href={`?gmGame=${gameId}&monsters=1`}>Zarządzaj prywatnym katalogiem GM</a>
        <button className="primary-button" disabled={!selectedEnemy} onClick={() => { if (selectedEnemy) setBattle(b => ({ ...b, fighters: [...b.fighters, { id: randomId(), name: selectedEnemy.name, enemy: selectedEnemy, initiative: '', hp: selectedEnemy.hp }] })); }}>Dodaj przeciwnika do walki</button>
      </div>
      <ol>{battle.fighters.map((f, index) => <li key={f.id}>{f.name} · #{index + 1} <button className="text-button" onClick={() => setBattle(b => ({ ...b, fighters: b.fighters.filter(v => v.id !== f.id) }))}>Usuń</button></li>)}</ol>
      <button className="primary-button" disabled={!battle.fighters.some(f => f.enemy)} onClick={() => stage('players')}>Dalej: postacie</button>
    </Card>}
    {battle.stage === 'players' && <Card title="2. Postacie z aktywnej sesji"><div className="stack-form">
      {members.filter(m => m.participating || battle.fighters.some(f => f.memberId === m.id)).map(m => <label className="battle-check" key={m.id}><input type="checkbox" disabled={!m.participating && !battle.fighters.some(f => f.memberId === m.id)} checked={battle.fighters.some(f => f.memberId === m.id)} onChange={e => setBattle(b => ({ ...b, fighters: e.target.checked ? [...b.fighters, { id: randomId(), memberId: m.id, name: m.name, initiative: '', hp: m.statistics?.hp ?? null }] : b.fighters.filter(f => f.memberId !== m.id) }))} />{m.name} · {m.playerName}{!m.participating && ' (poza sesją)'}</label>)}
      {battle.fighters.filter(f => f.memberId !== undefined && !members.some(m => m.id === f.memberId)).map(f => <p key={f.id}>{f.name} · poza grą <button className="text-button" onClick={() => setBattle(b => ({ ...b, fighters: b.fighters.filter(v => v.id !== f.id) }))}>Usuń z walki</button></p>)}
      {!participants.length && <p>Brak postaci w aktywnej sesji.</p>}
      <button className="text-button" onClick={() => stage('enemies')}>← Przeciwnicy</button><button className="primary-button" disabled={missing || !battle.fighters.some(f => f.memberId !== undefined)} onClick={() => stage('initiative')}>Dalej: inicjatywa</button>
    </div></Card>}
    {battle.stage === 'initiative' && <Card title="3. Inicjatywa"><form className="stack-form" onSubmit={async e => {
      e.preventDefault();
      if (missing) return;
      const fighters = battle.fighters.map(f => f.memberId !== undefined
        ? { memberId: f.memberId, initiativeRoll: Number(f.initiative), initiativeRoll2: f.initiativeRoll2 ? Number(f.initiativeRoll2) : undefined }
        : { enemyId: f.enemy?.id, enemySource: f.enemy?.source, initiative: Number(f.initiative), inLair: f.inLair });
      if (await controller.mutate('start', { fighters })) setBattle(initial);
    }}>
      <p>Postaciom wpisz wynik k20. Aplikacja doliczy modyfikator z karty postaci i odejmie 2 za każdy poziom wyczerpania. Jeśli widzisz jedno pole przy rzucie z ułatwieniem lub utrudnieniem, wpisz wynik wybranej kości. Potworom wpisz wynik końcowy. Przy remisie decyduje kolejność dodawania.</p>
      {battle.fighters.map((f, i) => {
        const member = participants.find(m => m.id === f.memberId);
        const character = member?.character;
        const player = f.memberId !== undefined;
        const modifier = member?.statistics?.initiative;
        const advantage = (character?.class.includes('Barbarian') && character.level >= 7)
          || (character?.class.includes('Fighter') && character.level >= 3 && character.subclass === 'Champion');
        const statBlock = f.enemy?.statBlock;
        return <fieldset key={f.id}><legend>{f.name} · #{i + 1}</legend>
          <label>{player ? advantage ? 'Pierwsza k20' : 'Wynik k20' : 'Wynik końcowy'}
            <input required type="number" min={player ? 1 : -99} max={player ? 20 : 99} value={f.initiative} onChange={e => update(f.id, { initiative: e.target.value })} />
          </label>
          {advantage && <label>Druga k20 (ułatwienie)
            <input required type="number" min={1} max={20} value={f.initiativeRoll2 ?? ''} onChange={e => update(f.id, { initiativeRoll2: e.target.value })} />
          </label>}
          {modifier != null && <small>Modyfikator z karty {modifier >= 0 ? '+' : ''}{modifier}</small>}
          {statBlock && <small>Premia {statBlock.initiativeModifier >= 0 ? '+' : ''}{statBlock.initiativeModifier} · stała inicjatywa {statBlock.initiativeScore}</small>}
          {statBlock && (statBlock.legendaryActions.description.includes('in Lair') || [...statBlock.traits, ...statBlock.actions, ...statBlock.bonusActions, ...statBlock.reactions].some(feature => feature.uses_per_day?.uses_lair)) && <label className="battle-check">
            <input type="checkbox" checked={Boolean(f.inLair)} onChange={e => update(f.id, { inLair: e.target.checked })} />Potwór walczy we własnym leżu
          </label>}
        </fieldset>;
      })}
      <button type="button" className="text-button" onClick={() => stage('players')}>← Postacie</button><button className="primary-button" disabled={missing}>Rozpocznij bitwę</button>
    </form></Card>}
  </>;
}
