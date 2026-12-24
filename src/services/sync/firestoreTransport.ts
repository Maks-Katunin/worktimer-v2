import {
  Bytes,
  collection,
  doc,
  documentId,
  getDocFromServer,
  getDocsFromServer,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  startAfter,
  where,
  type DocumentData,
  type DocumentSnapshot,
  type Firestore,
  type QueryConstraint,
} from 'firebase/firestore';
import type { EntryRecord } from '../../domain/types';
import type { DateRange } from '../../domain/calendar';
import type { AvatarChoice, ProfileDetails } from '../../domain/profile';
import type { AccountPreferences } from '../../repositories/outbox';
import {
  entityKey,
  InvalidSyncData,
  type Delivery,
  type EntityKey,
  type Mutation,
  type RemoteVersion,
  type ShiftCursor,
  type Snapshot,
  type SyncTransport,
} from './protocol';
import {
  decodeBreaks,
  decodeEntry,
  encodeBreaks,
  encodeEntry,
  type EntryWire,
  type NoteWire,
} from './wire';

const maxPhotoBytes = 48 * 1024;
function encodePhoto(avatar: Extract<AvatarChoice, { kind: 'photo' }>) {
  const match = /^data:(image\/(?:jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(avatar.dataUrl);
  if (!match) throw new InvalidSyncData('Invalid optimized photo.');
  const image = Uint8Array.from(atob(match[2]), (c) => c.charCodeAt(0));
  if (!image.length || image.length > maxPhotoBytes)
    throw new InvalidSyncData('Photo is too large.');
  return { mime: match[1], image: Bytes.fromUint8Array(image) };
}

function sameImportedShift(local: EntryRecord, remote: EntryRecord) {
  const entry = (record: EntryRecord) =>
    JSON.stringify({ ...encodeEntry(record.entry), revision: 0 });
  return (
    entry(local) === entry(remote) &&
    encodeBreaks(local.breaks) === encodeBreaks(remote.breaks) &&
    local.note?.text === remote.note?.text
  );
}

export function firestoreSync(db: Firestore, uid: string): SyncTransport {
  const user = doc(db, 'users', uid);
  const shifts = collection(user, 'shifts');
  const notes = collection(user, 'notes');
  const settings = doc(collection(user, 'settings'), 'main');
  const profile = doc(collection(user, 'profile'), 'main');
  const photo = doc(collection(user, 'profile'), 'photo');
  const state = doc(collection(user, 'sync'), 'state');
  const operations = collection(user, 'operations');
  let cachedPhoto: { revision: number; dataUrl: string } | undefined;
  function ref(key: EntityKey) {
    if (key === 'settings') return settings;
    if (key === 'profile') return profile;
    return doc(shifts, key.slice(6));
  }

  async function fromDocument(
    key: EntityKey,
    document: DocumentSnapshot,
  ): Promise<RemoteVersion | undefined> {
    if (!document.exists()) return undefined;
    let current: DocumentSnapshot = document;
    for (let attempt = 0; attempt < 3; attempt++) {
      const value = current.data();
      if (
        !value ||
        value.schemaVersion !== 1 ||
        !Number.isSafeInteger(value.revision) ||
        !Number.isSafeInteger(value.sequence) ||
        typeof value.operationId !== 'string'
      )
        throw new InvalidSyncData('Unknown cloud document version.');
      let snapshot: Snapshot;
      if (key === 'settings') {
        const prefs = value.preferences as AccountPreferences;
        snapshot = { kind: 'settings', value: prefs };
      } else if (key === 'profile') {
        const data: ProfileDetails = {};
        if (typeof value.firstName === 'string') data.firstName = value.firstName;
        if (typeof value.lastName === 'string') data.lastName = value.lastName;
        if (typeof value.birthDate === 'string') data.birthDate = value.birthDate;
        if (value.avatar.kind === 'built-in')
          data.avatar = { kind: 'built-in', id: value.avatar.id };
        if (value.avatar.kind === 'photo') {
          if (cachedPhoto?.revision !== value.avatar.photoRevision) {
            const stored = (await getDocFromServer(photo)).data();
            if (!stored || stored.revision !== value.avatar.photoRevision) {
              current = await getDocFromServer(profile);
              continue;
            }
            if (
              !(stored.image instanceof Bytes) ||
              stored.image.toUint8Array().length > maxPhotoBytes ||
              !['image/jpeg', 'image/webp'].includes(stored.mime)
            ) {
              throw new InvalidSyncData('Invalid stored photo.');
            }
            cachedPhoto = {
              revision: value.avatar.photoRevision as number,
              dataUrl: 'data:' + stored.mime + ';base64,' + stored.image.toBase64(),
            };
          }
          data.avatar = { kind: 'photo', dataUrl: cachedPhoto!.dataUrl };
        } else {
          cachedPhoto = undefined;
        }
        snapshot = { kind: 'profile', value: data };
      } else {
        const id = current.id;
        const header = {
          kind: 'shift' as const,
          id,
          workDate: value.workDate,
          originGuestId: value.originGuestId ?? undefined,
        };
        if (value.status === 'archived') {
          snapshot = { ...header, archivedAt: value.archivedAt };
        } else {
          let note;
          if (value.hasNote) {
            const stored = (await getDocFromServer(doc(notes, id))).data();
            if (
              !stored ||
              stored.revision !== value.revision ||
              stored.operationId !== value.operationId
            ) {
              current = await getDocFromServer(doc(shifts, id));
              continue;
            }
            if (!stored.note) throw new InvalidSyncData('Missing private note.');
            note = { ...(stored.note as NoteWire), entryId: id };
          }
          snapshot = {
            ...header,
            record: {
              entry: decodeEntry(id, uid, value.workDate, value.entry as EntryWire),
              breaks: decodeBreaks(value.breaks, id),
              note,
            },
          };
        }
      }
      return {
        revision: value.revision,
        sequence: value.sequence,
        operationId: value.operationId,
        snapshot,
      };
    }
    throw Object.assign(new Error('Cloud record changed while reading a related document.'), {
      code: 'aborted',
    });
  }

  async function get(key: EntityKey) {
    return fromDocument(key, await getDocFromServer(ref(key)));
  }

  return {
    get,
    async highWater() {
      return (await getDocFromServer(state)).data()?.sequence ?? 0;
    },
    async commit(mutation: Mutation) {
      const snapshot = mutation.snapshot;
      const key = entityKey(snapshot);
      const target = ref(key);
      const receipt = doc(operations, mutation.id);
      let observedSequence: number | undefined;
      type Write =
        { kind: 'duplicate' | 'conflict' } | { kind: 'confirmed'; version: RemoteVersion };
      async function write(attempt: number): Promise<Write> {
        return runTransaction(db, async (transaction) => {
          const previousReceipt = (await transaction.get(receipt)).data();
          if (previousReceipt) {
            if (
              previousReceipt.target !== key ||
              previousReceipt.baseRevision !== mutation.baseRevision
            )
              throw new InvalidSyncData('Operation ID was reused for another intent.');
            return { kind: 'duplicate' as const };
          }
          const before = (await transaction.get(target)).data();
          if (
            (before?.revision ?? 0) !== mutation.baseRevision ||
            (before?.status === 'archived' &&
              snapshot.kind === 'shift' &&
              snapshot.record &&
              !mutation.resolve)
          ) {
            return { kind: 'conflict' as const };
          }
          const previousSequence: number = (await transaction.get(state)).data()?.sequence ?? 0;
          observedSequence = previousSequence;
          const sequence = previousSequence + 1;
          const revision = mutation.baseRevision + 1;
          const stamp = {
            schemaVersion: 1,
            revision,
            sequence,
            operationId: mutation.id,
            updatedAt: serverTimestamp(),
          };
          if (snapshot.kind === 'shift') {
            const record = snapshot.record;
            const body = {
              ...stamp,
              context: 'personal',
              workDate: snapshot.workDate,
              status: record ? 'active' : 'archived',
              archivedAt: snapshot.archivedAt ?? null,
              originGuestId: snapshot.originGuestId ?? null,
              hasNote: Boolean(record?.note),
              entry: record ? encodeEntry(record.entry) : null,
              breaks: record ? encodeBreaks(record.breaks) : '',
            };
            let note: NoteWire | null = null;
            if (record?.note) {
              const value: NoteWire & { entryId?: string } = { ...record.note };
              delete value.entryId;
              note = value;
            }
            transaction.set(target, body);
            transaction.set(doc(notes, snapshot.id), { ...stamp, shiftId: snapshot.id, note });
          } else if (snapshot.kind === 'settings') {
            const { durationFormat, weekStart, rule } = snapshot.value;
            transaction.set(settings, {
              ...stamp,
              preferences: { durationFormat, weekStart, rule },
            });
          } else {
            const avatar = snapshot.value.avatar;
            const baseline =
              mutation.base?.kind === 'profile' ? mutation.base.value.avatar : undefined;
            let avatarWire: DocumentData = avatar ?? { kind: 'automatic' };
            if (avatar?.kind === 'photo') {
              const unchanged =
                before?.avatar.kind === 'photo' &&
                baseline?.kind === 'photo' &&
                baseline.dataUrl === avatar.dataUrl;
              avatarWire = {
                kind: 'photo',
                photoRevision: unchanged ? before.avatar.photoRevision : revision,
              };
              if (!unchanged)
                transaction.set(photo, { ...stamp, ...encodePhoto(avatar), status: 'active' });
            } else if (before?.avatar.kind === 'photo') {
              transaction.set(photo, { ...stamp, status: 'removed' });
            }
            transaction.set(profile, {
              ...stamp,
              firstName: snapshot.value.firstName ?? null,
              lastName: snapshot.value.lastName ?? null,
              birthDate: snapshot.value.birthDate ?? null,
              avatar: avatarWire,
            });
          }
          transaction.set(state, { schemaVersion: 1, sequence, operationId: mutation.id });
          transaction.set(receipt, {
            ...stamp,
            target: key,
            baseRevision: mutation.baseRevision,
            resolution: Boolean(mutation.resolve),
          });
          return {
            kind: 'confirmed' as const,
            version: { revision, sequence, operationId: mutation.id, snapshot },
          };
        }).catch(async (error: unknown) => {
          if (
            observedSequence === undefined ||
            typeof error !== 'object' ||
            !error ||
            !('code' in error) ||
            error.code !== 'permission-denied'
          )
            throw error;
          // The emulator can evaluate the rules against a newer counter before reporting write contention.
          const stored = await getDocFromServer(state).catch(() => undefined);
          const current: number = stored?.data()?.sequence ?? 0;
          if (current <= observedSequence) throw error;
          if (attempt >= 2)
            throw Object.assign(new Error('Cloud counter changed during delivery.'), {
              code: 'aborted',
            });
          return write(attempt + 1);
        });
      }
      const result = await write(0);
      if (result.kind === 'confirmed') return result;
      const version = await get(key);
      if (!version) throw new InvalidSyncData('Matching cloud version is missing.');
      if (
        result.kind === 'conflict' &&
        snapshot.kind === 'shift' &&
        snapshot.originGuestId &&
        version.snapshot.kind === 'shift' &&
        version.snapshot.originGuestId === snapshot.originGuestId &&
        snapshot.record &&
        version.snapshot.record &&
        sameImportedShift(snapshot.record, version.snapshot.record) &&
        mutation.baseRevision === 0 &&
        mutation.resolve !== true
      ) {
        return { kind: 'duplicate', version };
      }
      return { kind: result.kind, version } satisfies Delivery;
    },
    async listShifts(cursor: ShiftCursor | undefined, range: DateRange | undefined, size: number) {
      const constraints: QueryConstraint[] = [];
      if (range)
        constraints.push(where('workDate', '>=', range.from), where('workDate', '<=', range.to));
      constraints.push(orderBy('workDate', 'desc'), orderBy(documentId(), 'desc'));
      if (cursor) constraints.push(startAfter(cursor.date, cursor.id));
      constraints.push(limit(size));
      const page = await getDocsFromServer(query(shifts, ...constraints));
      const values = await Promise.all(
        page.docs.map((row) => fromDocument(('shift:' + row.id) as EntityKey, row)),
      );
      const last = page.docs.at(-1);
      return {
        values: values.filter((value): value is RemoteVersion => Boolean(value)),
        next: page.size === size && last ? { date: last.data().workDate, id: last.id } : undefined,
      };
    },
    async changes(after: number, size: number) {
      const rows = await getDocsFromServer(
        query(operations, where('sequence', '>', after), orderBy('sequence'), limit(size)),
      );
      return rows.docs.map((row) => ({
        sequence: row.data().sequence as number,
        key: row.data().target as EntityKey,
      }));
    },
    watchChanges(wake, report) {
      return onSnapshot(
        state,
        { includeMetadataChanges: true },
        (snapshot) => {
          if (!snapshot.metadata.fromCache && !snapshot.metadata.hasPendingWrites) wake();
        },
        report,
      );
    },
  };
}
