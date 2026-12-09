import { createContext, useContext } from 'react';
import { createAccountRepositories, createLocalRepositories } from '../repositories/indexedDb';
import { createWorkEntryService } from '../services/workEntries';
import type { PreferencesRepository } from '../repositories/contracts';

let guest: ReturnType<typeof createLocalRepositories> | undefined;

export function createWorkspace(uid?: string) {
  const device = (guest ??= createLocalRepositories());
  const scoped = uid ? createAccountRepositories(uid) : device;
  const preferences: PreferencesRepository = uid
    ? {
        ...scoped.preferences,
        async getUser() {
          const [account, deviceSettings] = await Promise.all([
            scoped.preferences.getUser(),
            device.preferences.getUser(),
          ]);
          return { ...account, language: deviceSettings.language, theme: deviceSettings.theme };
        },
        async updateUser(update) {
          const { language, theme } = await device.preferences.getUser();
          let nextDevice = { language, theme };
          const updated = await scoped.preferences.updateUser((account) => {
            const next = update({ ...account, language, theme });
            nextDevice = { language: next.language, theme: next.theme };
            return { ...next, language: account.language, theme: account.theme };
          });
          if (nextDevice.language !== language || nextDevice.theme !== theme) {
            await device.preferences.updateUser((current) => ({ ...current, ...nextDevice }));
          }
          return { ...updated, ...nextDevice };
        },
      }
    : device.preferences;

  return {
    entries: scoped.entries,
    preferences,
    countPending: scoped.countPending,
    workEntries: createWorkEntryService(scoped.entries, preferences),
    changesChannel: uid ? `worktimer-v2-account:${uid}:changes` : 'worktimer-v2-local-changes',
  };
}

export const WorkspaceContext = createContext<ReturnType<typeof createWorkspace> | null>(null);

export function useWorkspace() {
  const workspace = useContext(WorkspaceContext);
  if (!workspace) throw new Error('No workspace repository is active.');
  return workspace;
}
