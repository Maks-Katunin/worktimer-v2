import type { IDBPDatabase, IDBPTransaction } from 'idb';
import { calculateShift } from '../domain/calculation';
import { emptyProfile } from '../domain/profile';
import { contextKey, type EntryRecord, type UserPreferences } from '../domain/types';
import { draftForRecord } from '../services/workEntries';
import {
  entityKey,
  type Conflict,
  type Delivery,
  type EntityKey,
  type EntitySyncState,
  type PreparedMutation,
  type RemoteVersion,
  type ShiftSnapshot,
  type Snapshot,
  type SyncProgress,
} from '../services/sync/protocol';
import type { StoredEntry, WorkTimerDb } from './indexedDb';
import { accountPreferences, pendingOperation, type PendingOperation } from './outbox';

const stores = [
  'entries',
  'breaks',
  'notes',
  'localProfile',
  'userPreferences',
  'outbox',
  'syncRecords',
  'syncProgress',
  'syncFlags',
  'guestImports',
] as const;
type Tx = IDBPTransaction<WorkTimerDb, typeof stores, 'readwrite'>;

function operationKey(operation: PendingOperation): EntityKey {
  switch (operation.kind) {
    case 'entry.save':
      return ('shift:' + operation.record.entry.id) as EntityKey;
    case 'entry.archive':
      return ('shift:' + operation.entryId) as EntityKey;
    case 'profile.update':
      return 'profile';
    case 'preferences.update':
      return 'settings';
  }
}

function equal(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (typeof left !== 'object' || !left || typeof right !== 'object' || !right) return false;
  if (Array.isArray(left) !== Array.isArray(right)) return false;
  const a = Object.entries(left).filter(([, value]) => value !== undefined);
  const b = Object.entries(right).filter(([, value]) => value !== undefined);
  return a.length === b.length && a.every(([key, value]) => equal(value, Reflect.get(right, key)));
}

function mergeFields<T extends object>(base: T, local: T, remote: T): T | undefined {
  const result = { ...remote };
  const fields = new Set([...Object.keys(base), ...Object.keys(local), ...Object.keys(remote)]);
  for (const key of fields as Set<keyof T & string>) {
    if (equal(local[key], base[key])) continue;
    if (!equal(remote[key], base[key]) && !equal(local[key], remote[key])) return;
    if (local[key] === undefined) delete result[key];
    else result[key] = local[key];
  }
  return result;
}

function mergeIndependentFields(
  base: Snapshot,
  local: Snapshot,
  remote: Snapshot,
): Snapshot | undefined {
  if (base.kind === 'profile' && local.kind === 'profile' && remote.kind === 'profile') {
    const value = mergeFields(base.value, local.value, remote.value);
    if (value) return { kind: 'profile', value };
  }
  if (base.kind === 'settings' && local.kind === 'settings' && remote.kind === 'settings') {
    const value = mergeFields(base.value, local.value, remote.value);
    if (value) return { kind: 'settings', value };
  }
}

function queueKeys(operations: PendingOperation[], key: EntityKey) {
  return operations.filter((item) => operationKey(item) === key).map(({ sequence }) => sequence!);
}

async function readLocal(tx: Tx, key: EntityKey): Promise<Snapshot | undefined> {
  if (key === 'profile') {
    const value = await tx.objectStore('localProfile').get('local');
    return value ? { kind: 'profile', value: value.details } : undefined;
  }
  if (key === 'settings') {
    const value = await tx.objectStore('userPreferences').get('local');
    return value ? { kind: 'settings', value: accountPreferences(value) } : undefined;
  }
  const id = key.slice(6);
  const stored = await tx.objectStore('entries').get(id);
  if (!stored) return undefined;
  const { workDate, originGuestId } = stored;
  const entry: Omit<StoredEntry, 'contextKey'> & { contextKey?: string } = { ...stored };
  delete entry.contextKey;
  delete entry.originGuestId;
  const header = { kind: 'shift' as const, id, workDate, originGuestId };
  if (entry.archivedAt) return { ...header, archivedAt: entry.archivedAt };
  const breaks = await tx.objectStore('breaks').index('byEntry').getAll(id);
  const note = await tx.objectStore('notes').index('byEntry').get(id);
  return {
    ...header,
    record: {
      entry: { ...entry, workDate },
      breaks: breaks.sort((a, b) => a.sortOrder - b.sortOrder),
      note,
    },
  };
}

