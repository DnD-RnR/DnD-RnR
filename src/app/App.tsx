import { GamesPage } from '../features/games/GamesPage';
import { GameSessionPage } from '../features/games/GameSessionPage';
import { GameEquipmentPage } from '../features/games/GameEquipmentPage';
import { MonstersPage } from '../features/games/MonstersPage';
import { ItemsCatalogPage } from '../features/games/ItemsCatalogPage';
import { PlayerGamePage } from '../features/games/PlayerGamePage';
import { useEffect, useRef, useState } from 'react';
import { api, type User, type Character } from '../api';
import { GamePage } from '../features/game/GamePage';
import { AccountPage, FirstPassword } from '../features/auth/AccountPage';
import { LoginPage } from '../features/auth/LoginPage';
import { AdminPage } from '../features/admin/AdminPage';
import { CreateCharacterPage } from '../features/characters/CreateCharacterPage';
import type { PageId } from './navigation';
import { loadOnce } from '../lib/live-sync';
import { ConnectionBanner } from '../components/layout/ConnectionBanner';
import { AppLayout } from '../components/layout/AppLayout';
import { CharactersPage } from '../features/characters/CharactersPage';

function loadInitialUser() {
  const token = new URLSearchParams(window.location.hash.slice(1)).get('preview-login');
  if (token) {
    window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
    return api<{ user: User }>('/preview-login', { token }).catch(() => api<{ user: User }>('/me'));
  }
  return api<{ user: User }>('/me');
}

export function App() {
  return <><ConnectionBanner /><Application /></>;
}

function Application() {
  const [gameWindowId] = useState(() => {
    const value = new URLSearchParams(window.location.search).get('gmGame');
    return value && /^[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value)) ? Number(value) : null;
  });
  const [activePage, setActivePage] = useState<PageId>('characters');
  const [selectedCharacter, setSelectedCharacter] = useState<Character | null>(null);
  const [playerGame] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    const session = params.get('playerSession');
    const character = params.get('character');
    return session && character && /^[1-9]\d*$/.test(session) && /^[1-9]\d*$/.test(character)
      && Number.isSafeInteger(Number(session)) && Number.isSafeInteger(Number(character))
      ? { sessionId: Number(session), characterId: Number(character) } : null;
  });
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [logoutPending, setLogoutPending] = useState(false);
  const [error, setError] = useState('');
  const initialUser = useRef<ReturnType<typeof loadInitialUser> | null>(null);
  useEffect(() => {
    // A signed-in person must not see the login form only because the network failed.
    const stop = loadOnce(() => {
      const attempt = initialUser.current ??= loadInitialUser();
      return attempt.catch(e => { if (initialUser.current === attempt) initialUser.current = null; throw e; });
    }, data => {
      setUser(data.user);
      if (data.user.role === 'gm') setActivePage('games');
      setLoading(false);
    }, () => setLoading(false));
    const expire = () => setUser(null);
    window.addEventListener('session-expired', expire);
    return () => { stop(); window.removeEventListener('session-expired', expire); };
  }, []);
  async function logout() {
    setLogoutPending(true); setError('');
    try { await api('/logout', {}); setUser(null); }
    catch { setError('Nie udało się wylogować. Spróbuj ponownie.'); }
    finally { setLogoutPending(false); }
  }
  if (loading) return <div className="loading-screen" role="status">Wczytywanie drużyny…</div>;
  if (!user) return <LoginPage onLogin={nextUser => { setUser(nextUser); setActivePage(nextUser.role === 'admin' ? 'admin' : nextUser.role === 'gm' ? 'games' : 'characters'); setError(''); }} />;
  if (user.mustChangePassword) return <FirstPassword user={user} onChanged={setUser} onLogout={logout} logoutPending={logoutPending} error={error} />;

  if (playerGame !== null && gameWindowId === null) return <div className="game-window-shell">
    <header className="game-window-toolbar"><a className="text-button" href={window.location.pathname}>← Moje postacie</a><span>{user.name} · Trwająca gra</span><button className="text-button" onClick={logout} disabled={logoutPending}>Wyloguj się</button></header>
    <main id="main" tabIndex={-1}>
      {error && <p role="alert" className="form-error">{error}</p>}
      <PlayerGamePage key={`${user.id}-${playerGame.characterId}-${playerGame.sessionId}`} characterId={playerGame.characterId} sessionId={playerGame.sessionId} onBack={() => window.location.assign(window.location.pathname)} />
    </main>
  </div>;

  if (gameWindowId !== null) {
    const params = new URLSearchParams(window.location.search);
    const characterId = Number(params.get('character'));
    const equipmentCharacterId = Number.isSafeInteger(characterId) && characterId > 0 ? characterId : null;
    return <div className="game-window-shell">
      <header className="game-window-toolbar"><a className="text-button" href={window.location.pathname}>← Wróć do gier</a><span>{user.name} · {user.role === 'gm' ? 'GM' : user.role === 'admin' ? 'Administrator' : 'Gracz'}</span><button className="text-button" onClick={logout} disabled={logoutPending}>Wyloguj się</button></header>
      <main id="main" tabIndex={-1}>
        {error && <p role="alert" className="form-error">{error}</p>}
        {user.role !== 'gm' ? <p role="alert" className="form-error">Widok gry jest dostępny tylko dla prowadzącego ją GM.</p>
          : params.get('equipment') === '1' ? <GameEquipmentPage key={`${user.id}-${gameWindowId}`} gameId={gameWindowId} characterId={equipmentCharacterId} />
          : <GameSessionPage key={`${user.id}-${gameWindowId}`} gameId={gameWindowId} userId={user.id} />}
      </main>
    </div>;
  }

  return (
    <AppLayout key={user.id} user={user} activePage={activePage} onNavigate={setActivePage} onLogout={logout} logoutPending={logoutPending}>
      {error && <p role="alert" className="form-error">{error}</p>}
      {activePage === 'admin' && user.role === 'admin' && <AdminPage onCreateCharacter={() => setActivePage('create-character')} />}
      {activePage === 'account' && <AccountPage user={user} onChanged={setUser} />}
      {activePage === 'create-character' && <CreateCharacterPage key={user.id} user={user} onBack={() => setActivePage(user.role === 'admin' ? 'admin' : 'characters')} />}
      {activePage === 'games' && <GamesPage key={user.id} user={user} />}
      {user.role === 'gm' && (activePage === 'private-monsters' || activePage === 'bestiary') &&
        <MonstersPage key={user.id} userId={user.id} catalog={activePage === 'bestiary' ? 'srd' : 'private'} />}
      {user.role === 'gm' && activePage === 'items' && <ItemsCatalogPage key={user.id} userId={user.id} />}
      {activePage === 'characters' && <CharactersPage onCreate={() => setActivePage('create-character')} onSelect={character => { setSelectedCharacter(character); setActivePage('game'); }} onEnter={(character, sessionId) => window.location.assign(`?playerSession=${sessionId}&character=${character.id}`)} />}
      {activePage === 'game' && selectedCharacter && <GamePage key={`${user.id}-${selectedCharacter.id}`} character={selectedCharacter} onBack={() => setActivePage('characters')} />}
    </AppLayout>
  );
}
