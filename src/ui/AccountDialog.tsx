import { useState, type FormEvent } from 'react';
import { useCloud, type CloudSession } from '../store/cloud';
import { Dialog } from './Dialog';
import { backendErrorText, showNotice } from './notices';
import { InfoHint } from './InfoHint';

/** Sign in, create an account, change the password, sign out. No e-mails are sent. */
export function AccountDialog({ cloud, onClose }: { cloud: CloudSession; onClose: () => void }) {
  const user = useCloud((s) => s.user);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (action: () => Promise<unknown>, done?: () => void) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      done?.();
    } catch (e) {
      console.error(e);
      setError(backendErrorText(e));
    } finally {
      setBusy(false);
    }
  };

  if (user) {
    const changePassword = (e: FormEvent) => {
      e.preventDefault();
      void run(
        () => cloud.changePassword(password),
        () => {
          setPassword('');
          showNotice({ kind: 'info', text: 'Das Passwort wurde geändert.' });
        },
      );
    };
    return (
      <Dialog title="Konto" onClose={onClose}>
        <p>
          Angemeldet als <strong data-testid="account-email">{user.email}</strong>
        </p>
        <form className="form" onSubmit={changePassword}>
          <label>
            Neues Passwort
            <input
              type="password"
              autoComplete="new-password"
              minLength={8}
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          {error && (
            <p className="form-errors" role="alert">
              {error}
            </p>
          )}
          <div className="dialog-actions">
            <button type="submit" disabled={busy}>
              Passwort ändern
            </button>
            <span className="spacer" />
            <button type="button" disabled={busy} onClick={() => void run(() => cloud.signOut(), onClose)}>
              Abmelden
            </button>
          </div>
        </form>
      </Dialog>
    );
  }

  const signIn = (e: FormEvent) => {
    e.preventDefault();
    void run(() => cloud.signIn(email.trim(), password), onClose);
  };
  const signUp = () => {
    if (!email.trim()) return setError('Bitte E-Mail-Adresse angeben.');
    if (password.length < 8) return setError('Das Passwort braucht mindestens 8 Zeichen.');
    void run(() => cloud.signUp(email.trim(), password), onClose);
  };

  return (
    <Dialog title="Anmelden" onClose={onClose}>
      <form className="form" onSubmit={signIn}>
        <label>
          E-Mail-Adresse
          <input
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        <label>
          Passwort
          <input
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        {error && (
          <p className="form-errors" role="alert">
            {error}
          </p>
        )}
        <div className="dialog-actions">
          <button type="submit" className="primary" disabled={busy}>
            Anmelden
          </button>
          <button type="button" disabled={busy} onClick={signUp}>
            Konto erstellen
          </button>
        </div>
      </form>
      <InfoHint>
        Mit einem Konto liegen Projekte in der Cloud und können mit anderen geteilt werden. Es werden keine E-Mails
        verschickt; ein neues Konto ist sofort nutzbar. Passwort: mindestens 8 Zeichen.
      </InfoHint>
    </Dialog>
  );
}
