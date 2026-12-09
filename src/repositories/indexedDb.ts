import { openDB, type DBSchema, type IDBPTransaction, type StoreNames } from 'idb';
import type { DateRange } from '../domain/calendar';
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
import { RevisionConflict, type EntryRepository, type PreferencesRepository } from './contracts';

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

function initialPreferences(): UserPreferences {
  return {
    language: navigator.languages?.[0]?.toLowerCase().split('-')[0] === 'ru' ? 'ru' : 'en',
    theme: 'system',
    durationFormat: 'hoursMinutes',
    weekStart: 1,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    rule: INITIAL_RULE,
  };
}

export function createLocalRepositories(
  databaseName = 'worktimer-v2-local',
  getInitial = initialPreferences,
): {
  entries: EntryRepository;
  preferences: PreferencesRepository;
} {
  const database = openDB<WorkTimerDb>(databaseName, 2, {
    upgrade(db, oldVersion, _newVersion, transaction) {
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

  return {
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
          ['entries', 'breaks', 'notes', 'contextPreferences'],
          'readwrite',
        );
        try {
          const entries = tx.objectStore('entries');
          const { entry, breaks, note } = record;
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
        const tx = (await database).transaction('entries', 'readwrite');
        const entry = await tx.store.get(id);
        if (entry?.archivedAt) {
          await tx.done;
          return;
        }
        if (!entry || entry.revision !== expectedRevision) {
          await tx.done;
          throw new RevisionConflict();
        }
        await Promise.all([
          tx.store.put({
            ...entry,
            archivedAt,
            updatedAt: archivedAt,
            revision: entry.revision + 1,
          }),
          tx.done,
        ]);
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
        const tx = (await database).transaction('userPreferences', 'readwrite');
        const current = await tx.store.get('local');
        const updated = update(current ?? getInitial());
        await Promise.all([tx.store.put(updated, 'local'), tx.done]);
        return updated;
      },
      async getContext(context) {
        return (await database).get('contextPreferences', contextKey(context));
      },
    },
  };
}
