import { useEffect, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { App } from '../../app/App';
import { createEmulatorAuthentication } from '../../services/auth/firebaseEmulator';

const endpoint: string = import.meta.env.VITE_WORKTIMER_AUTH_EMULATOR_URL;

function loadAuthentication() {
  try {
    return createEmulatorAuthentication(endpoint);
  } catch {
    return null;
  }
}

const auth = loadAuthentication();

export function EmulatorWorkspace() {
  const { t } = useTranslation();
  return auth ? (
    <AuthenticatedWorkspace auth={auth} />
  ) : (
    <App authUnavailable={t('auth.error.configuration')} />
  );
}

function AuthenticatedWorkspace({
  auth,
}: {
  auth: NonNullable<ReturnType<typeof loadAuthentication>>;
}) {
  const { t } = useTranslation();
  const session = useSyncExternalStore(auth.subscribe, auth.snapshot);
  const account = session.kind === 'account' ? session.account : undefined;

  useEffect(() => {
    if (!account) return;
    const check = () => {
      if (document.visibilityState === 'visible' && navigator.onLine) {
        void auth.refresh().catch(() => undefined);
      }
    };
    check();
    window.addEventListener('focus', check);
    window.addEventListener('online', check);
    document.addEventListener('visibilitychange', check);
    const timer = !account.emailVerified ? window.setInterval(check, 20_000) : undefined;
    return () => {
      window.removeEventListener('focus', check);
      window.removeEventListener('online', check);
      document.removeEventListener('visibilitychange', check);
      if (timer !== undefined) window.clearInterval(timer);
    };
  }, [auth, account]);

  if (session.kind === 'loading')
    return (
      <div role="status" className="main-content">
        {t('status.loading')}
      </div>
    );
  return <App key={session.generation} auth={auth} account={account} />;
}
