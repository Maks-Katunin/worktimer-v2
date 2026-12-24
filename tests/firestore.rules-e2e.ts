import { readFileSync } from 'node:fs';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  type Firestore,
} from 'firebase/firestore';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { INITIAL_RULE, PERSONAL, type WorkEntry } from '../src/domain/types';
import { firestoreSync } from '../src/services/sync/firestoreTransport';
import type { ShiftSnapshot } from '../src/services/sync/protocol';

let environment: RulesTestEnvironment;

beforeAll(async () => {
  if (!process.env.FIRESTORE_EMULATOR_HOST)
    throw new Error('Run rule tests through Firebase Emulator Suite.');
  environment = await initializeTestEnvironment({
    projectId: 'demo-worktimer-v2',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  });
}, 20_000);

afterAll(async () => environment?.cleanup());

describe('Phase 2.1 Firestore boundary', () => {
  it('allows verified owners to read their records and collections', async () => {
    const db = environment.authenticatedContext('alice', { email_verified: true }).firestore();
    await assertSucceeds(getDoc(doc(db, 'users/alice')));
    await assertSucceeds(getDocs(collection(db, 'users/alice/entries')));
    await assertSucceeds(getDoc(doc(db, 'users/alice/notes/note')));
  });

  it('denies missing, unverified, or foreign users, global listing and unknown paths', async () => {
    const guest = environment.unauthenticatedContext().firestore();
    const unverified = environment
      .authenticatedContext('alice', { email_verified: false })
      .firestore();
    const missingClaim = environment.authenticatedContext('alice').firestore();
    const verified = environment
      .authenticatedContext('alice', { email_verified: true })
      .firestore();
    for (const database of [guest, unverified, missingClaim]) {
      await assertFails(getDoc(doc(database, 'users/alice/entries/entry')));
    }
    await assertFails(getDoc(doc(verified, 'users/bob/notes/note')));
    await assertFails(getDocs(collection(verified, 'users')));
    await assertFails(getDoc(doc(verified, 'users/alice/unknown/record')));
  });

  it('rejects owner and foreign writes until a validated sync protocol is enabled', async () => {
    const verified = environment
      .authenticatedContext('alice', { email_verified: true })
      .firestore();
    await assertFails(setDoc(doc(verified, 'users/alice/entries/entry'), { userId: 'alice' }));
    await assertFails(setDoc(doc(verified, 'users/bob/entries/entry'), { userId: 'alice' }));
  });
});

