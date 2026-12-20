import { openDB, unwrap, type DBSchema, type IDBPTransaction, type StoreNames } from 'idb';
import { deviceTimezone, type DateRange } from '../domain/calendar';
import { emptyProfile, type LocalProfile } from '../domain/profile';
import {
  contextKey,
  INITIAL_RULE,
  type ContextPreferences,
  type JournalRecord,
  type Note,
  type UserPreferences,
  type WorkBreak,
  type WorkEntry,
} from '../domain/types';
import {
  RevisionConflict,
  type EntryRepository,
  type PreferencesRepository,
  type ProfileRepository,
} from './contracts';
import { accountPreferences, pendingOperation, type PendingOperation } from './outbox';

const guestDatabaseName = 'worktimer-v2-local';
const entryWriteStores = ['entries', 'breaks', 'notes', 'contextPreferences'] as const;

interface StoredEntry extends WorkEntry {
  contextKey: string;
}
interface WorkTimerDb extends DBSchema {
  entries: {
    key: string;
    value: StoredEntry;
    indexes: { byContextDate: [string, string, string] };
  };
  breaks: { key: string; value: WorkBreak; indexes: { byEntry: string } };
  notes: { key: string; value: Note; indexes: { byEntry: string } };
  userPreferences: { key: string; value: UserPreferences };
  contextPreferences: { key: string; value: ContextPreferences };
  localProfile: { key: string; value: LocalProfile };
  outbox: { key: number; value: PendingOperation };
}

async function migrateV1(
  transaction: IDBPTransaction<WorkTimerDb, ArrayLike<StoreNames<WorkTimerDb>>, 'versionchange'>,
) {
  // Preserve saved minute totals and raw intervals. Only remove obsolete classifications.
  for await (const cursor of transaction.objectStore('entries').iterate()) {
    const entry = { ...cursor.value, schemaVersion: 2, calculationVersion: 1 } as StoredEntry &
      Partial<Record<'paidBreakMinutes' | 'unpaidBreakMinutes' | 'creditedWorkMinutes', number>>;
    delete entry.paidBreakMinutes;
    delete entry.unpaidBreakMinutes;
    delete entry.creditedWorkMinutes;
    await cursor.update(entry);
  }
  for await (const cursor of transaction.objectStore('breaks').iterate()) {
    const item = { ...cursor.value, schemaVersion: 2 } as WorkBreak & { isPaid?: boolean };
    delete item.isPaid;
    await cursor.update(item);
  }
  for await (const cursor of transaction.objectStore('contextPreferences').iterate()) {
    const defaults = cursor.value;
    const breaks = defaults.breaks.map((template) => {
      const item: typeof template & { isPaid?: boolean } = { ...template };
      delete item.isPaid;
      return item;
    });
    await cursor.update({ ...defaults, breaks });
  }
}

function copyV4Profile(
  transaction: IDBPTransaction<WorkTimerDb, ArrayLike<StoreNames<WorkTimerDb>>, 'versionchange'>,
  uid: string,
) {
  const legacy = unwrap(transaction);
  const stores = ['profile', 'profiles'].filter((name) => legacy.objectStoreNames.contains(name));
  const candidates: LocalProfile[] = [];
  for (const [index, name] of stores.entries()) {
    const read = legacy.objectStore(name).getAll();
    read.onsuccess = () => {
      for (const value of read.result as (LocalProfile & { uid?: string; userId?: string })[]) {
        if (
          value &&
          Number.isInteger(value.revision) &&
          value.revision >= 0 &&
          value.details &&
          typeof value.details === 'object' &&
          !Array.isArray(value.details) &&
          (value.uid === undefined || value.uid === uid) &&
          (value.userId === undefined || value.userId === uid)
        )
          candidates.push(value);
      }
      // Requests complete in order. Keep ambiguous legacy records untouched.
      if (index === stores.length - 1 && candidates.length === 1)
        void transaction
          .objectStore('localProfile')
          .put(candidates[0], 'local')
          .catch(() => undefined);
    };
  }
}

function initialPreferences(): UserPreferences {
  return {
    language: navigator.languages?.[0]?.toLowerCase().split('-')[0] === 'ru' ? 'ru' : 'en',
    theme: 'system',
    durationFormat: 'hoursMinutes',
    weekStart: 1,
    timezone: deviceTimezone(),
    timezoneMode: 'device',
    rule: INITIAL_RULE,
  };
}