async function writeShift(tx: Tx, value: ShiftSnapshot, uid: string) {
  const entries = tx.objectStore('entries');
  const old = await entries.get(value.id);
  if (!value.record) {
    if (old)
      await entries.put({
        ...old,
        archivedAt: value.archivedAt,
        updatedAt: value.archivedAt,
        revision: old.revision + 1,
        calculationPending: undefined,
      });
    return;
  }
  const { entry, breaks, note } = value.record;
  const breaksStore = tx.objectStore('breaks');
  const notes = tx.objectStore('notes');
  const ids = new Set(breaks.map((item) => item.id));
  const oldBreaks = await breaksStore.index('byEntry').getAllKeys(entry.id);
  const oldNote = await notes.index('byEntry').getKey(entry.id);
  await entries.put({
    ...entry,
    userId: uid,
    contextKey: contextKey(entry.context),
    revision: old ? old.revision + 1 : entry.revision,
    originGuestId: value.originGuestId,
  });
  await Promise.all([
    ...oldBreaks.filter((id) => !ids.has(id)).map((id) => breaksStore.delete(id)),
    ...breaks.map((item) => breaksStore.put(item)),
    ...(oldNote !== undefined && oldNote !== note?.id ? [notes.delete(oldNote)] : []),
  ]);
  if (note) await notes.put(note);
}

async function finishPendingCalculations(tx: Tx, rule: UserPreferences['rule']) {
  const shifts = tx.objectStore('entries');
  for await (const cursor of shifts.iterate()) {
    const entry = cursor.value;
    if (!entry.calculationPending || entry.archivedAt) continue;
    const breaks = await tx.objectStore('breaks').index('byEntry').getAll(entry.id);
    const result = calculateShift(draftForRecord({ entry, breaks }), rule);
    if (!result.ok) continue;
    const { calculation, startDateTime, endDateTime } = result.value;
    const saved = { ...entry };
    delete saved.calculationPending;
    await cursor.update({
      ...saved,
      ...calculation,
      startDateTime,
      endDateTime,
      revision: saved.revision + 1,
      calculationRuleId: rule.id,
      calculationRuleVersion: rule.version,
      calculationRuleSnapshot: { ...rule },
    });
  }
}

