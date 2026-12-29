import { useState, type FormEvent } from 'react';
import { api, type User } from '../../api';
import { Card } from '../../components/ui/Card';

type Changed = { user: User; onChanged: (user: User) => void };

function PasswordForm({ user, onChanged }: Changed) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget, values = new FormData(form);
    setError(''); setMessage('');
    if (values.get('newPassword') !== values.get('repeated')) return setError('Powtórzone hasło jest inne. Wpisz to samo nowe hasło dwa razy.');
    setPending(true);
    try {
      const result = await api<{ user: User }>('/account/password', { currentPassword: values.get('currentPassword'), newPassword: values.get('newPassword') });
      form.reset(); setMessage('Hasło zmienione. Pozostałe urządzenia zostały wylogowane.');
      onChanged(result.user);
    } catch (e) { setError(e instanceof Error ? e.message : 'Nie udało się zmienić hasła.'); }
    finally { setPending(false); }
  }
  return <form className="stack-form" onSubmit={submit}>
    <input type="hidden" name="username" autoComplete="username" value={user.username} readOnly />
    <label>Obecne hasło<input name="currentPassword" type="password" autoComplete="current-password" required maxLength={128} /></label>
    <label>Nowe hasło<input name="newPassword" type="password" autoComplete="new-password" required minLength={10} maxLength={128} /><small>Minimum 10 znaków. Kilka przypadkowych słów łatwo zapamiętać.</small></label>
    <label>Powtórz nowe hasło<input name="repeated" type="password" autoComplete="new-password" required minLength={10} maxLength={128} /></label>
    {error && <p className="form-error" role="alert">{error}</p>}{message && <p role="status">{message}</p>}
    <button className="primary-button" disabled={pending}>{pending ? 'Zapisywanie…' : 'Zmień hasło'}</button>
  </form>;
}

export function AccountPage({ user, onChanged }: Changed) {
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<{ text: string; failed?: boolean } | null>(null);
  async function logoutOthers() {
    setPending(true); setResult(null);
    try {
      const { loggedOut } = await api<{ loggedOut: number }>('/account/logout-others', {});
      setResult({ text: loggedOut ? 'Pozostałe urządzenia zostały wylogowane.' : 'To konto nie jest zalogowane na innych urządzeniach.' });
    } catch (e) { setResult({ text: e instanceof Error ? e.message : 'Nie udało się wylogować innych urządzeń.', failed: true }); }
    finally { setPending(false); }
  }
  return <><header className="page-heading"><p className="eyebrow">KONTO</p><h1>Moje konto</h1><p>Login: {user.username}</p></header>
    <div className="dashboard-grid">
      <Card title="Zmiana hasła"><PasswordForm user={user} onChanged={onChanged} /></Card>
      <Card title="Inne urządzenia"><p>Wyloguj konto wszędzie poza tą przeglądarką, na przykład po zgubieniu telefonu.</p>
        <button className="primary-button" disabled={pending} onClick={() => void logoutOthers()}>{pending ? 'Wylogowywanie…' : 'Wyloguj inne urządzenia'}</button>
        {result && <p role={result.failed ? 'alert' : 'status'} className={result.failed ? 'form-error' : undefined}>{result.text}</p>}
      </Card>
    </div>
  </>;
}

export function FirstPassword({ user, onChanged, onLogout, logoutPending, error }: Changed & { onLogout: () => void; logoutPending: boolean; error: string }) {
  return <div className="login-shell">
    <section className="login-intro"><span className="brand">◈ DnD <span>RnR</span></span><p className="eyebrow">WITAJ, {user.name.toUpperCase()}</p><h1>Ustaw własne hasło.</h1><p>Obecne hasło nadał administrator. Zmień je, aby znać je tylko Ty.</p></section>
    <main className="login-panel"><h2>Nowe hasło</h2>
      <PasswordForm user={user} onChanged={onChanged} />
      {error && <p className="form-error" role="alert">{error}</p>}
      <p className="login-help"><button className="text-button" onClick={onLogout} disabled={logoutPending}>Wyloguj się</button></p>
    </main>
  </div>;
}
