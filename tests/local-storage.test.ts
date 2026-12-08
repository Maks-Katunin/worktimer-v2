import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { createLocalRepositories } from '../src/repositories/indexedDb';
import { RevisionConflict } from '../src/repositories/contracts';
import { INITIAL_RULE, PERSONAL, type EntryDraft, type UserPreferences } from '../src/domain/types';
import {
  changePreferences,
  createWorkEntryService,
  draftForRecord,
} from '../src/services/workEntries';
import { calculateStatistics, selectRecords } from '../src/domain/statistics';
import { isFeatureAvailable, localFeatures } from '../src/features/registry/featureRegistry';

const defaults: UserPreferences = {
  timezone: 'Europe/London',
  language: 'en',
  theme: 'system',
  durationFormat: 'hoursMinutes',
  weekStart: 1,
  rule: INITIAL_RULE,
};
const team = {
  type: 'team',
  teamId: 'example-team-id',
  membershipId: 'example-membership-id',
} as const;

function setup() {
  const name = `test-${crypto.randomUUID()}`;
  const reopen = () => createLocalRepositories(name, () => defaults);
  const { entries, preferences } = reopen();
  const service = createWorkEntryService(entries, preferences);
  function draft(extra: Partial<EntryDraft> = {}): EntryDraft {
    return {
      id: crypto.randomUUID(),
      context: PERSONAL,
      timezone: defaults.timezone,
      start: { date: '2026-12-09', time: '07:01' },
      end: { date: '2026-12-09', time: '16:39' },
      breaks: [],
      note: '',
      ...extra,
    };
  }
  return { reopen, entries, preferences, service, draft };
}

