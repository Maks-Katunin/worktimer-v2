import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { INITIAL_RULE, PERSONAL, type EntryDraft, type UserPreferences } from '../src/domain/types';
import { createAccountRepositories, createLocalRepositories } from '../src/repositories/indexedDb';
import { RevisionConflict } from '../src/repositories/contracts';
import { createWorkEntryService, draftForRecord } from '../src/services/workEntries';
import { authMessage } from '../src/services/auth/session';

const settings: UserPreferences = {
  timezone: 'UTC',
  theme: 'system',
  language: 'en',
  durationFormat: 'hoursMinutes',
  weekStart: 1,
  rule: INITIAL_RULE,
};

function draft(note: string): EntryDraft {
  return {
    id: crypto.randomUUID(),
    timezone: 'UTC',
    context: PERSONAL,
    note,
    breaks: [],
    start: { date: '2026-12-09', time: '07:01' },
    end: { date: '2026-12-09', time: '17:30' },
  };
}

describe('local account workspaces', () => {
  it('keeps the same entry ID independent in guest, account A and account B', async () => {
    const uid = crypto.randomUUID();
    const guest = createLocalRepositories(`guest-${uid}`, () => settings);
    const account = createAccountRepositories(uid, () => settings);
    const other = createAccountRepositories(crypto.randomUUID(), () => settings);
    const item = draft('Guest note');
    await createWorkEntryService(guest.entries, guest.preferences).save(item, INITIAL_RULE);
    expect(await account.entries.get(item.id)).toBeUndefined();
    await createWorkEntryService(account.entries, account.preferences).save(
      { ...item, note: 'Account A note' },
      INITIAL_RULE,
    );
    expect((await guest.entries.get(item.id))?.note?.text).toBe('Guest note');
    expect((await account.entries.get(item.id))?.note?.text).toBe('Account A note');
    expect((await account.entries.get(item.id))?.entry.userId).toBe(uid);
    expect(await other.entries.get(item.id)).toBeUndefined();
    expect(await guest.listPending()).toEqual([]);
    expect(await other.listPending()).toEqual([]);
  });

  it('commits entry changes and their outbox together across reconnect and rejects stale updates', async () => {
    const uid = crypto.randomUUID();
    const account = createAccountRepositories(uid, () => settings);
    const service = createWorkEntryService(account.entries, account.preferences);
    const item = draft('Before');
    await Promise.all([service.save(item, INITIAL_RULE), service.save(item, INITIAL_RULE)]);
    const stale = (await account.entries.get(item.id))!;
    await service.save({ ...draftForRecord(stale), note: 'After' }, INITIAL_RULE, stale);
    await expect(service.save(draftForRecord(stale), INITIAL_RULE, stale)).rejects.toBeInstanceOf(
      RevisionConflict,
    );
    await service.archive((await account.entries.get(item.id))!);
    await account.preferences.updateUser((previous) => ({
      ...previous,
      durationFormat: 'decimal',
    }));
    await account.preferences.updateUser((previous) => ({ ...previous, theme: 'dark' }));

    const reopened = createAccountRepositories(uid, () => settings);
    expect(await reopened.entries.get(item.id)).toBeUndefined();
    expect(await reopened.countPending()).toBe(4);
    const queue = await reopened.listPending();
    expect(queue.map(({ kind }) => kind)).toEqual([
      'entry.save',
      'entry.save',
      'entry.archive',
      'preferences.update',
    ]);
    expect(queue.map(({ sequence }) => sequence)).toEqual([1, 2, 3, 4]);
    expect(new Set(queue.map(({ id }) => id)).size).toBe(4);
    expect(queue.every((operation) => operation.uid === uid && operation.version === 1)).toBe(true);
    expect(queue[1]).toMatchObject({ expectedRevision: 1, record: { note: { text: 'After' } } });
    expect(queue[3]).toMatchObject({ value: { durationFormat: 'decimal' } });
    expect(JSON.stringify(queue[3])).not.toContain('theme');
  });
});

describe('authentication errors', () => {
  it('localizes recoverable errors without showing Firebase diagnostics', () => {
    expect(authMessage({ code: 'auth/network-request-failed', message: 'private detail' })).toBe(
      'auth.error.network',
    );
    expect(authMessage({ code: 'auth/user-not-found' })).toBe(
      authMessage({ code: 'auth/wrong-password' }),
    );
    expect(authMessage(new Error('SDK diagnostics'))).toBe('auth.error.generic');
  });
});