describe('Phase 2.3 emulator transport', () => {
  const uid = 'sync-owner';
  const time = '2026-12-24T08:00:00.000Z';
  const date = '2026-12-24';
  const id = 'fixture-shift';
  const key = 'shift:fixture-shift';
  const entry: WorkEntry = {
    id,
    userId: uid,
    createdAt: time,
    updatedAt: time,
    revision: 1,
    context: PERSONAL,
    schemaVersion: 2,
    calculationVersion: 2,
    workDate: date,
    timezone: 'UTC',
    start: { date, time: '08:00' },
    end: { date, time: '17:00' },
    startDateTime: time,
    endDateTime: '2026-12-24T17:00:00.000Z',
    calculationRuleId: INITIAL_RULE.id,
    calculationRuleVersion: INITIAL_RULE.version,
    calculationRuleSnapshot: INITIAL_RULE,
    shiftDurationMinutes: 540,
    totalBreakMinutes: 15,
    actualWorkMinutes: 525,
    roundedWorkMinutes: 525,
    roundingDifferenceMinutes: 0,
  };
  const record: ShiftSnapshot = {
    kind: 'shift',
    id,
    workDate: date,
    record: {
      entry,
      breaks: [
        {
          id: 'break-1',
          entryId: id,
          createdAt: time,
          updatedAt: time,
          revision: 1,
          schemaVersion: 2,
          name: 'Чай | café; 100%',
          durationMinutes: 15,
          sortOrder: 0,
        },
      ],
      note: {
        id: 'private-note',
        entryId: id,
        createdAt: time,
        updatedAt: time,
        revision: 1,
        schemaVersion: 1,
        visibility: 'private',
        text: 'Private test note',
      },
    },
  };

  it('commits a shift and private note atomically, deduplicates retry and rejects stale edits after deletion', async () => {
    const db = environment.authenticatedContext(uid, { email_verified: true }).firestore();
    const transport = firestoreSync(db as unknown as Firestore, uid);
    const foreign = environment
      .authenticatedContext('foreign', { email_verified: true })
      .firestore();
    const unverified = environment.authenticatedContext(uid, { email_verified: false }).firestore();
    const first = { id: 'first-write', baseRevision: 0, snapshot: record };
    expect((await transport.commit(first)).kind).toBe('confirmed');
    expect((await transport.commit(first)).kind).toBe('duplicate');
    expect(await transport.highWater()).toBe(1);
    expect(await transport.get(key)).toMatchObject({
      revision: 1,
      snapshot: {
        record: { note: { text: 'Private test note' }, breaks: [{ name: 'Чай | café; 100%' }] },
      },
    });
    expect(
      (await transport.listShifts(undefined, { from: date, to: date }, 1)).values,
    ).toHaveLength(1);
    const path = 'users/' + uid;
    for (const inaccessible of [foreign, unverified]) {
      await assertFails(getDoc(doc(inaccessible, path + '/shifts/' + id)));
      await assertFails(getDoc(doc(inaccessible, path + '/notes/' + id)));
      await assertFails(getDocs(collection(inaccessible, path + '/operations')));
    }
    await assertFails(updateDoc(doc(db, path + '/notes/' + id), { note: null }));
    const tombstone = { kind: 'shift' as const, id, workDate: date, archivedAt: time };
    expect(
      (await transport.commit({ id: 'delete-shift', baseRevision: 1, snapshot: tombstone })).kind,
    ).toBe('confirmed');
    expect(
      (await transport.commit({ id: 'old-edit', baseRevision: 1, snapshot: record })).kind,
    ).toBe('conflict');
    expect(
      (await transport.commit({ id: 'blind-restore', baseRevision: 2, snapshot: record })).kind,
    ).toBe('conflict');
    expect(await transport.get(key)).toMatchObject({ revision: 2, snapshot: tombstone });
    expect((await getDoc(doc(db, path + '/notes/' + id))).data()?.note).toBeNull();
    await assertFails(deleteDoc(doc(db, path + '/shifts/' + id)));
    expect(
      (
        await transport.commit({
          id: 'resolve-restore',
          baseRevision: 2,
          snapshot: record,
          resolve: true,
        })
      ).kind,
    ).toBe('confirmed');
    expect(await transport.changes(0, 10)).toEqual(
      [1, 2, 3].map((sequence) => ({ sequence, key })),
    );
  }, 20_000);

  it('validates every encoded break and can commit independent records from two clients', async () => {
    const owner = 'parallel-owner';
    const client = () =>
      firestoreSync(
        environment
          .authenticatedContext(owner, { email_verified: true })
          .firestore() as unknown as Firestore,
        owner,
      );
    const first = client();
    const second = client();
    const base = record.record!;
    const make = (id: string, durationMinutes: number, length: number): ShiftSnapshot => ({
      ...record,
      id,
      record: {
        entry: { ...base.entry, id },
        breaks: Array.from({ length }, (_, index) => ({
          ...base.breaks[0],
          id: 'child-' + index,
          entryId: id,
          sortOrder: index,
          durationMinutes,
        })),
      },
    });
    const bad = { id: 'bad-break', baseRevision: 0, snapshot: make('bad', 0, 1) };
    await expect(first.commit(bad)).rejects.toMatchObject({ code: 'permission-denied' });
    const imported = { ...make('many', 15, 300), originGuestId: 'many' };
    const results = await Promise.allSettled([
      first.commit({ id: 'long-list', baseRevision: 0, snapshot: imported }),
      second.commit({ id: 'other-client', baseRevision: 0, snapshot: make('separate', 15, 1) }),
    ]);
    expect(
      results.map((result) =>
        result.status === 'fulfilled' ? result.value.kind : String(result.reason),
      ),
    ).toEqual(['confirmed', 'confirmed']);
    expect(await first.highWater()).toBe(2);
    const loaded = (await second.get('shift:many'))?.snapshot;
    expect(loaded?.kind === 'shift' && loaded.record?.breaks).toHaveLength(300);
    const repeated = await second.commit({
      id: 'same-guest-data',
      baseRevision: 0,
      snapshot: imported,
    });
    expect(repeated.kind).toBe('duplicate');
    const deleted = {
      kind: 'shift' as const,
      id: 'many',
      workDate: date,
      originGuestId: 'many',
      archivedAt: time,
    };
    expect(
      (await first.commit({ id: 'remove-imported', baseRevision: 1, snapshot: deleted })).kind,
    ).toBe('confirmed');
    expect(
      (await second.commit({ id: 'repeat-after-removal', baseRevision: 0, snapshot: imported }))
        .kind,
    ).toBe('conflict');
    expect(await second.get('shift:many')).toMatchObject({ snapshot: deleted });
  }, 20_000);

  it('keeps settings account-scoped and stores the photo separately without rewriting an unchanged photo', async () => {
    const owner = 'profile-owner';
    const db = environment.authenticatedContext(owner, { email_verified: true }).firestore();
    const transport = firestoreSync(db as unknown as Firestore, owner);
    const settings = {
      kind: 'settings' as const,
      value: { durationFormat: 'decimal' as const, weekStart: 1 as const, rule: INITIAL_RULE },
    };
    expect(
      (await transport.commit({ id: 'settings-initial', baseRevision: 0, snapshot: settings }))
        .kind,
    ).toBe('confirmed');
    expect(await transport.get('settings')).toMatchObject({ snapshot: settings });
    const profile = {
      kind: 'profile' as const,
      value: { avatar: { kind: 'photo' as const, dataUrl: 'data:image/jpeg;base64,/9j/2Q==' } },
    };
    expect(
      (await transport.commit({ id: 'profile-photo', baseRevision: 0, snapshot: profile })).kind,
    ).toBe('confirmed');
    expect(await transport.get('profile')).toMatchObject({ snapshot: profile });
    const rename = { ...profile, value: { ...profile.value, firstName: 'Test' } };
    expect(
      (
        await transport.commit({
          id: 'profile-rename',
          baseRevision: 1,
          base: profile,
          snapshot: rename,
        })
      ).kind,
    ).toBe('confirmed');
    expect((await getDoc(doc(db, 'users', owner, 'profile', 'photo'))).data()?.revision).toBe(1);
    const remove = { kind: 'profile' as const, value: { firstName: 'Test' } };
    expect(
      (
        await transport.commit({
          id: 'profile-remove',
          baseRevision: 2,
          base: rename,
          snapshot: remove,
        })
      ).kind,
    ).toBe('confirmed');
    expect((await getDoc(doc(db, 'users', owner, 'profile', 'photo'))).data()).not.toHaveProperty(
      'image',
    );
    expect(await transport.get('profile')).toMatchObject({ snapshot: remove });
  }, 20_000);
});
