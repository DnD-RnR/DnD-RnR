import { useEffect, useId, useRef, useState } from 'react';
import { Card } from '../../components/ui/Card';
import definitions from '../../../shared/statistics.json' with { type: 'json' };
import { blankEnemy, copyMonster, monsterSearchName, saveMonster, readMonsters, watchMonsterCatalog, type Enemy } from './monster-library';
import { MonsterBestiary } from './MonsterBestiary';
import { MonsterStatBlock } from './MonsterStatBlock';

type MonsterCatalog = 'private' | 'srd';

export function MonstersPage({ userId, catalog, game }: { userId: number; catalog?: MonsterCatalog; game?: { id: number; name: string } }) {
  const [monsters, setMonsters] = useState<Enemy[]>([]);
  const [draft, setDraft] = useState<Enemy | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  const [ready, setReady] = useState(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const [gameCatalog, setGameCatalog] = useState<MonsterCatalog>('private');
  const showBestiary = (catalog ?? gameCatalog) === 'srd';
  const selected = monsters.find(monster => monster.id === selectedId);
  const search = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const listId = useId();
  const searchId = listId + '-search';
  const panelId = !showBestiary && !draft ? selected?.id : undefined;
  const phrase = monsterSearchName(query.trim());
  const matches = phrase ? monsters.filter(monster => monsterSearchName(monster.name).includes(phrase)) : monsters;

  useEffect(() => { if (panelId) panel.current?.focus(); }, [panelId]);
  useEffect(() => {
    let current = true;
    async function load() {
      try { const catalog = await readMonsters(userId); if (current) { setMonsters(catalog); setReady(true); setError(''); } }
      catch { if (current) { setReady(false); setError('Nie udało się odczytać katalogu potworów.'); } }
    }
    void load();
    const stop = watchMonsterCatalog(userId, load);
    return () => { current = false; stop(); };
  }, [userId]);

  async function saveChange(request: () => Promise<Enemy[]>, success: string) {
    if (pending) return false;
    setPending(true);
    try {
      setMonsters(await request());
      setError(''); setMessage(success);
      return true;
    } catch (e) { setError(e instanceof Error ? e.message : 'Błąd zapisu.'); return false; }
    finally { setPending(false); }
  }

  function openMonster(monster: Enemy) {
    setSelectedId(monster.id);
    setMessage('');
  }

  function returnToList() {
    setSelectedId(null);
    requestAnimationFrame(() => search.current?.focus({ preventScroll: true }));
  }

  async function removeMonster(monster: Enemy) {
    if (pending || !window.confirm(`Usunąć potwora „${monster.name}” z prywatnego katalogu?`)) return;
    if (await saveChange(() => saveMonster(userId, 'delete', monster), 'Potwór usunięty.')) returnToList();
  }

  return <>
    <header className="page-heading">
      {game && <><a className="text-button" href={'?gmGame=' + game.id}>← Wróć do gry</a><p className="eyebrow">{game.name} / POTWORY</p></>}
      <h1>{game ? 'Katalogi potworów' : showBestiary ? 'Bestiariusz SRD' : 'Prywatne potwory'}</h1>
    </header>
    {game && <nav className="game-tabs" aria-label="Katalogi potworów">
      <button type="button" className={showBestiary ? 'game-tab' : 'game-tab is-active'} aria-current={showBestiary ? undefined : 'page'} onClick={() => setGameCatalog('private')}>Prywatny katalog GM</button>
      <button type="button" className={showBestiary ? 'game-tab is-active' : 'game-tab'} aria-current={showBestiary ? 'page' : undefined} onClick={() => setGameCatalog('srd')}>Bestiariusz SRD 5.2.1</button>
    </nav>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {message && <p role="status">{message}</p>}
    {showBestiary ? <MonsterBestiary monsters={monsters} canCopy={ready && !pending}
      onCopy={id => void saveChange(() => copyMonster(userId, id), 'Kopia potwora dodana do prywatnego katalogu.')} /> : <>
      {!draft && !selected && <section className="private-monster-browser" aria-label="Lista prywatnych potworów">
        <div className="private-monster-tools">
          <div className="catalog-search private-monster-search">
            <label htmlFor={searchId}>Wyszukaj potwora</label>
            <div className="private-monster-search-field">
              <span aria-hidden="true" className="private-monster-search-icon" />
              <input ref={search} id={searchId} type="search" autoComplete="off" aria-controls={listId}
                placeholder="Wpisz fragment nazwy" value={query} onChange={e => setQuery(e.target.value)} onKeyDown={e => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing && phrase && matches.length) openMonster(matches[0]);
                }} />
            </div>
          </div>
          <button type="button" className="primary-button" disabled={!ready || pending} onClick={() => { setDraft(blankEnemy()); setMessage(''); }}>Dodaj potwora</button>
        </div>
        {!ready && !error && <p className="private-monster-list-status" role="status">Wczytywanie katalogu…</p>}
        {ready && !monsters.length && <p className="private-monster-list-status">Dodaj własnego potwora lub wybierz kartę z bestiariusza.</p>}
        {ready && monsters.length > 0 && !matches.length && <p className="private-monster-list-status" role="status">Brak potworów pasujących do wyszukiwania.</p>}
        <ul id={listId} className="private-monster-list" aria-label={phrase ? 'Pasujące potwory' : 'Wszystkie prywatne potwory'} hidden={!matches.length}>
          {matches.map(monster => <li key={monster.id}>
            <button type="button" className="private-monster-open" onClick={() => openMonster(monster)}>{monster.name}<span aria-hidden="true">›</span></button>
            <button type="button" className="private-monster-remove" disabled={pending} aria-label={`Usuń potwora ${monster.name}`}
              title="Usuń potwora" onClick={() => void removeMonster(monster)}><span className="trash-icon" aria-hidden="true" /></button>
          </li>)}
        </ul>
      </section>}

      {draft && <Card title={selectedId === draft.id ? 'Edytuj potwora' : 'Nowy potwór'}><form className="stack-form" onSubmit={async e => {
        e.preventDefault();
        const monster = { ...draft, name: draft.name.trim() };
        if (!monster.name) { setError('Podaj nazwę potwora.'); return; }
        if (await saveChange(() => saveMonster(userId, selectedId === draft.id ? 'update' : 'create', monster), 'Potwór zapisany.')) {
          setSelectedId(monster.id);
          setDraft(null);
        }
      }}>
        <label>Nazwa<input autoFocus required maxLength={80} value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} /></label>
        <div className="battle-fields">{(['hp', 'ac', 'speed'] as const).map(field => <label key={field}>{({ hp: 'Maksymalne PW', ac: 'Klasa pancerza', speed: 'Szybkość (stopy)' })[field]}<input required type="number" min={field === 'hp' ? 1 : 0} max={9999} value={draft[field]} onChange={e => setDraft({ ...draft, [field]: Number(e.target.value) })} /></label>)}</div>
        <div className="battle-fields">{definitions.abilities.map(a => <label key={a.id}>Rzut obronny: {a.short}<input required type="number" min={-30} max={40} value={draft.saves[a.id]} onChange={e => setDraft({ ...draft, saves: { ...draft.saves, [a.id]: Number(e.target.value) } })} /></label>)}</div>
        <label>{draft.statBlock ? 'Notatki GM' : 'Ataki, obrażenia, zdolności i odporności'}<textarea maxLength={5000} value={draft.notes} onChange={e => setDraft({ ...draft, notes: e.target.value })} /></label>
        <div className="battle-toolbar">
          <button className="primary-button" disabled={pending}>Zapisz potwora</button>
          <button type="button" className="text-button" disabled={pending} onClick={() => { setDraft(null); if (!selected) returnToList(); }}>Anuluj</button>
        </div>
      </form></Card>}

      {!draft && selected && <div ref={panel} tabIndex={-1} role="region" aria-label={selected.name} className="private-monster-catalog private-monster-detail">
        <div className="battle-toolbar"><button type="button" className="text-button" onClick={returnToList}>← Wróć do listy potworów</button></div>
        <Card title={selected.name} actions={<div className="battle-toolbar">
          <button type="button" className="text-button" disabled={pending} onClick={() => { setDraft({ ...selected, saves: { ...selected.saves } }); setMessage(''); }}>Edytuj</button>
          <button type="button" className="text-button danger-button" disabled={pending} onClick={() => void removeMonster(selected)}>Usuń</button>
        </div>}>
          <dl className="gm-vitals"><div><dt>Maksymalne PW</dt><dd>{selected.hp}</dd></div><div><dt>Klasa pancerza</dt><dd>{selected.ac}</dd></div><div><dt>Szybkość (stopy)</dt><dd>{selected.speed}</dd></div></dl>
          {selected.statBlock ? <MonsterStatBlock monster={selected.statBlock} walkingSpeed={selected.speed} saves={selected.saves} />
            : <dl className="gm-secondary gm-exploration">{definitions.abilities.map(a => <div key={a.id}><dt>Rzut obronny: {a.short}</dt><dd>{selected.saves[a.id] >= 0 ? '+' : ''}{selected.saves[a.id]}</dd></div>)}</dl>}
          {selected.notes && <p className="item-description">{selected.notes}</p>}
        </Card>
      </div>}
    </>}
  </>;
}
