export type Account = {
  uid: string;
  email: string;
  emailVerified: boolean;
  newRegistration?: true;
};

export type Session =
  | { kind: 'loading'; generation: number }
  | { kind: 'guest'; generation: number }
  | { kind: 'account'; generation: number; account: Account };

export interface Authentication {
  subscribe(listener: () => void): () => void;
  snapshot(): Session;
  signIn(email: string, password: string): Promise<void>;
  register(email: string, password: string, language: string): Promise<void>;
  requestPasswordReset(email: string, language: string): Promise<void>;
  sendVerification(language: string): Promise<void>;
  changePassword(currentPassword: string, newPassword: string): Promise<void>;
  refresh(): Promise<void>;
  signOut(): Promise<void>;
}

const errorKey: Readonly<Record<string, string>> = {
  'auth/network-request-failed': 'network',
  'auth/too-many-requests': 'rate',
  'auth/invalid-email': 'email',
  'auth/weak-password': 'weakPassword',
  'auth/password-does-not-meet-requirements': 'weakPassword',
  'auth/wrong-password': 'credentials',
  'auth/invalid-credential': 'credentials',
  'auth/invalid-login-credentials': 'credentials',
  'auth/user-not-found': 'credentials',
  'auth/user-disabled': 'credentials',
  'auth/email-already-in-use': 'registration',
  'auth/requires-recent-login': 'recentLogin',
};

export function authErrorCode(error: unknown): string {
  if (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    typeof error.code === 'string'
  ) {
    return error.code;
  }
  return '';
}

export function authMessage(error: unknown) {
  return `auth.error.${errorKey[authErrorCode(error)] ?? 'generic'}`;
}
