import type { LocalProfile, ProfileDetails } from '../domain/profile';
import type { DateRange } from '../domain/calendar';
import type {
  Context,
  ContextPreferences,
  EntryRecord,
  JournalRecord,
  UserPreferences,
} from '../domain/types';

export interface EntryRepository {
  list(context: Context, range?: DateRange, limit?: number): Promise<JournalRecord[]>;
  get(id: string): Promise<EntryRecord | undefined>;
  save(
    record: EntryRecord,
    expectedRevision: number,
    defaults?: ContextPreferences,
  ): Promise<boolean>;
  archive(id: string, expectedRevision: number, archivedAt: string): Promise<void>;
}

export interface ProfileRepository {
  get(): Promise<LocalProfile>;
  save(changes: Partial<ProfileDetails>): Promise<LocalProfile>;
  claimPersonalization(): Promise<boolean>;
}

export interface PreferencesRepository {
  getUser(): Promise<UserPreferences>;
  updateUser(update: (previous: UserPreferences) => UserPreferences): Promise<UserPreferences>;
  getContext(context: Context): Promise<ContextPreferences | undefined>;
}

// Future adapters can provide account identity and sync without changing the domain.
export interface AccountIdentity {
  currentUserId(): Promise<string | undefined>;
}

export interface SyncGateway {
  synchronize(): Promise<void>;
}

export class RevisionConflict extends Error {
  constructor() {
    super('The record revision has changed.');
  }
}
