import 'fake-indexeddb/auto';
import { openDB } from 'idb';
import { describe, expect, it, vi } from 'vitest';
import { INITIAL_RULE, PERSONAL, type EntryDraft, type UserPreferences } from '../src/domain/types';
import {
  createAccountRepositories,
  createLocalRepositories,
  type WorkTimerDb,
} from '../src/repositories/indexedDb';
import { createWorkEntryService, draftForRecord } from '../src/services/workEntries';
import { createSyncEngine } from '../src/services/sync/engine';
import type { RemoteVersion, SyncTransport } from '../src/services/sync/protocol';
import { entityKey } from '../src/services/sync/protocol';

const date = '2026-12-24';
const settings: UserPreferences = {
  timezone: 'UTC',
  theme: 'system',
  language: 'en',
  durationFormat: 'hoursMinutes',
  weekStart: 1,
  rule: INITIAL_RULE,
};
const create = (name = crypto.randomUUID()) => createAccountRepositories(name, () => settings);
const draft = (note: string): EntryDraft => ({
  id: crypto.randomUUID(),
  timezone: 'UTC',
  context: PERSONAL,
  note,
  breaks: [{ id: crypto.randomUUID(), name: 'Lunch', durationMinutes: 15 }],
  start: { date, time: '08:00' },
  end: { date, time: '17:08' },
});

