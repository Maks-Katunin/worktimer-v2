import type { EntryRecord, WorkBreak, WorkEntry } from '../../domain/types';
import { PERSONAL } from '../../domain/types';
import { InvalidSyncData } from './protocol';

const separator = '|';
const rowSeparator = ';';
function encode(value = '') {
  return encodeURIComponent(value).replace(
    /[!'()*~]/g,
    (character) => '%' + character.charCodeAt(0).toString(16).toUpperCase(),
  );
}

export function encodeBreaks(breaks: WorkBreak[]) {
  return breaks
    .map((item) =>
      [
        encode(item.id),
        encode(item.createdAt),
        encode(item.updatedAt),
        item.revision,
        item.sortOrder,
        item.durationMinutes,
        encode(item.name),
        encode(item.start?.date),
        encode(item.start?.time),
        item.start?.occurrence ?? '',
        encode(item.startDateTime),
      ].join(separator),
    )
    .join(rowSeparator);
}

export function decodeBreaks(encoded: string, entryId: string): WorkBreak[] {
  if (!encoded) return [];
  return encoded.split(rowSeparator).map((row) => {
    const [
      id,
      created,
      updated,
      revision,
      order,
      minutes,
      name,
      date,
      time,
      occurrence,
      utc,
      ...rest
    ] = row.split(separator);
    if (
      !id ||
      !created ||
      !updated ||
      utc === undefined ||
      rest.length ||
      ![revision, order, minutes].every(
        (value) => /^\d+$/.test(value) && Number.isSafeInteger(Number(value)),
      ) ||
      Number(minutes) <= 0 ||
      Number(minutes) % 15 !== 0 ||
      Boolean(date) !== Boolean(time) ||
      !['', 'earlier', 'later'].includes(occurrence)
    )
      throw new InvalidSyncData('Invalid encoded break.');
    const start = date
      ? {
          date: decodeURIComponent(date),
          time: decodeURIComponent(time),
          occurrence: occurrence ? (occurrence as 'earlier' | 'later') : undefined,
        }
      : undefined;
    return {
      id: decodeURIComponent(id),
      entryId,
      schemaVersion: 2,
      createdAt: decodeURIComponent(created),
      updatedAt: decodeURIComponent(updated),
      revision: Number(revision),
      sortOrder: Number(order),
      durationMinutes: Number(minutes),
      name: name ? decodeURIComponent(name) : undefined,
      start,
      startDateTime: utc ? decodeURIComponent(utc) : undefined,
    };
  });
}

export function encodeEntry(entry: WorkEntry) {
  const { id, version, mode, intervalMinutes } = entry.calculationRuleSnapshot;
  return {
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt,
    revision: entry.revision,
    calculationVersion: entry.calculationVersion,
    timezone: entry.timezone,
    start: encodeTime(entry.start),
    end: encodeTime(entry.end),
    startDateTime: entry.startDateTime,
    endDateTime: entry.endDateTime,
    calculationRuleSnapshot: { id, version, mode, intervalMinutes },
    shiftDurationMinutes: entry.shiftDurationMinutes,
    totalBreakMinutes: entry.totalBreakMinutes,
    actualWorkMinutes: entry.actualWorkMinutes,
    roundedWorkMinutes: entry.roundedWorkMinutes,
    roundingDifferenceMinutes: entry.roundingDifferenceMinutes,
  };
}

function encodeTime(value: WorkEntry['start']) {
  return { date: value.date, time: value.time, occurrence: value.occurrence ?? null };
}

type TimeWire = ReturnType<typeof encodeTime>;
export type EntryWire = ReturnType<typeof encodeEntry>;
export type NoteWire = Omit<NonNullable<EntryRecord['note']>, 'entryId'>;

export function decodeEntry(
  id: string,
  uid: string,
  workDate: string,
  value: EntryWire,
): WorkEntry {
  const decodeTime = (time: TimeWire) => ({
    date: time.date,
    time: time.time,
    occurrence: time.occurrence ?? undefined,
  });
  return {
    ...value,
    id,
    userId: uid,
    schemaVersion: 2,
    context: PERSONAL,
    workDate,
    calculationRuleId: value.calculationRuleSnapshot.id,
    calculationRuleVersion: value.calculationRuleSnapshot.version,
    start: decodeTime(value.start),
    end: decodeTime(value.end),
  };
}
