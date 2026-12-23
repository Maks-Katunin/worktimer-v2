import { useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useWorkspace } from '../../app/dependencies';
import { Dialog } from '../../components/Dialog';
import { authMessage, type Account, type Authentication } from '../../services/auth/session';
import { PasswordField } from './PasswordField';

type Feedback = { key: string; role: 'alert' | 'status'; scope?: Account };
type Success = Omit<Feedback, 'role'>;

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
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  const [feedback, setFeedback] = useState<Feedback>();
  const message = feedback && (!feedback.scope || feedback.scope === account) && (
    <p role={feedback.role} className={feedback.role === 'alert' ? 'error-text' : undefined}>
      {t(feedback.key)}
    </p>
  );

  async function perform(operation: () => Promise<Success | void>, scope?: Account) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setFeedback(undefined);
    try {
      const success = await operation();
      if (success) setFeedback({ ...success, role: 'status' });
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

  function cancel() {
    setFeedback(undefined);
    setScreen('overview');
  }

  function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    void perform(async () => {
      await auth.changePassword(
        String(fields.get('currentPassword') ?? ''),
        String(fields.get('newPassword') ?? ''),
      );
      setScreen('overview');
      return { key: 'auth.passwordChanged' };
    });
  }

  function checkVerification() {
    void perform(async () => {
      await auth.refresh();
      const session = auth.snapshot();
      if (session.kind !== 'account' || session.account.uid !== account.uid) return;
      return {
        key: session.account.emailVerified
          ? 'auth.verificationConfirmed'
          : 'auth.verificationPending',
        scope: session.account,
      };
    }, account);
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
                  return { key: 'auth.verificationSent', scope: account };
                }, account)
              }
            >
              {t('auth.resend')}
            </button>
            <button
              type="button"
              className="button button--outline"
              disabled={busy}
              onClick={checkVerification}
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
          <form id="change-password" className="dialog-form" onSubmit={changePassword}>
            <div className="dialog-body auth-body">
              <fieldset className="auth-fields" disabled={busy}>
                <label htmlFor="change-password-username">
                  {t('auth.email')}
                  <input
                    id="change-password-username"
                    name="username"
                    type="email"
                    autoComplete="username"
                    readOnly
                    value={account.email}
                  />
                </label>
                <PasswordField
                  id="change-current-password"
                  field="currentPassword"
                  autoComplete="current-password"
                />
                <PasswordField
                  id="change-new-password"
                  field="newPassword"
                  autoComplete="new-password"
                  minLength={6}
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
