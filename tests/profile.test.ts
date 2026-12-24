import 'fake-indexeddb/auto';
import { openDB } from 'idb';
import { expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { I18nextProvider } from 'react-i18next';
import { createInstance } from 'i18next';
import { Avatar } from '../src/features/profile/Avatar';
import { localizedAvatars } from '../src/features/profile/avatarCatalog';
import { avatarInitial, validBirthDate, validProfileName } from '../src/domain/profile';
import { calendarRange, chartPeriods } from '../src/domain/calendar';
import { createAccountRepositories, createLocalRepositories } from '../src/repositories/indexedDb';
import { INITIAL_RULE, type UserPreferences } from '../src/domain/types';
import { createWorkspace } from '../src/app/dependencies';

const settings: UserPreferences = {
  timezone: 'Asia/Bishkek',
  language: 'en',
  theme: 'system',
  weekStart: 1,
  durationFormat: 'hoursMinutes',
  rule: INITIAL_RULE,
};

const oldUid = () => crypto.randomUUID();

async function oldAccount(uid: string, version: 3 | 4 | 5 = 3) {
  const db = await openDB(`worktimer-v2-account:${uid}`, version, {
    upgrade(db) {
      const entries = db.createObjectStore('entries', { keyPath: 'id' });
      entries.createIndex('byContextDate', ['contextKey', 'workDate', 'startDateTime']);
      db.createObjectStore('breaks', { keyPath: 'id' }).createIndex('byEntry', 'entryId');
      db.createObjectStore('notes', { keyPath: 'id' }).createIndex('byEntry', 'entryId');
      db.createObjectStore('contextPreferences');
      db.createObjectStore('userPreferences');
      db.createObjectStore('outbox', { keyPath: 'sequence', autoIncrement: true });
      if (version === 4) db.createObjectStore('profile');
      if (version === 5) db.createObjectStore('localProfile');
    },
  });
  const entry = {
    id: 'shift',
    workDate: '2024-02-29',
    timezone: 'Asia/Bishkek',
    roundedWorkMinutes: 390,
    start: { date: '2024-02-29', time: '09:00' },
  };
  const pending = {
    kind: 'preferences.update',
    id: 'past',
    uid,
    version: 1,
    value: { timezone: 'Asia/Bishkek' },
  };
  await db.put('entries', entry);
  await db.add('outbox', pending);
  await db.put('userPreferences', settings, 'local');
  const legacyProfile = {
    revision: 7,
    personalizationOffered: true,
    details: {
      firstName: 'Test v4',
      avatar: { kind: 'photo', dataUrl: 'data:image/webp;base64,AA==' },
    },
  };
  if (version === 4) await db.put('profile', legacyProfile, 'local');
  if (version === 5) await db.put('localProfile', legacyProfile, 'local');
  db.close();
  return { entry, pending, legacyProfile };
}

it('validates calendar dates and preserves Unicode names and initials', () => {
  expect(validBirthDate('', '2026-12-10')).toBe(true);
  expect(validBirthDate('2000-02-29', '2026-12-10')).toBe(true);
  expect(validBirthDate('2001-02-29', '2026-12-10')).toBe(false);
  expect(validBirthDate('2026-12-11', '2026-12-10')).toBe(false);
  for (const name of ['周小明', 'خالد', 'Ёлка', 'Ọlá', 'A\u0301lvaro'])
    expect(validProfileName(name)).toBe(true);
  expect(validProfileName('First\nSecond')).toBe(false);
  expect(avatarInitial(' a\u0301lvaro', 'en')).toBe('A\u0301');
  expect(avatarInitial('周小明', 'en')).toBe('周');
});

it('renders avatar fallback and independent decorative, badge and unread layers', async () => {
  const i18n = createInstance();
  await i18n.init({
    lng: 'en',
    resources: { en: { translation: { profile: { unread: 'New content' } } } },
  });
  const props = {
    name: 'Лада',
    choice: { kind: 'built-in' as const, id: 'missing' },
    frame: true,
    badge: '✓',
    unread: true,
  };
  const markup = renderToStaticMarkup(
    createElement(I18nextProvider, { i18n, children: createElement(Avatar, props) }),
  );
  expect(markup).toMatch(/avatar-initial">Л/);
  expect(markup).toContain('avatar-frame');
  expect(markup).toContain('avatar-badge');
  expect(markup).toContain('avatar-ring');
  expect(markup).toContain('New content');
  const plain = renderToStaticMarkup(
    createElement(I18nextProvider, {
      i18n,
      children: createElement(Avatar, { ...props, unread: false }),
    }),
  );
  expect(plain).not.toContain('avatar-ring');
  expect(plain).toContain('avatar-frame');
});

it('upgrades a v3 account without rewriting its historic entries or pending operations', async () => {
  const uid = oldUid();
  const { entry, pending } = await oldAccount(uid);
  const account = createAccountRepositories(uid, () => settings);
  expect((await account.entries.get('shift'))?.entry).toEqual(entry);
  expect(await account.preferences.getUser()).toEqual(settings);
  expect(await account.listPending()).toEqual([{ ...pending, sequence: 1 }]);
  const profile = account.profile!;
  expect((await profile.get()).details).toEqual({});
  expect(
    await Promise.all([profile.claimPersonalization(), profile.claimPersonalization()]),
  ).toEqual([true, false]);
  await profile.save({
    firstName: 'Lada',
    birthDate: '2000-02-29',
    avatar: { kind: 'built-in', id: 'country_kg' },
  });
  expect(await createAccountRepositories(uid, () => settings).profile!.get()).toMatchObject({
    details: { firstName: 'Lada' },
    personalizationOffered: true,
  });
  await profile.save({ firstName: undefined, birthDate: undefined, avatar: undefined });
  expect((await profile.get()).details).toEqual({});
  expect(await account.listPending()).toEqual([
    { ...pending, sequence: 1 },
    expect.objectContaining({ kind: 'profile.update', revision: 1 }),
    expect.objectContaining({ kind: 'profile.update', revision: 2 }),
  ]);
  expect(JSON.stringify(await account.listPending())).not.toContain('Lada');
  expect(
    (await createAccountRepositories(oldUid(), () => settings).profile!.get()).details,
  ).toEqual({});
});

it('keeps a compatible shared device zone and isolates account preferences and queue data', async () => {
  const uid = oldUid();
  await oldAccount(uid);
  const device = createLocalRepositories('worktimer-v2-local', () => ({
    ...settings,
    timezone: 'Europe/Berlin',
  }));
  await device.preferences.getUser();
  const first = createWorkspace(uid);
  const second = createWorkspace(oldUid());
  expect(await first.legacyAccountTimezone()).toBe('Asia/Bishkek');
  expect((await first.preferences.getUser()).timezone).toBe('Europe/Berlin');
  await first.preferences.updateUser((previous) => ({
    ...previous,
    language: 'ru',
    theme: 'dark',
    timezone: 'Asia/Tokyo',
    timezoneMode: 'fixed',
    durationFormat: 'decimal',
    weekStart: 7,
  }));
  expect(await second.preferences.getUser()).toMatchObject({
    timezone: 'Asia/Tokyo',
    language: 'ru',
    theme: 'dark',
    durationFormat: 'decimal',
    weekStart: 1,
  });
  const queue = await createAccountRepositories(uid).listPending();
  expect(queue[1]).toMatchObject({
    kind: 'preferences.update',
    value: { durationFormat: 'decimal', weekStart: 7 },
  });
  expect(queue[1]).not.toHaveProperty('value.timezone');
  expect((await first.entries.get('shift'))?.entry.timezone).toBe('Asia/Bishkek');
  expect(await first.legacyAccountTimezone()).toBe('Asia/Bishkek');
});

it('splits month and year graphs into matching calendar buckets at week and year edges', () => {
  const month = calendarRange('month', '2026-01-03', 1);
  expect(chartPeriods('month', month, 1)[0]).toEqual({ from: '2026-01-01', to: '2026-01-04' });
  expect(chartPeriods('month', month, 7)[0]).toEqual({ from: '2026-01-01', to: '2026-01-03' });
  const year = calendarRange('year', '2024-06-15', 1);
  expect(chartPeriods('year', year, 1)[1]).toEqual({ from: '2024-02-01', to: '2024-02-29' });
  expect(chartPeriods('year', year, 1)).toHaveLength(12);
});

it('keeps the v4 profile, avatar, preferences, entry and queue and preserves the old store', async () => {
  const uid = oldUid();
  const { entry, pending, legacyProfile } = await oldAccount(uid, 4);
  const account = createAccountRepositories(uid, () => settings);
  expect(await account.profile!.get()).toEqual(legacyProfile);
  expect(await account.profile!.claimPersonalization()).toBe(false);
  expect((await account.entries.get(entry.id))?.entry).toEqual(entry);
  expect(await account.preferences.getUser()).toEqual(settings);
  expect(await account.listPending()).toEqual([{ ...pending, sequence: 1 }]);

  expect(await account.profile!.save({ lastName: 'Example' })).toMatchObject({
    revision: 8,
    details: { ...legacyProfile.details, lastName: 'Example' },
  });
  expect(await account.listPending()).toEqual([
    { ...pending, sequence: 1 },
    expect.objectContaining({ kind: 'profile.update', revision: 8, sequence: 2 }),
  ]);
  const migrated = await openDB(`worktimer-v2-account:${uid}`);
  expect(migrated.version).toBe(6);
  expect(await migrated.get('profile', 'local')).toEqual(legacyProfile);
  migrated.close();
  expect((await createAccountRepositories(oldUid()).profile!.get()).details).toEqual({});
});

it('upgrades an existing Phase 2.2 v5 account without resetting its profile, shifts, settings or queue', async () => {
  const uid = oldUid();
  const { entry, pending, legacyProfile } = await oldAccount(uid, 5);
  const account = createAccountRepositories(uid, () => ({
    ...settings,
    durationFormat: 'decimal',
  }));
  expect(await account.profile!.get()).toEqual(legacyProfile);
  expect((await account.entries.get(entry.id))?.entry).toEqual(entry);
  expect(await account.preferences.getUser()).toEqual(settings);
  expect(await account.sync!.settingsReady()).toBe(true);
  expect(await account.listPending()).toEqual([{ ...pending, sequence: 1 }]);
});

it('keeps the guest on v2 without opening account stores', async () => {
  const name = `guest-v2-${oldUid()}`;
  const guest = createLocalRepositories(name, () => settings);
  expect(await guest.preferences.getUser()).toEqual(settings);
  expect(guest.profile).toBeUndefined();
  const db = await openDB(name);
  expect(db.version).toBe(2);
  expect(db.objectStoreNames.contains('localProfile')).toBe(false);
  expect(db.objectStoreNames.contains('outbox')).toBe(false);
  db.close();
});

it.each([
  ['кыр', 'kg'],
  ['Кыргызстан', 'kg'],
  ['kyrg', 'kg'],
  ['KG', 'kg'],
  ['узб', 'uz'],
  ['uzbek', 'uz'],
  ['UZ', 'uz'],
  ['United Kingdom', 'gb'],
  ['GB', 'gb'],
])('matches the flag query %s independently of the interface language', (filter, code) => {
  for (const locale of ['ru', 'en']) {
    const options = localizedAvatars('country', locale, (key) => key, filter);
    expect(options.map(({ id }) => id)).toContain(`country_${code}`);
  }
});
