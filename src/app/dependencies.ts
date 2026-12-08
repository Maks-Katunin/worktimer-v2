import { createLocalRepositories } from '../repositories/indexedDb';
import { createWorkEntryService } from '../services/workEntries';

export const { entries, preferences } = createLocalRepositories();
export const workEntries = createWorkEntryService(entries, preferences);