describe('IndexedDB and work-entry service', () => {
  it('persists independent note and break records through a new connection', async () => {
    const { reopen, service, draft } = setup();
    const shift = draft({
      note: 'Initial note\nSearch this line',
      breaks: [{ id: crypto.randomUUID(), name: 'Lunch', durationMinutes: 30, isPaid: false }],
    });
    await service.save(shift, INITIAL_RULE);
    const { entries } = reopen();
    const record = await entries.get(shift.id);
    expect(record).toMatchObject({
      entry: { roundedWorkMinutes: 555 },
      note: { text: shift.note, visibility: 'private' },
    });
    expect(record?.breaks).toMatchObject([{ name: 'Lunch', durationMinutes: 30, sortOrder: 0 }]);
    expect(record?.entry).not.toHaveProperty('note');
    expect(record?.entry).not.toHaveProperty('breaks');
  });
  it('creates a draft seeded with local time and no fabricated account or note', async () => {
    const { service } = setup();
    const draft = await service.newDraft('Asia/Bishkek');
    expect(draft.start).toEqual(draft.end);
    expect(draft.context).toEqual(PERSONAL);
    expect(draft.note).toBe('');
    expect(draft.breaks).toEqual([]);
  });
  it('applies smart defaults only after creation and independently for each context', async () => {
    const { service, preferences, entries, draft } = setup();
    const shift = draft({
      note: 'private',
      end: { date: '2026-12-10', time: '02:01' },
      breaks: [{ id: crypto.randomUUID(), name: 'Lunch', durationMinutes: 15, isPaid: true }],
    });
    await service.save(shift, INITIAL_RULE);
    await service.save(
      draft({ context: team, start: { date: '2026-12-09', time: '08:27' } }),
      INITIAL_RULE,
    );
    const previous = (await entries.get(shift.id))!;
    await service.save(
      { ...draftForRecord(previous), start: { ...shift.start, time: '08:05' } },
      INITIAL_RULE,
      previous,
    );
    const template = await preferences.getContext(PERSONAL);
    expect(template).toMatchObject({
      startTime: '07:01',
      endTime: '02:01',
      endDayOffset: 1,
      breaks: [{ isPaid: true }],
    });
    const next = await service.newDraft(defaults.timezone);
    expect(next.note).toBe('');
    expect(next.breaks[0].id).not.toBe(shift.breaks[0].id);
    expect((await preferences.getContext(team))?.startTime).toBe('08:27');
  });
  it('does not mutate defaults after validation fails', async () => {
    const { service, preferences, draft } = setup();
    await expect(
      service.save(
        draft({ breaks: [{ id: 'bad', name: '', durationMinutes: -15, isPaid: false }] }),
        INITIAL_RULE,
      ),
    ).rejects.toMatchObject({ reason: 'invalidBreakDuration' });
    expect(await preferences.getContext(PERSONAL)).toBeUndefined();
  });
  it('keeps the original rule when editing and applies the new version only to new shifts', async () => {
    const { entries, preferences, service, draft, reopen } = setup();
    const original = draft({ note: 'before' });
    await service.save(original, INITIAL_RULE);
    const { rule, ...rest } = defaults;
    expect(rule.version).toBe(1);
    const current = await preferences.updateUser((previous) =>
      changePreferences(previous, { ...rest, rounding: 'up' }),
    );
    expect((await reopen().preferences.getUser()).rule.version).toBe(2);
    const record = (await entries.get(original.id))!;
    await service.save({ ...draftForRecord(record), note: 'after' }, current.rule, record);
    const edited = (await entries.get(original.id))!;
    expect(edited.entry.calculationRuleSnapshot).toEqual(INITIAL_RULE);
    expect(edited.note).toMatchObject({ id: record.note?.id, text: 'after', revision: 2 });
    const next = draft();
    await service.save(next, current.rule);
    expect((await entries.get(next.id))?.entry.calculationRuleVersion).toBe(2);
  });
  it('commits a repeated create once and rejects stale edits across connections', async () => {
    const { reopen, entries, service, draft } = setup();
    const shift = draft();
    const second = reopen();
    const otherService = createWorkEntryService(second.entries, second.preferences);
    const events: string[] = [];
    service.subscribe((event) => {
      events.push(event.type);
    });
    otherService.subscribe((event) => {
      events.push(event.type);
    });
    await Promise.all([service.save(shift, INITIAL_RULE), otherService.save(shift, INITIAL_RULE)]);
    expect(await entries.list(PERSONAL)).toHaveLength(1);
    expect(events).toEqual(['WorkEntryCreated']);
    const old = (await entries.get(shift.id))!;
    await otherService.save({ ...draftForRecord(old), note: 'concurrent' }, INITIAL_RULE, old);
    await expect(
      service.save({ ...draftForRecord(old), note: 'stale' }, INITIAL_RULE, old),
    ).rejects.toBeInstanceOf(RevisionConflict);
    expect((await entries.get(shift.id))?.note?.text).toBe('concurrent');
  });
  it('removes an emptied note and hides archived entries in queries and statistics', async () => {
    const { entries, service, draft } = setup();
    const shift = draft({ note: 'remove me' });
    await service.save(shift, INITIAL_RULE);
    const first = (await entries.get(shift.id))!;
    await service.save({ ...draftForRecord(first), note: ' ' }, INITIAL_RULE, first);
    const updated = (await entries.get(shift.id))!;
    expect(updated.note).toBeUndefined();
    await service.archive(updated);
    expect(await entries.get(shift.id)).toBeUndefined();
    expect(await entries.list(PERSONAL)).toHaveLength(0);
  });
  it('isolates contexts, searches the whole note, bounds dates and counts unique workdays', async () => {
    const { entries, service, draft } = setup();
    await service.save(draft({ note: 'First line\nИскомая заметка' }), INITIAL_RULE);
    await service.save(draft({ start: { date: '2026-12-09', time: '08:00' } }), INITIAL_RULE);
    await service.save(draft({ context: team }), INITIAL_RULE);
    await service.save(draft({ start: { date: '2026-12-08', time: '08:00' } }), INITIAL_RULE);
    const matches = await entries.list(PERSONAL, { from: '2026-12-09', to: '2026-12-09' });
    expect(matches).toHaveLength(2);
    expect(selectRecords(matches, { query: 'искомая', locale: 'ru' })).toHaveLength(1);
    expect(calculateStatistics(matches.map(({ entry }) => entry))).toEqual({
      totalMinutes: 1110,
      workDays: 1,
      shifts: 2,
      averageMinutes: 1110,
    });
    expect(await entries.list(PERSONAL, undefined, 1)).toEqual([matches[0]]);
    expect(await entries.list(team)).toHaveLength(1);
  });
});

describe('feature availability', () => {
  it('shows local functionality without surfacing planned work or disabled features', () => {
    expect(isFeatureAvailable('context.personal', localFeatures)).toBe(true);
    expect(isFeatureAvailable('journal.personal', localFeatures)).toBe(true);
    expect(isFeatureAvailable('context.personal', { ...localFeatures, modules: new Set() })).toBe(
      false,
    );
    expect(
      isFeatureAvailable('teams.create', {
        ...localFeatures,
        modules: new Set(['auth', 'teams']),
        permissions: new Set(['account.active']),
      }),
    ).toBe(false);
    expect(isFeatureAvailable('reports.send', localFeatures)).toBe(false);
  });
});
