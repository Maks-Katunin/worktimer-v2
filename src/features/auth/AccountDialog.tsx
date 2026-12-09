import { useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useWorkspace } from '../../app/dependencies';
import { Dialog } from '../../components/Dialog';
import { authMessage, type Account, type Authentication } from '../../services/auth/session';

export function AccountDialog({
  account,
  auth,
  onClose,
}: {
  account: Account;
  auth: Authentication;
  onClose: () => void;
}) {
  const { t, i18n } = useTranslation();
  const { countPending } = useWorkspace();
  const [screen, setScreen] = useState<'overview' | 'password' | 'signOut'>('overview');
  const [pendingCount, setPendingCount] = useState(0);
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function perform(operation: () => Promise<void>) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await operation();
    } catch (failure) {
      setError(authMessage(failure));
    } finally {
      working.current = false;
      setBusy(false);
    }
  }

  function beginSignOut() {
    void perform(async () => {
      const count = await countPending();
      if (count === 0) {
        await auth.signOut();
      } else {
        setPendingCount(count);
        setScreen('signOut');
      }
    });
  }

  function changePassword(event: FormEvent) {
    event.preventDefault();
    void perform(async () => {
      try {
        await auth.changePassword(password, newPassword);
        setScreen('overview');
        setNotice('auth.passwordChanged');
      } finally {
        setPassword('');
        setNewPassword('');
      }
    });
  }

  return (
    <Dialog title={t('auth.account')} onClose={onClose} compact busy={busy}>
      {screen === 'overview' && (
        <div className="dialog-body auth-body">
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
                    setNotice('auth.verificationSent');
                  })
                }
              >
                {t('auth.resend')}
              </button>
              <button
                type="button"
                className="button button--outline"
                disabled={busy}
                onClick={() => void perform(() => auth.refresh())}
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
                setError('');
                setNotice('');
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
          {notice && <p role="status">{t(notice)}</p>}
          {error && (
            <p className="error-text" role="alert">
              {t(error)}
            </p>
          )}
        </div>
      )}
      {screen === 'password' && (
        <form className="dialog-form" onSubmit={changePassword}>
          <div className="dialog-body auth-body">
            <fieldset className="auth-fields" disabled={busy}>
              <label>
                {t('auth.currentPassword')}
                <input
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                />
              </label>
              <label>
                {t('auth.newPassword')}
                <input
                  type="password"
                  autoComplete="new-password"
                  minLength={6}
                  required
                  value={newPassword}
                  onChange={(event) => setNewPassword(event.target.value)}
                />
              </label>
            </fieldset>
            {error && (
              <p className="error-text" role="alert">
                {t(error)}
              </p>
            )}
          </div>
          <div className="dialog-footer">
            <button
              type="button"
              className="button button--outline"
              disabled={busy}
              onClick={() => {
                setPassword('');
                setNewPassword('');
                setError('');
                setScreen('overview');
              }}
            >
              {t('action.cancel')}
            </button>
            <button type="submit" className="button button--primary" disabled={busy}>
              {t('auth.changePassword')}
            </button>
          </div>
        </form>
      )}
      {screen === 'signOut' && (
        <>
          <div className="dialog-body auth-body">
            <p>{t('auth.signOutLocal')}</p>
            {pendingCount > 0 && <p>{t('auth.pending', { count: pendingCount })}</p>}
            {error && (
              <p className="error-text" role="alert">
                {t(error)}
              </p>
            )}
          </div>
          <div className="dialog-footer">
            <button
              type="button"
              className="button button--outline"
              disabled={busy}
              onClick={() => {
                setError('');
                setScreen('overview');
              }}
            >
              {t('action.cancel')}
            </button>
            <button
              type="button"
              className="button button--primary"
              disabled={busy}
              onClick={() => void perform(() => auth.signOut())}
            >
              {t('auth.signOut')}
            </button>
          </div>
        </>
      )}
    </Dialog>
  );
}
