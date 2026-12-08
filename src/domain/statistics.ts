import type { DateRange } from './calendar';
import { contextKey, type Context, type JournalRecord, type WorkEntry } from './types';

export function selectRecords(
  records: readonly JournalRecord[],
  {
    range,
    context,
    query = '',
    locale = 'en',
  }: { range?: DateRange; context?: Context; query?: string; locale?: string } = {},
) {
  const search = query.trim().normalize('NFC').toLocaleLowerCase(locale);
  return records.filter(
    ({ entry, note }) =>
      !entry.archivedAt &&
      (!range || (entry.workDate >= range.from && entry.workDate <= range.to)) &&
      (!context || contextKey(context) === contextKey(entry.context)) &&
      (!search || note?.text.normalize('NFC').toLocaleLowerCase(locale).includes(search)),
  );
}

export interface Statistics {
  totalMinutes: number;
  workDays: number;
  shifts: number;
  averageMinutes: number;
}

export function calculateStatistics(entries: readonly WorkEntry[]): Statistics {
  const days = new Set<string>();
  let totalMinutes = 0;
  let shifts = 0;
  for (const entry of entries) {
    if (entry.archivedAt) continue;
    days.add(entry.workDate);
    totalMinutes += entry.roundedWorkMinutes;
    shifts += 1;
  }
  return {
    totalMinutes,
    workDays: days.size,
    shifts,
    averageMinutes: days.size ? Math.round(totalMinutes / days.size) : 0,
  };
}

export function dailyMinutes(entries: readonly WorkEntry[]) {
  const totals = new Map<string, number>();
  for (const entry of entries) {
    if (entry.archivedAt) continue;
    totals.set(entry.workDate, (totals.get(entry.workDate) ?? 0) + entry.roundedWorkMinutes);
  }
  return totals;
}