export function createLocalRepositories(
  databaseName = guestDatabaseName,
  getInitial = initialPreferences,
  accountUid?: string,
): {
  entries: EntryRepository;
  preferences: PreferencesRepository;
  profile?: ProfileRepository;
  listPending: () => Promise<PendingOperation[]>;
  countPending: () => Promise<number>;
} {
  const database = openDB<WorkTimerDb>(databaseName, accountUid ? 5 : 2, {
    upgrade(db, oldVersion, _newVersion, transaction) {
      if (accountUid && !db.objectStoreNames.contains('localProfile')) {
        db.createObjectStore('localProfile');
        if (oldVersion === 4) copyV4Profile(transaction, accountUid);
      }
      if (accountUid && oldVersion < 3)
        db.createObjectStore('outbox', { keyPath: 'sequence', autoIncrement: true });
      if (oldVersion === 1) {
        void migrateV1(transaction).catch(() => {
          try {
            transaction.abort();
          } catch {
            /* IndexedDB already aborted the migration. */
          }
        });
        return;
      }
      if (oldVersion !== 0) return;
      db.createObjectStore('entries', { keyPath: 'id' }).createIndex('byContextDate', [
        'contextKey',
        'workDate',
        'startDateTime',
      ]);
      db.createObjectStore('breaks', { keyPath: 'id' }).createIndex('byEntry', 'entryId');
      db.createObjectStore('notes', { keyPath: 'id' }).createIndex('byEntry', 'entryId', {
        unique: true,
      });
      db.createObjectStore('userPreferences');
      db.createObjectStore('contextPreferences');
    },
    blocking(_currentVersion, _blockedVersion, event) {
      (event.target as IDBDatabase).close();
    },
  });

  const profile: ProfileRepository | undefined = accountUid
    ? {
        async get() {
          return (await (await database).get('localProfile', 'local')) ?? emptyProfile;
        },
        async save(changes) {
          const tx = (await database).transaction(['localProfile', 'outbox'], 'readwrite');
          const store = tx.objectStore('localProfile');
          const current = (await store.get('local')) ?? emptyProfile;
          const details = { ...current.details, ...changes };
          for (const field of Object.keys(changes) as (keyof typeof changes)[]) {
            if (details[field] === undefined) delete details[field];
          }
          if (JSON.stringify(details) === JSON.stringify(current.details)) {
            await tx.done;
            return current;
          }
          const updated = { ...current, details, revision: current.revision + 1 };
          await Promise.all([
            store.put(updated, 'local'),
            tx.objectStore('outbox').add(
              pendingOperation(accountUid, {
                kind: 'profile.update',
                revision: updated.revision,
              }),
            ),
            tx.done,
          ]);
          return updated;
        },
        async claimPersonalization() {
          const tx = (await database).transaction('localProfile', 'readwrite');
          const current = (await tx.store.get('local')) ?? emptyProfile;
          if (current.personalizationOffered) {
            await tx.done;
            return false;
          }
          await Promise.all([
            tx.store.put({ ...current, personalizationOffered: true }, 'local'),
            tx.done,
          ]);
          return true;
        },
      }
    : undefined;

  return {
    profile,
    async listPending() {
      return accountUid ? (await database).getAll('outbox') : [];
    },
    async countPending() {
      return accountUid ? (await database).count('outbox') : 0;
    },
    entries: {
      async list(context, range?: DateRange, limit?: number) {
        const tx = (await database).transaction(['entries', 'notes']);
        const key = contextKey(context);
        const index = tx.objectStore('entries').index('byContextDate');
        const bounds = IDBKeyRange.bound(
          [key, range?.from ?? '', ''],
          [key, range?.to ?? '\uffff', '\uffff'],
        );
        const noteIndex = tx.objectStore('notes').index('byEntry');
        let records: JournalRecord[];
        if (limit === undefined) {
          const matches = await index.getAll(bounds);
          records = await Promise.all(
            matches
              .reverse()
              .filter((entry) => !entry.archivedAt)
              .map(async (entry) => ({ entry, note: await noteIndex.get(entry.id) })),
          );
        } else {
          records = [];
          let cursor = await index.openCursor(bounds, 'prev');
          while (cursor && records.length < limit) {
            const entry = cursor.value;
            if (!entry.archivedAt) records.push({ entry, note: await noteIndex.get(entry.id) });
            cursor = records.length < limit ? await cursor.continue() : null;
          }
        }
        await tx.done;
        return records;
      },
      async get(id) {
        const tx = (await database).transaction(['entries', 'breaks', 'notes']);
        const [entry, breaks, note] = await Promise.all([
          tx.objectStore('entries').get(id),
          tx.objectStore('breaks').index('byEntry').getAll(id),
          tx.objectStore('notes').index('byEntry').get(id),
        ]);
        await tx.done;
        if (!entry || entry.archivedAt) return undefined;
        return { entry, breaks: breaks.sort((a, b) => a.sortOrder - b.sortOrder), note };
      },
      async save(record, expectedRevision, defaults) {
        const tx = (await database).transaction(
          accountUid ? [...entryWriteStores, 'outbox'] : entryWriteStores,
          'readwrite',
        );
        try {
          const entries = tx.objectStore('entries');
          const { breaks, note } = record;
          const entry = accountUid ? { ...record.entry, userId: accountUid } : record.entry;
          const previous = await entries.get(entry.id);
          if (previous && expectedRevision === 0) {
            await tx.done;
            return false;
          }
          if (previous?.archivedAt || (previous?.revision ?? 0) !== expectedRevision)
            throw new RevisionConflict();
          const breakStore = tx.objectStore('breaks');
          const noteStore = tx.objectStore('notes');
          const [previousBreaks, previousNote] = await Promise.all([
            breakStore.index('byEntry').getAllKeys(entry.id),
            noteStore.index('byEntry').getKey(entry.id),
          ]);
          const retainedBreakIds = new Set(breaks.map(({ id }) => id));
          const writes: Promise<unknown>[] = [
            entries.put({ ...entry, contextKey: contextKey(entry.context) }),
          ];
          for (const id of previousBreaks) {
            if (!retainedBreakIds.has(id)) writes.push(breakStore.delete(id));
          }
          for (const item of breaks) writes.push(breakStore.put(item));
          if (previousNote && previousNote !== note?.id)
            writes.push(noteStore.delete(previousNote));
          if (note) writes.push(noteStore.put(note));
          if (defaults && expectedRevision === 0) {
            writes.push(
              tx.objectStore('contextPreferences').put(defaults, contextKey(entry.context)),
            );
          }
          if (accountUid) {
            writes.push(
              tx.objectStore('outbox').add(
                pendingOperation(accountUid, {
                  kind: 'entry.save',
                  record: { entry, breaks, note },
                  expectedRevision,
                }),
              ),
            );
          }
          await Promise.all([...writes, tx.done]);
          return true;
        } catch (error) {
          try {
            tx.abort();
          } catch {
            /* The transaction may already have aborted. */
          }
          await tx.done.catch(() => undefined);
          throw error;
        }
      },
      async archive(id, expectedRevision, archivedAt) {
        const tx = (await database).transaction(
          accountUid ? ['entries', 'outbox'] : ['entries'],
          'readwrite',
        );
        const store = tx.objectStore('entries');
        const entry = await store.get(id);
        if (entry?.archivedAt) {
          await tx.done;
          return;
        }
        if (!entry || entry.revision !== expectedRevision) {
          await tx.done;
          throw new RevisionConflict();
        }
        const writes: Promise<unknown>[] = [
          store.put({ ...entry, archivedAt, updatedAt: archivedAt, revision: entry.revision + 1 }),
        ];
        if (accountUid) {
          writes.push(
            tx.objectStore('outbox').add(
              pendingOperation(accountUid, {
                kind: 'entry.archive',
                entryId: id,
                expectedRevision,
                archivedAt,
              }),
            ),
          );
        }
        await Promise.all([...writes, tx.done]);
      },
    },
    preferences: {
      async getUser() {
        const tx = (await database).transaction('userPreferences', 'readwrite');
        const current = await tx.store.get('local');
        const result = current ?? getInitial();
        if (!current) await Promise.all([tx.store.put(result, 'local'), tx.done]);
        else await tx.done;
        return result;
      },
      async updateUser(update) {
        const tx = (await database).transaction(
          accountUid ? ['userPreferences', 'outbox'] : ['userPreferences'],
          'readwrite',
        );
        const store = tx.objectStore('userPreferences');
        const current = (await store.get('local')) ?? getInitial();
        const updated = update(current);
        const writes: Promise<unknown>[] = [store.put(updated, 'local')];
        if (accountUid) {
          const value = accountPreferences(updated);
          if (JSON.stringify(value) !== JSON.stringify(accountPreferences(current))) {
            writes.push(
              tx.objectStore('outbox').add(
                pendingOperation(accountUid, {
                  kind: 'preferences.update',
                  value,
                }),
              ),
            );
          }
        }
        await Promise.all([...writes, tx.done]);
        return updated;
      },
      async getContext(context) {
        return (await database).get('contextPreferences', contextKey(context));
      },
    },
  };
}

export function createAccountRepositories(uid: string, getInitial = initialPreferences) {
  if (!uid) throw new Error('A UID is required for an account repository.');
  return createLocalRepositories(`worktimer-v2-account:${uid}`, getInitial, uid);
}
