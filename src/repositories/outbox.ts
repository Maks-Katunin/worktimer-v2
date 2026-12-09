import type { EntryRecord, UserPreferences } from '../domain/types';

export type AccountPreferences = Omit<UserPreferences, 'language' | 'theme'>;

export function accountPreferences({
  durationFormat,
  weekStart,
  timezone,
  rule,
}: UserPreferences): AccountPreferences {
  return { durationFormat, weekStart, timezone, rule };
}

type Operation =
  | { kind: 'entry.save'; record: EntryRecord; expectedRevision: number }
  | { kind: 'entry.archive'; entryId: string; expectedRevision: number; archivedAt: string }
  | { kind: 'preferences.update'; value: AccountPreferences };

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
