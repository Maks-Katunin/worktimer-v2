import { createContext, useContext } from 'react';
import { deviceTimezone } from '../domain/calendar';
import { PERSONAL, type UserPreferences } from '../domain/types';
import { createAccountRepositories, createLocalRepositories } from '../repositories/indexedDb';
import { createWorkEntryService } from '../services/workEntries';
import type { PreferencesRepository } from '../repositories/contracts';

let guest: ReturnType<typeof createLocalRepositories> | undefined;

function deviceSettings(value: UserPreferences) {
  const timezoneMode = value.timezoneMode ?? 'fixed';
  return {
    language: value.language,
    theme: value.theme,
    timezone: timezoneMode === 'device' ? deviceTimezone() : value.timezone,
    timezoneMode,
  };
}

export function createWorkspace(uid?: string, synchronization = false) {
  const device = (guest ??= createLocalRepositories());
  const scoped = uid ? createAccountRepositories(uid) : device;
  const sync = synchronization ? scoped.sync : undefined;
  const preferences: PreferencesRepository = {
    ...scoped.preferences,
    async getUser() {
      const local = await device.preferences.getUser();
      return { ...(uid ? await scoped.preferences.getUser() : local), ...deviceSettings(local) };
    },
    async updateUser(update) {
      if (!uid)
        return device.preferences.updateUser((current) =>
          update({ ...current, ...deviceSettings(current) }),
        );
      const originalDevice = deviceSettings(await device.preferences.getUser());
      let nextDevice = originalDevice;
      const updated = await scoped.preferences.updateUser((account) => {
        const next = update({ ...account, ...originalDevice });
        nextDevice = deviceSettings(next);
        return {
          ...next,
          language: account.language,
          theme: account.theme,
          timezone: account.timezone,
          timezoneMode: account.timezoneMode,
        };
      });
      const changes = Object.fromEntries(
        (Object.keys(nextDevice) as (keyof typeof nextDevice)[])
          .filter((key) => nextDevice[key] !== originalDevice[key])
          .map((key) => [key, nextDevice[key]]),
      );
      const savedDevice = Object.keys(changes).length
        ? await device.preferences.updateUser((current) => ({ ...current, ...changes }))
        : await device.preferences.getUser();
      return { ...updated, ...deviceSettings(savedDevice) };
    },
  };

  return {
    entries: scoped.entries,
    profile: scoped.profile,
    preferences,
    async legacyAccountTimezone() {
      if (!uid) return undefined;
      const prior = await scoped.preferences.getUser();
      return prior.timezoneMode === undefined ? prior.timezone : undefined;
    },
    countPending: scoped.countPending,
    sync,
    async importGuestShifts(selected?: ReadonlySet<string>) {
      if (!sync) return 0;
      let imported = 0;
      for (const { entry } of await device.entries.list(PERSONAL)) {
        if (selected && !selected.has(entry.id)) continue;
        const record = await device.entries.get(entry.id);
        if (record && (await sync.importGuest(record))) imported += 1;
      }
      return imported;
    },
    workEntries: createWorkEntryService(scoped.entries, preferences, sync?.settingsReady),
    changesChannel: uid ? `worktimer-v2-account:${uid}:changes` : 'worktimer-v2-local-changes',
  };
}

export const WorkspaceContext = createContext<ReturnType<typeof createWorkspace> | null>(null);

export function useWorkspace() {
  const workspace = useContext(WorkspaceContext);
  if (!workspace) throw new Error('No workspace repository is active.');
  return workspace;
}
