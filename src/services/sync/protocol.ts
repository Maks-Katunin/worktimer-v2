import type { ProfileDetails } from '../../domain/profile';
import type { EntryRecord } from '../../domain/types';
import type { DateRange } from '../../domain/calendar';
import type { AccountPreferences } from '../../repositories/outbox';

export type EntityKey = 'settings' | 'profile' | `shift:${string}`;
export type ShiftSnapshot = {
  kind: 'shift';
  id: string;
  workDate: string;
  originGuestId?: string;
} & ({ record: EntryRecord; archivedAt?: never } | { record?: never; archivedAt: string });

export type Snapshot =
  | ShiftSnapshot
  | { kind: 'settings'; value: AccountPreferences }
  | { kind: 'profile'; value: ProfileDetails };

export function entityKey(snapshot: Snapshot): EntityKey {
  return snapshot.kind === 'shift' ? `shift:${snapshot.id}` : snapshot.kind;
}

export interface RemoteVersion {
  revision: number;
  sequence: number;
  operationId: string;
  snapshot: Snapshot;
}

export interface Mutation {
  id: string;
  baseRevision: number;
  snapshot: Snapshot;
  resolve?: true;
  base?: Snapshot;
}

export interface PreparedMutation extends Mutation {
  queueKeys: number[];
}

export type Delivery =
  | { kind: 'confirmed'; version: RemoteVersion }
  | { kind: 'duplicate'; version: RemoteVersion }
  | { kind: 'conflict'; version: RemoteVersion };

export interface ShiftCursor {
  date: string;
  id: string;
}

export interface ShiftPage {
  values: RemoteVersion[];
  next?: ShiftCursor;
}

export interface SyncTransport {
  get(key: EntityKey): Promise<RemoteVersion | undefined>;
  commit(mutation: Mutation): Promise<Delivery>;
  highWater(): Promise<number>;
  listShifts(
    cursor: ShiftCursor | undefined,
    range: DateRange | undefined,
    limit: number,
  ): Promise<ShiftPage>;
  changes(after: number, limit: number): Promise<{ sequence: number; key: EntityKey }[]>;
  watchChanges(wake: () => void, report: (error: unknown) => void): () => void;
}

export interface Conflict {
  key: EntityKey;
  local: Snapshot;
  remote: RemoteVersion;
  base?: RemoteVersion;
}

export interface EntitySyncState {
  remote?: RemoteVersion;
  prepared?: PreparedMutation;
  conflict?: Conflict;
  blocked?: string;
}

export interface SyncProgress {
  cursor?: ShiftCursor;
  focus?: { range: string; cursor?: ShiftCursor; done: boolean };
  lastSequence: number;
  scanComplete: boolean;
}

export class InvalidSyncData extends Error {}
