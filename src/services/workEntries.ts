import { addDays, dayOffset, nowInZone, validDate, validTime } from '../domain/calendar';
import { calculateShift, type CalculationError } from '../domain/calculation';
import {
  INITIAL_RULE,
  PERSONAL,
  type LocalTime,
  type CalculationRule,
  type Context,
  type ContextPreferences,
  type Entity,
  type EntryDraft,
  type EntryRecord,
  type UserPreferences,
  type WorkEntryEvent,
} from '../domain/types';
import type { EntryRepository, PreferencesRepository } from '../repositories/contracts';

export class EntryValidationError extends Error {
  constructor(readonly reason: CalculationError | 'legacyRecalculation') {
    super(reason);
  }
}

function stamp(id: string, now: string, previous?: Entity): Entity {
  return {
    id,
    createdAt: previous?.createdAt ?? now,
    updatedAt: now,
    revision: (previous?.revision ?? 0) + 1,
    schemaVersion: 1,
  };
}

export function draftForRecord({ entry, breaks, note }: EntryRecord): EntryDraft {
  return {
    id: entry.id,
    context: entry.context,
    timezone: entry.timezone,
    start: entry.start,
    end: entry.end,
    breaks: breaks.map((item) => ({
      id: item.id,
      name: item.name ?? '',
      start: item.start,
      durationMinutes: item.durationMinutes,
    })),
    note: note?.text ?? '',
  };
}

function remember(draft: EntryDraft): ContextPreferences {
  return {
    startTime: draft.start.time,
    endTime: draft.end.time,
    startOccurrence: draft.start.occurrence,
    endOccurrence: draft.end.occurrence,
    endDayOffset: dayOffset(draft.start.date, draft.end.date),
    breaks: draft.breaks.map((item) => {
      const start =
        item.start && validDate(item.start.date) && validTime(item.start.time)
          ? item.start
          : undefined;
      return {
        name: item.name,
        startTime: start?.time,
        startOccurrence: start?.occurrence,
        startDayOffset: start ? dayOffset(draft.start.date, start.date) : undefined,
        durationMinutes: item.durationMinutes,
      };
    }),
  };
}

function sameLocalTime(left?: LocalTime, right?: LocalTime) {
  return (
    left?.date === right?.date &&
    left?.time === right?.time &&
    (left?.occurrence ?? 'earlier') === (right?.occurrence ?? 'earlier')
  );
}

function sameCalculationInputs(draft: EntryDraft, previous: EntryRecord) {
  const { entry, breaks } = previous;
  if (
    draft.timezone !== entry.timezone ||
    !sameLocalTime(draft.start, entry.start) ||
    !sameLocalTime(draft.end, entry.end)
  )
    return false;
  const active = draft.breaks.filter((item) => item.durationMinutes !== 0);
  if (active.length !== breaks.length) return false;
  const oldBreaks = new Map(breaks.map((item) => [item.id, item]));
  return active.every((item) => {
    const old = oldBreaks.get(item.id);
    return old?.durationMinutes === item.durationMinutes && sameLocalTime(item.start, old.start);
  });
}

export const PROVISIONAL_RULE: CalculationRule = {
  ...INITIAL_RULE,
  id: 'provisional',
  mode: 'none',
};

export function previewEntry(draft: EntryDraft, rule: CalculationRule, previous?: EntryRecord) {
  if (
    previous &&
    (!previous.entry.calculationPending || rule.id === PROVISIONAL_RULE.id) &&
    sameCalculationInputs(draft, previous)
  ) {
    const { entry, breaks } = previous;
    const {
      shiftDurationMinutes,
      totalBreakMinutes,
      actualWorkMinutes,
      roundedWorkMinutes,
      roundingDifferenceMinutes,
      startDateTime,
      endDateTime,
      calculationVersion,
    } = entry;
    const breakStartTimes = new Map(
      breaks.flatMap((item) =>
        item.startDateTime ? [[item.id, item.startDateTime] as const] : [],
      ),
    );
    return {
      ok: true as const,
      value: {
        calculation: {
          shiftDurationMinutes,
          totalBreakMinutes,
          actualWorkMinutes,
          roundedWorkMinutes,
          roundingDifferenceMinutes,
        },
        startDateTime,
        endDateTime,
        breakStartTimes,
        calculationVersion,
      },
    };
  }
  const result = calculateShift(
    draft,
    previous && !previous.entry.calculationPending ? previous.entry.calculationRuleSnapshot : rule,
  );
  return result.ok
    ? { ok: true as const, value: { ...result.value, calculationVersion: 2 as const } }
    : result;
}

