import { useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Dialog } from '../../components/Dialog';
import { authMessage, type Authentication } from '../../services/auth/session';
import { PasswordField } from './PasswordField';

type Mode = 'signIn' | 'register' | 'reset';
const modes: Mode[] = ['signIn', 'register', 'reset'];

export function AuthDialog({ auth, onClose }: { auth: Authentication; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const [mode, setMode] = useState<Mode>('signIn');
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState(false);

  function changeMode(next: Mode) {
    setMode(next);
    setError('');
    setNotice(false);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current) return;
    const fields = new FormData(event.currentTarget);
    const email = String(fields.get(mode === 'reset' ? 'email' : 'username') ?? '');
    const password = String(fields.get('password') ?? '');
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
      pending.current = false;
      setBusy(false);
    }
  }

  return (
    <Dialog title={t('auth.account')} onClose={onClose} compact busy={busy}>
      <form id={`auth-${mode}`} className="dialog-form" onSubmit={(event) => void submit(event)}>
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
                id={`auth-${mode}-email`}
                name={mode === 'reset' ? 'email' : 'username'}
                required
                type="email"
                autoComplete={mode === 'reset' ? 'email' : 'username'}
                autoCapitalize="none"
                spellCheck={false}
              />
            </label>
            {mode !== 'reset' && (
              <PasswordField
                key={mode}
                id={`auth-${mode}-password`}
                field="password"
                autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                minLength={mode === 'register' ? 6 : undefined}
              />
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