describe('Phase 2.3 persistent local sync state', () => {
  it('rolls back interrupted guest cleanup, then removes only archived shifts and their dependents', async () => {
    const name = 'guest-' + crypto.randomUUID();
    const db = await openDB<WorkTimerDb>(name, 2, {
      upgrade(value) {
        value
          .createObjectStore('entries', { keyPath: 'id' })
          .createIndex('byContextDate', ['contextKey', 'workDate', 'startDateTime']);
        value.createObjectStore('breaks', { keyPath: 'id' }).createIndex('byEntry', 'entryId');
        value
          .createObjectStore('notes', { keyPath: 'id' })
          .createIndex('byEntry', 'entryId', { unique: true });
        value.createObjectStore('userPreferences');
        value.createObjectStore('contextPreferences');
      },
    });
    const fixture = createLocalRepositories(name, () => settings);
    const service = createWorkEntryService(fixture.entries, fixture.preferences);
    const active = draft('Keep');
    const deleted = draft('Remove');
    await service.save(active, INITIAL_RULE);
    await service.save(deleted, INITIAL_RULE);
    // Simulate a Phase 2.2 database with existing guest transfer metadata.
    const old = (await db.get('entries', deleted.id))!;
    const prepare = db.transaction(['entries', 'contextPreferences'], 'readwrite');
    await prepare.objectStore('entries').put({ ...old, archivedAt: old.updatedAt });
    await prepare.objectStore('contextPreferences').delete('__phase23GuestArchivesCleaned');
    await prepare
      .objectStore('contextPreferences')
      .put({ guestArchivesCleaned: true }, 'old-import-ledger');
    await prepare.done;
    const remove = IDBObjectStore.prototype.delete;
    const interrupt = vi.spyOn(IDBObjectStore.prototype, 'delete').mockImplementation(function (
      this: IDBObjectStore,
      key,
    ) {
      const request = remove.call(this, key);
      if (this.name === 'entries' && key === deleted.id) {
        request.addEventListener('success', () => this.transaction.abort(), { once: true });
      }
      return request;
    });
    try {
      await expect(
        createLocalRepositories(name, () => settings).entries.list(PERSONAL),
      ).rejects.toBeDefined();
      expect(await db.get('entries', deleted.id)).toEqual({ ...old, archivedAt: old.updatedAt });
      expect(await db.getAllFromIndex('breaks', 'byEntry', deleted.id)).toHaveLength(1);
      expect(await db.getFromIndex('notes', 'byEntry', deleted.id)).toBeDefined();
      expect(await db.get('contextPreferences', '__phase23GuestArchivesCleaned')).toBeUndefined();
    } finally {
      interrupt.mockRestore();
    }
    const reopened = createLocalRepositories(name, () => settings);
    expect((await reopened.entries.list(PERSONAL)).map(({ entry }) => entry.id)).toEqual([
      active.id,
    ]);
    expect(await db.get('entries', deleted.id)).toBeUndefined();
    expect(await db.getAllFromIndex('breaks', 'byEntry', deleted.id)).toEqual([]);
    expect(await db.getFromIndex('notes', 'byEntry', deleted.id)).toBeUndefined();
    expect(await db.get('contextPreferences', 'old-import-ledger')).toBeDefined();
    const account = create();
    const surviving = (await reopened.entries.get(active.id))!;
    expect(await account.sync!.importGuest(surviving)).toBe(true);
    expect(await account.sync!.importGuest(surviving)).toBe(false);
    expect(
      await account.sync!.importGuest({
        ...surviving,
        entry: { ...old, archivedAt: old.updatedAt },
      }),
    ).toBe(false);
    expect(await reopened.entries.get(active.id)).toEqual(surviving);
    await createWorkEntryService(reopened.entries, reopened.preferences).archive(surviving);
    expect(await db.get('entries', active.id)).toBeUndefined();
    expect(await db.getAll('breaks')).toEqual([]);
    expect(await db.getAll('notes')).toEqual([]);
    expect(await createLocalRepositories(name, () => settings).entries.list(PERSONAL)).toEqual([]);
    db.close();
  });

  it('retains the raw draft until account settings arrive and preserves finalized historical totals', async () => {
    const uid = crypto.randomUUID();
    const workspace = create(uid);
    const sync = workspace.sync!;
    const item = draft('Provisional');
    const earlier = draft('Historical');
    await createWorkEntryService(workspace.entries, workspace.preferences).save(
      earlier,
      INITIAL_RULE,
    );
    const work = createWorkEntryService(
      workspace.entries,
      workspace.preferences,
      sync.settingsReady,
    );
    await work.save(item, INITIAL_RULE);
    const reopened = create(uid);
    expect(await reopened.entries.get(item.id)).toMatchObject({
      entry: { calculationPending: true, roundedWorkMinutes: 533, actualWorkMinutes: 533 },
    });
    const historical = await reopened.entries.get(earlier.id);
    const rule = { ...INITIAL_RULE, mode: 'down' as const };
    await reopened.sync!.apply({
      revision: 1,
      sequence: 1,
      operationId: 'server-settings',
      snapshot: { kind: 'settings', value: { durationFormat: 'decimal', weekStart: 7, rule } },
    });
    expect(await reopened.sync!.settingsReady()).toBe(true);
    const final = await reopened.entries.get(item.id);
    expect(final).toMatchObject({
      entry: { roundedWorkMinutes: 525, actualWorkMinutes: 533, calculationRuleSnapshot: rule },
      note: { text: 'Provisional' },
    });
    expect(final?.entry).not.toHaveProperty('calculationPending');
    expect(await reopened.entries.get(earlier.id)).toEqual(historical);
  });

  it('persists both conflicting versions, continues unrelated work and retains the choice until remote confirmation', async () => {
    const uid = crypto.randomUUID();
    const workspace = create(uid);
    const service = createWorkEntryService(workspace.entries, workspace.preferences);
    const local = workspace.sync!;
    const shift = draft('Local version');
    await service.save(shift, INITIAL_RULE);
    const staged = (await local.prepare())!;
    const stale = staged.snapshot;
    if (stale.kind !== 'shift' || !stale.record)
      throw new Error('Fixture did not produce a shift.');
    const unknownRemote: RemoteVersion = {
      revision: 2,
      sequence: 2,
      operationId: 'remote-version',
      snapshot: {
        kind: 'shift',
        id: shift.id,
        workDate: date,
        archivedAt: stale.record.entry.updatedAt,
      },
    };
    await local.complete(staged, { kind: 'conflict', version: unknownRemote });
    const another = draft('Independent');
    await service.save(another, INITIAL_RULE);
    const other = await local.prepare();
    expect(other?.snapshot).toMatchObject({ id: another.id });
    const again = create(uid);
    const conflict = (await again.sync!.getConflicts())[0];
    expect(conflict).toMatchObject({
      local: { record: { note: { text: 'Local version' } } },
      remote: unknownRemote,
    });
    expect(await again.entries.list(PERSONAL)).toHaveLength(2);
    const choice = (await again.sync!.selectConflict(conflict, 'remote'))!;
    expect(await create(uid).sync!.pendingResolution()).toMatchObject({
      id: choice.id,
      baseRevision: 2,
      resolve: true,
    });
    expect(await create(uid).sync!.getConflicts()).toHaveLength(1);
    const advanced = { ...unknownRemote, revision: 3, sequence: 3 };
    await again.sync!.complete(choice, { kind: 'conflict', version: advanced });
    expect(await again.sync!.selectConflict(conflict, 'remote')).toBeUndefined();
    const refreshed = (await again.sync!.getConflicts())[0];
    expect(refreshed.remote.revision).toBe(3);
    const confirmed = (await again.sync!.selectConflict(refreshed, 'remote'))!;
    await again.sync!.complete(confirmed, {
      kind: 'confirmed',
      version: { ...advanced, revision: 4, sequence: 4, operationId: confirmed.id },
    });
    expect(await again.sync!.getConflicts()).toEqual([]);
    expect(await again.entries.get(shift.id)).toBeUndefined();
    expect(await again.entries.list(PERSONAL)).toHaveLength(1);
  });

  it('merges independent profile fields with a new operation ID and preserves same-field conflicts', async () => {
    const workspace = create();
    const local = workspace.sync!;
    const baseline = {
      kind: 'profile' as const,
      value: { firstName: 'Before', lastName: 'Original' },
    };
    await local.apply({ revision: 1, sequence: 1, operationId: 'initial', snapshot: baseline });
    await workspace.profile!.save({ firstName: 'Edited on this device' });
    const outgoing = (await local.prepare())!;
    const remote = {
      revision: 2,
      sequence: 2,
      operationId: 'remote-profile',
      snapshot: { ...baseline, value: { ...baseline.value, lastName: 'Edited on another device' } },
    };
    await local.complete(outgoing, { kind: 'conflict', version: remote });
    const merged = (await local.prepare())!;
    expect(merged.id).not.toBe(outgoing.id);
    expect(merged).toMatchObject({
      baseRevision: 2,
      snapshot: {
        value: { firstName: 'Edited on this device', lastName: 'Edited on another device' },
      },
    });
    expect(await workspace.profile!.get()).toMatchObject({
      details: merged.snapshot.kind === 'profile' && merged.snapshot.value,
    });
    const overlap = {
      ...remote,
      revision: 3,
      sequence: 3,
      operationId: 'same-field',
      snapshot: {
        ...remote.snapshot,
        value: { ...remote.snapshot.value, firstName: 'Remote first name' },
      },
    };
    await local.complete(merged, { kind: 'conflict', version: overlap });
    expect(await local.getConflicts()).toHaveLength(1);
    expect(
      await workspace
        .profile!.save({ firstName: 'Another edit' })
        .catch((error: unknown) => (error as Error).constructor.name),
    ).toBe('RevisionConflict');
  });

  it('drains a persistent queue after reconnect and catches up by revision', async () => {
    const workspace = create();
    const service = createWorkEntryService(workspace.entries, workspace.preferences);
    const item = draft('Before going offline');
    await service.save(item, INITIAL_RULE);
    await workspace.sync!.ensureSettings();
    const remote = new Map<string, RemoteVersion>();
    const events: { sequence: number; key: ReturnType<typeof entityKey> }[] = [];
    const uploads: string[] = [];
    const transport: SyncTransport = {
      get: async (key) => remote.get(key),
      async commit(mutation) {
        const key = entityKey(mutation.snapshot);
        uploads.push(key);
        const version = {
          sequence: events.length + 1,
          revision: mutation.baseRevision + 1,
          operationId: mutation.id,
          snapshot: mutation.snapshot,
        };
        remote.set(key, version);
        events.push({ key, sequence: version.sequence });
        return { kind: 'confirmed', version };
      },
      highWater: async () => events.length,
      listShifts: async () => ({ values: [] }),
      changes: async (sequence) => events.slice(sequence),
      watchChanges: () => () => undefined,
    };
    let connected = false;
    let status = '';
    const engine = createSyncEngine({
      local: workspace.sync!,
      transport,
      online: () => connected,
      changed: () => undefined,
      status: (value) => {
        status = value;
      },
      exclusive: async (task) => task(),
    });
    engine.start();
    try {
      await engine.drain();
      expect(status).toBe('offline');
      expect(uploads).toEqual([]);
      connected = true;
      await engine.drain();
      expect(uploads).toEqual(['shift:' + item.id, 'settings']);
      expect(status).toBe('synced');
      expect(await workspace.countPending()).toBe(0);
      const saved = (await workspace.entries.get(item.id))!;
      await service.save(
        { ...draftForRecord(saved), note: 'After reconnect' },
        INITIAL_RULE,
        saved,
      );
      await engine.drain();
      expect((await transport.get(`shift:${item.id}`))?.revision).toBe(2);
    } finally {
      engine.stop();
    }
  });
});