export function createSyncRepository(
  database: Promise<IDBPDatabase<WorkTimerDb>>,
  uid: string,
  defaults: () => UserPreferences,
) {
  async function transaction<T>(action: (tx: Tx) => Promise<T>) {
    const tx = (await database).transaction(stores, 'readwrite');
    try {
      const result = await action(tx);
      await tx.done;
      return result;
    } catch (error) {
      try {
        tx.abort();
      } catch {
        /* Already closed. */
      }
      await tx.done.catch(() => undefined);
      throw error;
    }
  }

  async function apply(tx: Tx, snapshot: Snapshot) {
    if (snapshot.kind === 'shift') {
      await writeShift(tx, snapshot, uid);
    } else if (snapshot.kind === 'profile') {
      const current = (await tx.objectStore('localProfile').get('local')) ?? emptyProfile;
      await tx.objectStore('localProfile').put(
        {
          ...current,
          revision: current.revision + 1,
          details: snapshot.value,
        },
        'local',
      );
    } else {
      const current = (await tx.objectStore('userPreferences').get('local')) ?? defaults();
      const { durationFormat, weekStart, rule } = snapshot.value;
      await tx
        .objectStore('userPreferences')
        .put({ ...current, durationFormat, weekStart, rule }, 'local');
      await tx.objectStore('syncFlags').put(true, 'settingsReady');
      await finishPendingCalculations(tx, rule);
    }
  }

  async function clear(tx: Tx, keys: number[]) {
    await Promise.all(keys.map((key) => tx.objectStore('outbox').delete(key)));
  }

  async function markConflict(
    tx: Tx,
    key: EntityKey,
    current: EntitySyncState,
    remote: RemoteVersion,
  ) {
    const local =
      current.conflict?.local ?? (await readLocal(tx, key)) ?? current.prepared?.snapshot;
    if (!local) throw new Error('Conflict has no local version.');
    await tx.objectStore('syncRecords').put(
      {
        remote,
        conflict: { key, local, remote, base: current.conflict?.base ?? current.remote },
      },
      key,
    );
  }

  async function reconcile(tx: Tx, key: EntityKey, state: EntitySyncState, remote: RemoteVersion) {
    const local = await readLocal(tx, key);
    const base = state.prepared?.base ?? state.remote?.snapshot;
    const records = tx.objectStore('syncRecords');
    if (!state.conflict && equal(local, remote.snapshot)) {
      await clear(tx, queueKeys(await tx.objectStore('outbox').getAll(), key));
      if (remote.snapshot.kind === 'settings') await apply(tx, remote.snapshot);
      await records.put({ remote }, key);
      return;
    }
    if (!state.conflict && local && base) {
      const merged = mergeIndependentFields(base, local, remote.snapshot);
      if (merged) {
        const keys = queueKeys(await tx.objectStore('outbox').getAll(), key);
        await apply(tx, merged);
        if (equal(merged, remote.snapshot)) {
          await clear(tx, keys);
          await records.put({ remote }, key);
        } else {
          await records.put(
            {
              remote,
              prepared: {
                id: crypto.randomUUID(),
                snapshot: merged,
                base: remote.snapshot,
                baseRevision: remote.revision,
                queueKeys: keys,
              },
            },
            key,
          );
        }
        return;
      }
    }
    await markConflict(tx, key, state, remote);
  }

  async function acknowledge(tx: Tx, mutation: PreparedMutation, remote: RemoteVersion) {
    const key = entityKey(mutation.snapshot);
    const records = tx.objectStore('syncRecords');
    const current = (await records.get(key)) ?? {};
    if (current.prepared?.id !== mutation.id) return;
    await clear(tx, mutation.queueKeys);
    const queued = queueKeys(await tx.objectStore('outbox').getAll(), key);
    if (queued.length && remote.revision > mutation.baseRevision + 1) {
      await reconcile(
        tx,
        key,
        { ...current, prepared: { ...mutation, base: mutation.snapshot } },
        remote,
      );
      return;
    }
    if (!queued.length) {
      const local = await readLocal(tx, key);
      if (!equal(local, remote.snapshot) || remote.snapshot.kind === 'settings')
        await apply(tx, remote.snapshot);
    }
    if (remote.snapshot.kind === 'shift' && remote.snapshot.originGuestId) {
      await tx.objectStore('guestImports').put('confirmed', remote.snapshot.originGuestId);
    }
    await records.put({ remote }, key);
  }

  async function incoming(tx: Tx, remote: RemoteVersion) {
    const key = entityKey(remote.snapshot);
    const records = tx.objectStore('syncRecords');
    const state = (await records.get(key)) ?? {};
    if (state.remote && state.remote.revision >= remote.revision) return false;
    if (state.prepared && state.prepared.id === remote.operationId) {
      await acknowledge(tx, state.prepared, remote);
      return true;
    }
    const pending = queueKeys(await tx.objectStore('outbox').getAll(), key);
    if (pending.length || state.conflict) {
      const local = await readLocal(tx, key);
      if (local || state.prepared) {
        await reconcile(tx, key, state, remote);
      } else {
        throw new Error('An outgoing operation has no local snapshot.');
      }
      return true;
    }
    await apply(tx, remote.snapshot);
    await records.put({ remote }, key);
    return true;
  }

  return {
    async withLease(task: () => Promise<void>) {
      const db = await database;
      const id = crypto.randomUUID();
      const renew = async (acquire = false) => {
        const tx = db.transaction('syncLease', 'readwrite');
        const current = await tx.store.get('engine');
        const now = Date.now();
        if (current?.id === id || (acquire && (!current || current.expires <= now))) {
          await tx.store.put({ id, expires: now + 30_000 }, 'engine');
          await tx.done;
          return true;
        }
        await tx.done;
        return false;
      };
      if (!(await renew(true)))
        throw Object.assign(new Error('Sync lease is busy.'), { code: 'aborted' });
      const timer = setInterval(() => {
        void renew().catch(() => undefined);
      }, 10_000);
      try {
        await task();
      } finally {
        clearInterval(timer);
        const tx = db.transaction('syncLease', 'readwrite');
        if ((await tx.store.get('engine'))?.id === id) await tx.store.delete('engine');
        await tx.done;
      }
    },
    async settingsReady() {
      return Boolean(await (await database).get('syncFlags', 'settingsReady'));
    },
    async ensureSettings() {
      await transaction(async (tx) => {
        const flags = tx.objectStore('syncFlags');
        if (await flags.get('settingsReady')) return;
        const value = (await readLocal(tx, 'settings')) ?? {
          kind: 'settings',
          value: accountPreferences(defaults()),
        };
        if (value.kind !== 'settings') return;
        await apply(tx, value);
        const outbox = tx.objectStore('outbox');
        if (!queueKeys(await outbox.getAll(), 'settings').length)
          await outbox.add(
            pendingOperation(uid, { kind: 'preferences.update', value: value.value }),
          );
      });
    },
    async seedLegacy() {
      await transaction(async (tx) => {
        const flags = tx.objectStore('syncFlags');
        if (await flags.get('legacySeeded')) return;
        const outbox = tx.objectStore('outbox');
        const pending = new Set((await outbox.getAll()).map(operationKey));
        for await (const cursor of tx.objectStore('entries').iterate()) {
          const entry = cursor.value;
          const key = ('shift:' + entry.id) as EntityKey;
          if (pending.has(key) || (await tx.objectStore('syncRecords').get(key))) continue;
          const snapshot = await readLocal(tx, key);
          if (snapshot?.kind !== 'shift') continue;
          await outbox.add(
            pendingOperation(
              uid,
              snapshot.record
                ? { kind: 'entry.save', record: snapshot.record, expectedRevision: 0 }
                : {
                    kind: 'entry.archive',
                    entryId: snapshot.id,
                    expectedRevision: 0,
                    archivedAt: snapshot.archivedAt,
                  },
            ),
          );
        }
        const profile = await tx.objectStore('localProfile').get('local');
        if (
          profile?.revision &&
          !pending.has('profile') &&
          !(await tx.objectStore('syncRecords').get('profile'))
        )
          await outbox.add(
            pendingOperation(uid, { kind: 'profile.update', revision: profile.revision }),
          );
        if (
          (await flags.get('settingsReady')) &&
          !pending.has('settings') &&
          !(await tx.objectStore('syncRecords').get('settings'))
        ) {
          const settings = await tx.objectStore('userPreferences').get('local');
          if (settings)
            await outbox.add(
              pendingOperation(uid, {
                kind: 'preferences.update',
                value: accountPreferences(settings),
              }),
            );
        }
        await flags.put(true, 'legacySeeded');
      });
    },
    async prepare() {
      return transaction(async (tx) => {
        const outbox = await tx.objectStore('outbox').getAll();
        const records = tx.objectStore('syncRecords');
        const seen = new Set<EntityKey>();
        for (const operation of outbox) {
          if (operation.uid !== uid || operation.version !== 1) continue;
          const key = operationKey(operation);
          if (seen.has(key)) continue;
          seen.add(key);
          const state = (await records.get(key)) ?? {};
          if (state.conflict || state.blocked) continue;
          if (state.prepared) return state.prepared;
          let snapshot = await readLocal(tx, key);
          if (snapshot?.kind === 'shift' && snapshot.record?.entry.calculationPending) {
            if (!(await tx.objectStore('syncFlags').get('settingsReady'))) continue;
            const settings = await tx.objectStore('userPreferences').get('local');
            if (!settings) continue;
            await finishPendingCalculations(tx, settings.rule);
            snapshot = await readLocal(tx, key);
          }
          if (!snapshot || (snapshot.kind === 'shift' && snapshot.record?.entry.calculationPending))
            continue;
          const prepared = {
            id: operation.id,
            baseRevision: state.remote?.revision ?? 0,
            base: state.remote?.snapshot,
            snapshot,
            queueKeys: queueKeys(outbox, key),
          };
          await records.put({ ...state, prepared }, key);
          return prepared;
        }
      });
    },
    async complete(mutation: PreparedMutation, delivery: Delivery) {
      await transaction(async (tx) => {
        const key = entityKey(mutation.snapshot);
        const state = (await tx.objectStore('syncRecords').get(key)) ?? {};
        if (state.prepared?.id !== mutation.id) return;
        if (delivery.kind === 'conflict') await reconcile(tx, key, state, delivery.version);
        else await acknowledge(tx, mutation, delivery.version);
      });
    },
    async block(mutation: PreparedMutation, reason: string) {
      await transaction(async (tx) => {
        const store = tx.objectStore('syncRecords');
        const key = entityKey(mutation.snapshot);
        const state = (await store.get(key)) ?? {};
        if (state.prepared?.id === mutation.id) await store.put({ ...state, blocked: reason }, key);
      });
    },
    async getConflicts() {
      const states = await (await database).getAll('syncRecords');
      return states.flatMap(({ conflict }) => (conflict ? [conflict] : []));
    },
    async selectConflict(conflict: Conflict, side: 'local' | 'remote') {
      return transaction(async (tx) => {
        const records = tx.objectStore('syncRecords');
        const state = (await records.get(conflict.key)) ?? {};
        if (
          !state.conflict ||
          state.prepared?.resolve ||
          state.conflict.remote.revision !== conflict.remote.revision
        )
          return;
        const operations = tx.objectStore('outbox');
        const id = crypto.randomUUID();
        const snapshot = side === 'local' ? state.conflict.local : state.conflict.remote.snapshot;
        const keys = queueKeys(await operations.getAll(), conflict.key);
        const prepared: PreparedMutation = {
          id,
          snapshot,
          baseRevision: conflict.remote.revision,
          base: conflict.remote.snapshot,
          queueKeys: keys,
          resolve: true,
        };
        await records.put({ ...state, blocked: undefined, prepared }, conflict.key);
        return prepared;
      });
    },
    async pendingResolution() {
      return (await (await database).getAll('syncRecords')).find(
        (state) => state.prepared?.resolve && !state.blocked,
      )?.prepared;
    },
    async apply(remote: RemoteVersion, sequence?: number) {
      return transaction(async (tx) => {
        const changed = await incoming(tx, remote);
        if (sequence !== undefined) {
          const store = tx.objectStore('syncProgress');
          const progress = await store.get('main');
          if (!progress || sequence !== progress.lastSequence + 1)
            throw new Error('Non-contiguous sync cursor.');
          await store.put({ ...progress, lastSequence: sequence }, 'main');
        }
        return changed;
      });
    },
    async applyPage(versions: RemoteVersion[], progress: SyncProgress) {
      return transaction(async (tx) => {
        let changed = false;
        for (const value of versions) {
          if (await incoming(tx, value)) changed = true;
        }
        await tx.objectStore('syncProgress').put(progress, 'main');
        return changed;
      });
    },
    async getProgress() {
      return (await database).get('syncProgress', 'main');
    },
    async setProgress(progress: SyncProgress) {
      await (await database).put('syncProgress', progress, 'main');
    },
    async importGuest(record: EntryRecord) {
      return transaction(async (tx) => {
        const id = record.entry.id;
        const imports = tx.objectStore('guestImports');
        if (
          record.entry.archivedAt ||
          (await imports.get(id)) ||
          (await tx.objectStore('entries').get(id)) ||
          (await tx.objectStore('syncRecords').get(('shift:' + id) as EntityKey))
        )
          return false;
        const value = { ...record, entry: { ...record.entry, userId: uid } };
        await writeShift(
          tx,
          { kind: 'shift', id, workDate: record.entry.workDate, originGuestId: id, record: value },
          uid,
        );
        await imports.put('local', id);
        await tx
          .objectStore('outbox')
          .add(pendingOperation(uid, { kind: 'entry.save', record: value, expectedRevision: 0 }));
        return true;
      });
    },
    async diagnostics() {
      const db = await database;
      const records = await db.getAll('syncRecords');
      return {
        pending: await db.count('outbox'),
        conflicts: records.filter((state) => state.conflict).length,
        blocked: records.filter((state) => state.blocked).length,
      };
    },
  };
}
export type SyncRepository = ReturnType<typeof createSyncRepository>;
