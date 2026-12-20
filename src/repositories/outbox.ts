import type { EntryRecord, UserPreferences } from '../domain/types';

export type AccountPreferences = Pick<UserPreferences, 'durationFormat' | 'weekStart' | 'rule'> & {
  timezone?: string;
};

export function accountPreferences({
  durationFormat,
  weekStart,
  rule,
}: UserPreferences): AccountPreferences {
  return { durationFormat, weekStart, rule };
}

type Operation =
  | { kind: 'entry.save'; record: EntryRecord; expectedRevision: number }
  | { kind: 'entry.archive'; entryId: string; expectedRevision: number; archivedAt: string }
  | { kind: 'preferences.update'; value: AccountPreferences }
  | { kind: 'profile.update'; revision: number };

export type PendingOperation = Operation & {
  sequence?: number;
  id: string;
  version: 1;
  uid: string;
  queuedAt: string;
};

export function pendingOperation(uid: string, operation: Operation): PendingOperation {
  return {
    ...operation,
    id: crypto.randomUUID(),
    version: 1,
    uid,
    queuedAt: new Date().toISOString(),
  };
}
