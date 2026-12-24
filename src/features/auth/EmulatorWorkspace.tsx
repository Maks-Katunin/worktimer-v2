import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { getApp } from 'firebase/app';
import { connectFirestoreEmulator, getFirestore } from 'firebase/firestore';
import { useTranslation } from 'react-i18next';
import { App } from '../../app/App';
import { firestoreSync } from '../../services/sync/firestoreTransport';
import {
  createEmulatorAuthentication,
  validEmulatorUrl,
} from '../../services/auth/firebaseEmulator';

const endpoint: string = import.meta.env.VITE_WORKTIMER_AUTH_EMULATOR_URL;

function loadAuthentication() {
  try {
    return createEmulatorAuthentication(endpoint);
  } catch {
    return null;
  }
}

const auth = loadAuthentication();
const firestoreEndpoint: string | undefined = import.meta.env.VITE_WORKTIMER_FIRESTORE_EMULATOR_URL;
const firestore =
  auth && firestoreEndpoint && validEmulatorUrl(firestoreEndpoint)
    ? getFirestore(getApp('worktimer-emulator'))
    : undefined;
if (firestore && firestoreEndpoint) {
  const { hostname, port } = new URL(firestoreEndpoint);
  connectFirestoreEmulator(firestore, hostname, Number(port));
}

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

  const uid = account?.uid;
  const syncTransport = useMemo(
    () => (firestore && uid ? firestoreSync(firestore, uid) : undefined),
    [uid],
  );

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
  return (
    <App key={session.generation} auth={auth} account={account} syncTransport={syncTransport} />
  );
}
