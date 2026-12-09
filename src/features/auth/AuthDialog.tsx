import { useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Dialog } from '../../components/Dialog';
import { authMessage, type Authentication } from '../../services/auth/session';

type Mode = 'signIn' | 'register' | 'reset';
const modes: Mode[] = ['signIn', 'register', 'reset'];

export function AuthDialog({ auth, onClose }: { auth: Authentication; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const [mode, setMode] = useState<Mode>('signIn');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState(false);

  function changeMode(next: Mode) {
    setMode(next);
    setPassword('');
    setError('');
    setNotice(false);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    setNotice(false);
    try {
      if (mode === 'signIn') await auth.signIn(email, password);
      if (mode === 'register') await auth.register(email, password, i18n.language);
      if (mode === 'reset') {
        await auth.requestPasswordReset(email, i18n.language);
        setNotice(true);
      }
    } catch (failure) {
      setError(authMessage(failure));
    } finally {
      setPassword('');
      pending.current = false;
      setBusy(false);
    }
  }

  return (
    <Dialog title={t('auth.account')} onClose={onClose} compact busy={busy}>
      <form className="dialog-form" onSubmit={(event) => void submit(event)}>
        <div className="dialog-body auth-body">
          <div className="auth-actions">
            {modes.map((item) => (
              <button
                type="button"
                key={item}
                className="button button--small button--outline"
                disabled={busy}
                aria-pressed={mode === item}
                onClick={() => changeMode(item)}
              >
                {t(`auth.${item}`)}
              </button>
            ))}
          </div>
          <fieldset disabled={busy} className="auth-fields">
            <label>
              {t('auth.email')}
              <input
                autoFocus
                required
                type="email"
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </label>
            {mode !== 'reset' && (
              <label>
                {t('auth.password')}
                <input
                  required
                  type="password"
                  autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                  minLength={mode === 'register' ? 6 : undefined}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                />
              </label>
            )}
          </fieldset>
          {notice && <p role="status">{t('auth.resetSent')}</p>}
          {error && (
            <p className="error-text" role="alert">
              {t(error)}
            </p>
          )}
        </div>
        <div className="dialog-footer">
          <button type="submit" className="button button--primary" disabled={busy}>
            {t(`auth.${mode}`)}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
