import { useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useWorkspace } from '../../app/dependencies';
import { Dialog } from '../../components/Dialog';
import { authMessage, type Account, type Authentication } from '../../services/auth/session';
import { PasswordField } from './PasswordField';

type Feedback = { key: string; role: 'alert' | 'status'; scope?: Account };

export function AccountSecurity({
  account,
  auth,
  onSignedOut,
}: {
  account: Account;
  auth: Authentication;
  onSignedOut: () => void;
}) {
  const { t, i18n } = useTranslation();
  const { countPending } = useWorkspace();
  const [screen, setScreen] = useState<'overview' | 'password' | 'signOut'>('overview');
  const [pendingCount, setPendingCount] = useState(0);
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  const [feedback, setFeedback] = useState<Feedback>();
  const message = feedback && (!feedback.scope || feedback.scope === account) && (
    <p role={feedback.role} className={feedback.role === 'alert' ? 'error-text' : undefined}>
      {t(feedback.key)}
    </p>
  );

  async function perform(operation: () => Promise<string | void>, scope?: Account) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setFeedback(undefined);
    try {
      const key = await operation();
      if (key) setFeedback({ key, role: 'status', scope });
    } catch (failure) {
      setFeedback({ key: authMessage(failure), role: 'alert', scope });
    } finally {
      working.current = false;
      setBusy(false);
    }
  }

  async function signOut() {
    await auth.signOut();
    onSignedOut();
  }

  function beginSignOut() {
    void perform(async () => {
      const count = await countPending();
      if (count === 0) await signOut();
      else {
        setPendingCount(count);
        setScreen('signOut');
      }
    });
  }

  function clearPasswords() {
    setPassword('');
    setNewPassword('');
  }

  function cancel() {
    clearPasswords();
    setFeedback(undefined);
    setScreen('overview');
  }

  function changePassword(event: FormEvent) {
    event.preventDefault();
    void perform(async () => {
      try {
        await auth.changePassword(password, newPassword);
        setScreen('overview');
        return 'auth.passwordChanged';
      } finally {
        clearPasswords();
      }
    });
  }

  return (
    <section className="panel profile-card" aria-labelledby="account-security-heading">
      <h2 id="account-security-heading">{t('profile.security')}</h2>
      <div className="auth-body">
        <div className="account-email">{account.email}</div>
        <p>{t(account.emailVerified ? 'auth.verifiedLocal' : 'auth.unverified')}</p>
        {!account.emailVerified && (
          <div className="auth-actions">
            <button
              type="button"
              className="button button--outline"
              disabled={busy}
              onClick={() =>
                void perform(async () => {
                  await auth.sendVerification(i18n.language);
                  return 'auth.verificationSent';
                }, account)
              }
            >
              {t('auth.resend')}
            </button>
            <button
              type="button"
              className="button button--outline"
              disabled={busy}
              onClick={() => void perform(() => auth.refresh(), account)}
            >
              {t('auth.checkVerification')}
            </button>
          </div>
        )}
        <div className="auth-actions">
          <button
            type="button"
            className="button button--outline"
            disabled={busy}
            onClick={() => {
              setFeedback(undefined);
              setScreen('password');
            }}
          >
            {t('auth.changePassword')}
          </button>
          <button
            type="button"
            className="button button--outline"
            disabled={busy}
            onClick={beginSignOut}
          >
            {t('auth.signOut')}
          </button>
        </div>
        {screen === 'overview' && message}
      </div>
      {screen === 'password' && (
        <Dialog title={t('auth.changePassword')} onClose={cancel} compact busy={busy}>
          <form className="dialog-form" onSubmit={changePassword}>
            <div className="dialog-body auth-body">
              <fieldset className="auth-fields" disabled={busy}>
                <PasswordField
                  field="currentPassword"
                  autoComplete="current-password"
                  value={password}
                  onChange={setPassword}
                />
                <PasswordField
                  field="newPassword"
                  autoComplete="new-password"
                  minLength={6}
                  value={newPassword}
                  onChange={setNewPassword}
                />
              </fieldset>
              {message}
            </div>
            <div className="dialog-footer">
              <button
                type="button"
                className="button button--outline"
                disabled={busy}
                onClick={cancel}
              >
                {t('action.cancel')}
              </button>
              <button type="submit" className="button button--primary" disabled={busy}>
                {t('auth.changePassword')}
              </button>
            </div>
          </form>
        </Dialog>
      )}
      {screen === 'signOut' && (
        <Dialog title={t('auth.signOut')} onClose={cancel} compact busy={busy}>
          <div className="dialog-body auth-body">
            <p>{t('auth.signOutLocal')}</p>
            <p>{t('auth.pending', { count: pendingCount })}</p>
            {message}
          </div>
          <div className="dialog-footer">
            <button
              type="button"
              className="button button--outline"
              disabled={busy}
              onClick={cancel}
            >
              {t('action.cancel')}
            </button>
            <button
              type="button"
              className="button button--primary"
              disabled={busy}
              onClick={() => void perform(signOut)}
            >
              {t('auth.signOut')}
            </button>
          </div>
        </Dialog>
      )}
    </section>
  );
}