export function createWorkEntryService(
  entries: EntryRepository,
  preferences: PreferencesRepository,
  roundingSettingsReady?: () => Promise<boolean>,
) {
  const events = new EventTarget();
  const emit = (event: WorkEntryEvent) =>
    events.dispatchEvent(new CustomEvent('change', { detail: event }));

  return {
    subscribe(listener: (event: WorkEntryEvent) => void) {
      const handler = (event: Event) => listener((event as CustomEvent<WorkEntryEvent>).detail);
      events.addEventListener('change', handler);
      return () => events.removeEventListener('change', handler);
    },
    async newDraft(timezone: string, context: Context = PERSONAL): Promise<EntryDraft> {
      const defaults = await preferences.getContext(context);
      const now = nowInZone(timezone);
      return {
        id: crypto.randomUUID(),
        context,
        timezone,
        start: {
          date: now.date,
          time: defaults?.startTime ?? now.time,
          occurrence: defaults?.startOccurrence,
        },
        end: {
          date: addDays(now.date, defaults?.endDayOffset ?? 0),
          time: defaults?.endTime ?? now.time,
          occurrence: defaults?.endOccurrence,
        },
        breaks:
          defaults?.breaks.map((item) => ({
            id: crypto.randomUUID(),
            name: item.name,
            durationMinutes: item.durationMinutes,
            start: item.startTime
              ? {
                  time: item.startTime,
                  date: addDays(now.date, item.startDayOffset ?? 0),
                  occurrence: item.startOccurrence,
                }
              : undefined,
          })) ?? [],
        note: '',
      };
    },
    async save(
      draft: EntryDraft,
      rule: CalculationRule,
      previous?: EntryRecord,
      allowRecalculation = false,
    ) {
      const finalized = previous && !previous.entry.calculationPending;
      const provisional = !finalized && roundingSettingsReady && !(await roundingSettingsReady());
      const appliedRule = finalized
        ? previous.entry.calculationRuleSnapshot
        : provisional
          ? PROVISIONAL_RULE
          : roundingSettingsReady
            ? (await preferences.getUser()).rule
            : rule;
      const result = previewEntry(draft, appliedRule, previous);
      if (!result.ok) throw new EntryValidationError(result.error);
      if (
        previous?.entry.calculationVersion === 1 &&
        result.value.calculationVersion === 2 &&
        !allowRecalculation
      ) {
        throw new EntryValidationError('legacyRecalculation');
      }
      const now = new Date().toISOString();
      const oldBreaks = new Map(previous?.breaks.map((item) => [item.id, item]));
      const { calculation, startDateTime, endDateTime, breakStartTimes, calculationVersion } =
        result.value;
      const record: EntryRecord = {
        entry: {
          ...stamp(draft.id, now, previous?.entry),
          schemaVersion: 2,
          calculationVersion,
          ...(provisional ? { calculationPending: true as const } : {}),
          ...calculation,
          context: draft.context,
          userId: previous?.entry.userId,
          workDate: draft.start.date,
          start: draft.start,
          end: draft.end,
          startDateTime,
          endDateTime,
          timezone: draft.timezone,
          calculationRuleId: appliedRule.id,
          calculationRuleVersion: appliedRule.version,
          calculationRuleSnapshot: { ...appliedRule },
        },
        breaks: draft.breaks
          .filter((item) => item.durationMinutes > 0)
          .map((item, sortOrder) => ({
            ...stamp(item.id, now, oldBreaks.get(item.id)),
            schemaVersion: 2,
            entryId: draft.id,
            name: item.name.trim() || undefined,
            start: item.start,
            startDateTime: breakStartTimes.get(item.id),
            durationMinutes: item.durationMinutes,
            sortOrder,
          })),
        note: draft.note.trim()
          ? {
              ...stamp(previous?.note?.id ?? crypto.randomUUID(), now, previous?.note),
              entryId: draft.id,
              text: draft.note,
              visibility: 'private',
            }
          : undefined,
      };
      const written = await entries.save(
        record,
        previous?.entry.revision ?? 0,
        previous ? undefined : remember(draft),
      );
      if (written)
        emit({
          type: previous ? 'WorkEntryUpdated' : 'WorkEntryCreated',
          entryId: draft.id,
          revision: record.entry.revision,
          occurredAt: now,
        });
    },
    async archive(record: EntryRecord) {
      const occurredAt = new Date().toISOString();
      await entries.archive(record.entry.id, record.entry.revision, occurredAt);
      emit({
        type: 'WorkEntryDeleted',
        entryId: record.entry.id,
        revision: record.entry.revision + 1,
        occurredAt,
      });
    },
  };
}

export function changePreferences(
  current: UserPreferences,
  next: Omit<UserPreferences, 'rule'> & { rounding: CalculationRule['mode'] },
): UserPreferences {
  const { rounding, ...preferences } = next;
  return {
    ...preferences,
    rule:
      current.rule.mode === rounding
        ? current.rule
        : { ...current.rule, mode: rounding, version: current.rule.version + 1 },
  };
}
