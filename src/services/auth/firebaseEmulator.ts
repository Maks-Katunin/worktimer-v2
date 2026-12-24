import { initializeApp } from 'firebase/app';
import {
  browserLocalPersistence,
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  getIdTokenResult,
  inMemoryPersistence,
  initializeAuth,
  onIdTokenChanged,
  reauthenticateWithCredential,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updatePassword,
  type User,
} from 'firebase/auth';
import { authErrorCode, type Authentication, type Session } from './session';

const projectId = 'demo-worktimer-v2';
const revoked = new Set([
  'auth/user-token-expired',
  'auth/invalid-user-token',
  'auth/user-disabled',
  'auth/user-not-found',
]);

export function validEmulatorUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      url.protocol === 'http:' &&
      ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) &&
      Boolean(url.port) &&
      url.pathname === '/' &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash
    );
  } catch {
    return false;
  }
}

export function createEmulatorAuthentication(endpoint: string): Authentication {
  if (!validEmulatorUrl(endpoint)) throw new Error('Invalid loopback Auth Emulator URL.');
  const app = initializeApp({ projectId, apiKey: 'worktimer-emulator-only' }, 'worktimer-emulator');
  const auth = initializeAuth(app, { persistence: [browserLocalPersistence, inMemoryPersistence] });
  connectAuthEmulator(auth, endpoint, { disableWarnings: true });

  let current: Session = { kind: 'loading', generation: 0 };
  let registeringEmail: string | undefined;
  const listeners = new Set<() => void>();
  const verificationSentAt = new Map<string, number>();
  let refreshing: { user: User; result: Promise<void> } | undefined;

  function publish(user: User | null, tokenVerified = false) {
    const prior = current.kind === 'account' ? current.account : undefined;
    const newRegistration = Boolean(
      user?.email &&
      (user.email.toLowerCase() === registeringEmail ||
        (prior?.uid === user.uid && prior.newRegistration)),
    );
    const next = user?.email
      ? {
          uid: user.uid,
          email: user.email,
          emailVerified: user.emailVerified && tokenVerified,
          ...(newRegistration ? { newRegistration: true as const } : {}),
        }
      : undefined;
    if (
      current.kind !== 'loading' &&
      prior?.uid === next?.uid &&
      prior?.email === next?.email &&
      prior?.emailVerified === next?.emailVerified &&
      prior?.newRegistration === next?.newRegistration
    )
      return;
    const generation =
      current.generation + Number(prior?.uid !== next?.uid || current.kind === 'loading');
    current = next ? { kind: 'account', generation, account: next } : { kind: 'guest', generation };
    for (const listener of listeners) listener();
  }

  onIdTokenChanged(auth, (user) => {
    if (!user?.emailVerified) {
      publish(user);
      return;
    }
    void getIdTokenResult(user).then(
      ({ claims }) => {
        if (auth.currentUser === user) publish(user, claims.email_verified === true);
      },
      () => {
        if (auth.currentUser === user) publish(user);
      },
    );
  });

  function requireUser() {
    if (!auth.currentUser) throw new Error('No active Firebase user.');
    return auth.currentUser;
  }

  async function refreshUser(user: User) {
    try {
      await reload(user);
      if (auth.currentUser !== user) return;
      const cached = await getIdTokenResult(user);
      const verified = cached.claims.email_verified === true;
      const token = verified === user.emailVerified ? cached : await getIdTokenResult(user, true);
      if (auth.currentUser === user) publish(user, token.claims.email_verified === true);
    } catch (error) {
      if (auth.currentUser === user && revoked.has(authErrorCode(error))) {
        await signOut(auth);
      } else {
        throw error;
      }
    }
  }

  async function sendVerification(language: string) {
    const user = requireUser();
    if (user.emailVerified) return;
    const key = `worktimer-auth-verification:${user.uid}`;
    let previous = verificationSentAt.get(user.uid) ?? 0;
    try {
      previous = Math.max(previous, Number(localStorage.getItem(key)) || 0);
    } catch {
      // The in-memory cooldown still applies when storage is restricted.
    }
    const now = Date.now();
    if (previous && now - previous < 60_000)
      throw Object.assign(new Error('Verification cooldown'), { code: 'auth/too-many-requests' });
    verificationSentAt.set(user.uid, now);
    try {
      localStorage.setItem(key, String(now));
    } catch {
      // The in-memory cooldown still applies when storage is restricted.
    }
    auth.languageCode = language;
    await sendEmailVerification(user);
  }

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    snapshot: () => current,
    async signIn(email, password) {
      await signInWithEmailAndPassword(auth, email.trim(), password);
    },
    async register(email, password, language) {
      registeringEmail = email.trim().toLowerCase();
      try {
        const credential = await createUserWithEmailAndPassword(auth, email.trim(), password);
        if (credential.user === auth.currentUser) {
          publish(credential.user);
          await sendVerification(language);
        }
      } finally {
        registeringEmail = undefined;
      }
    },
    async requestPasswordReset(email, language) {
      auth.languageCode = language;
      try {
        await sendPasswordResetEmail(auth, email.trim());
      } catch (error) {
        if (authErrorCode(error) !== 'auth/user-not-found') throw error;
      }
    },
    sendVerification,
    async changePassword(currentPassword, newPassword) {
      const user = requireUser();
      if (!user.email) throw new Error('No email on the active Firebase user.');
      await reauthenticateWithCredential(
        user,
        EmailAuthProvider.credential(user.email, currentPassword),
      );
      if (auth.currentUser !== user) throw new Error('Authentication changed during the request.');
      await updatePassword(user, newPassword);
    },
    async refresh() {
      const user = auth.currentUser;
      if (!user) return;
      if (refreshing?.user === user) return refreshing.result;
      const result = refreshUser(user);
      refreshing = { user, result };
      try {
        await result;
      } finally {
        if (refreshing?.result === result) refreshing = undefined;
      }
    },
    async signOut() {
      await signOut(auth);
    },
  };
}
