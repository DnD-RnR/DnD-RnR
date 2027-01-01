import { SpellRestControls, type LongRestPlan, type RestInProgress } from './SpellRestControls';
import { watchData } from '../../lib/live-sync';
import { MilestoneControls } from './MilestoneControls';
import { BattlePage } from './BattlePage';
import { MonstersPage } from './MonstersPage';
import { GameMemberCard, type GameMember as Member } from './GameMemberCard';
import { GameEditPanel } from './GameEditPanel';
import { useCallback, useEffect, useState } from 'react';
import { api, endWithConfirmation } from '../../api';
import { Card } from '../../components/ui/Card';

type Session = { game: { id: number; name: string; description: string }; members: Member[]; activeSession: { id: number; startedAt: number } | null; activeBattle: { sessionId: number; scene?: boolean } | null; longRest: LongRestPlan | null; rest?: RestInProgress | null };

export function GameSessionPage({ gameId, userId }: { gameId: number; userId: number }) {
  const [editing, setEditing] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [connectionLost, setConnectionLost] = useState(false);
  const load = useCallback(async () => {
    setSession(await api<Session>(`/games/${gameId}`));
  }, [gameId]);
  useEffect(() => {
    if (editing) return;
    return watchData(() => api<Session>(`/games/${gameId}`), data => { setSession(data); setError(''); setLoading(false); },
      e => { setError(e instanceof Error ? e.message : 'Nie udało się wczytać gry.'); setLoading(false); },
      connected => setConnectionLost(!connected));
  }, [editing, gameId]);
  useEffect(() => {
    const previous = document.title;
    document.title = session ? `${session.game.name} — GM | DnD RnR` : 'Gra — GM | DnD RnR';
    return () => { document.title = previous; };
  }, [session?.game.name]);
  async function refresh() {
    setPending(true); setError('');
    try { await load(); setMessage('Drużyna odświeżona.'); }
    catch (e) { setError(e instanceof Error ? e.message : 'Błąd połączenia.'); }
    finally { setPending(false); }
  }
  async function changeSession() {
    if (!session || pending) return;
    const current = session.activeSession;
    if (current && !window.confirm(`Zakończyć sesję? ${session.activeBattle?.scene ? 'Otwarta scena też się zamknie. ' : session.activeBattle ? 'Trwająca walka też się zakończy. ' : ''}Wszystkie postacie zakończą w niej udział. Nadal będą należeć do gry.`)) return;
    setPending(true); setError(''); setMessage('');
    try {
      const saved = await (current ? endWithConfirmation<{ backupFailed?: true }>(`/games/${gameId}/sessions/end`, { sessionId: current.id })
        : api<{ backupFailed?: true }>(`/games/${gameId}/sessions/start`, {}));
      if (!saved) return;
      setMessage(`${current ? 'Sesja zakończona.' : 'Sesja rozpoczęta. Właściciele mogą teraz dołączać swoimi postaciami.'}${saved.backupFailed ? ' Nie udało się zrobić automatycznej kopii danych. Gra działa normalnie, ale poproś opiekuna aplikacji o ręczną kopię.' : ''}`);
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : 'Błąd połączenia.'); }
    finally { setPending(false); }
  }
  async function kick(member: Member) {
    const current = session?.activeSession;
    if (!current || pending || !window.confirm(`Wyrzucić postać „${member.name}” z bieżącej sesji? Nadal będzie należeć do gry i może ponownie dołączyć do sesji.`)) return;
    setPending(true); setError(''); setMessage('');
    try {
      await api(`/games/${gameId}/sessions/${current.id}/participants/${member.id}/kick`, {});
      setMessage(`Postać „${member.name}” została wyrzucona z sesji.`);
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : 'Błąd połączenia.'); }
    finally { setPending(false); }
  }
  const members = session?.members.filter(m => m.status === 'accepted') ?? [];
  const participants = members.filter(m => m.participating);
  const absent = members.filter(m => !m.participating);
  if (new URLSearchParams(window.location.search).get('monsters') === '1' && session) return <MonstersPage key={gameId} userId={userId} game={session.game} />;
  if (new URLSearchParams(window.location.search).get('levelUp') === '1' && session) return <>
    <header className="page-heading"><a className="text-button" href={`?gmGame=${gameId}`}>← Wróć do gry</a><p className="eyebrow">{session.game.name} / ROZWÓJ POSTACI</p><h1>Awans postaci</h1></header>
    {error && <p role="alert" className="form-error">{error}</p>}
    <MilestoneControls gameId={gameId} members={session.members} onChanged={load} />
  </>;
  if (new URLSearchParams(window.location.search).get('battle') === '1' && session?.activeSession) return <BattlePage key={session.activeSession.id} gameId={gameId} userId={userId} sessionId={session.activeSession.id} members={session.members} />;
  if (editing) return <GameEditPanel gameId={gameId} onBack={() => { setEditing(false); void refresh(); }} />;
  return <>
    <header className="page-heading">
      <p className="eyebrow">PANEL GM / GRA</p>
      <div className="gm-game-heading">
        <h1>{session?.game.name ?? 'Gra'}</h1>
        {session && <span className={`gm-session-status${session.activeSession ? ' is-active' : ''}`} role="status">{session.activeSession ? 'Sesja trwa' : 'Sesja nieaktywna'}</span>}
      </div>
    </header>
    {error && <p role="alert" className="form-error">{error}</p>}
    {message && <p role="status">{message}</p>}
    {!loading && !session && <button type="button" className="text-button" disabled={pending} onClick={() => void refresh()}>Odśwież drużynę</button>}
    {loading ? <p role="status">Wczytywanie gry…</p> : session && <>
      <div className="gm-game-menu">
        <section className="gm-menu-group" aria-labelledby="gm-session-menu">
          <h2 id="gm-session-menu">Sesja i walka</h2>
          {session.activeSession ? <>
            <a className="gm-menu-action primary-button" href={`?gmGame=${gameId}&battle=1`}>{session.activeBattle?.scene ? 'Wróć do sceny' : session.activeBattle ? 'Wróć do walki' : 'Rozpocznij walkę'}</a>
            {!session.activeBattle && <a className="gm-menu-action" href={`?gmGame=${gameId}&battle=1&scene=1`}>Scena poza walką</a>}
            <button type="button" className="gm-menu-action is-danger" disabled={pending} onClick={() => void changeSession()}>Zakończ sesję</button>
          </> : <button type="button" className="gm-menu-action primary-button" disabled={pending} onClick={() => void changeSession()}>Rozpocznij sesję</button>}
        </section>
        <section className="gm-menu-group is-team" aria-labelledby="gm-team-menu">
          <h2 id="gm-team-menu">Drużyna</h2>
          <a className="gm-menu-action gm-equipment-link" href={`?gmGame=${gameId}&equipment=1`}>Przydziel ekwipunek</a>
          <a className="gm-menu-action" href={`?gmGame=${gameId}&levelUp=1`}>Awans postaci</a>
        </section>
        <section className="gm-menu-group is-tools" aria-labelledby="gm-tools-menu">
          <h2 id="gm-tools-menu">Narzędzia GM</h2>
          <a className="gm-menu-action" href={`?gmGame=${gameId}&monsters=1`}>Potwory</a>
          <button type="button" className="gm-menu-action" disabled={pending} onClick={() => setEditing(true)}>Edytuj grę</button>
        </section>
      </div>
      {session.activeSession && session.longRest && <SpellRestControls key={session.activeSession.id} gameId={gameId} plan={session.longRest} rest={session.rest ?? null} hasCharacters={participants.length > 0} onChanged={connectionLost ? load : undefined} />}
      <section aria-labelledby="participants-heading">
        <div className="gm-participants-heading">
          <h2 id="participants-heading">Postacie w bieżącej sesji ({participants.length})</h2>
          <button type="button" className="text-button" disabled={pending} onClick={() => void refresh()}>Odśwież drużynę</button>
        </div>
        <p>Do gry należy {members.length} postaci. Poniżej widać tylko te, które weszły do trwającej sesji. Lista aktualizuje się po zmianach.</p>
        {participants.length ? <div className="session-characters gm-character-row">{participants.map(m => <GameMemberCard key={m.id} member={m} gameId={gameId} pending={pending} onRemoved={load} onKick={() => void kick(m)} />)}</div> : <Card title="Drużyna czeka na bohaterów"><p>{session.activeSession ? 'Żadna postać nie weszła jeszcze do bieżącej sesji.' : 'Rozpocznij sesję, aby gracze mogli dołączyć.'}</p></Card>}
      </section>
      {!!absent.length && <details className="player-list"><summary>{'Postacie nale\u017c\u0105ce do gry poza sesj\u0105'} ({absent.length})</summary><div className="session-characters gm-character-row">{absent.map(m => <GameMemberCard key={m.id} member={m} gameId={gameId} pending={pending} onRemoved={load} />)}</div></details>}

    </>}
  </>;
}
