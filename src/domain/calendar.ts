import { Temporal } from '@js-temporal/polyfill';
import type { DurationFormat, LocalTime, WeekStart } from './types';

export type CalendarPeriod = 'week' | 'month' | 'year';

export function isCalendarPeriod(value: string | null): value is CalendarPeriod {
  return value === 'week' || value === 'month' || value === 'year';
}

export function deviceTimezone() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

export type Period = 'day' | 'week' | 'month' | 'year' | 'custom' | 'all';
export interface DateRange {
  from: string;
  to: string;
}

const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;
export const validTime = (time: string) => timePattern.test(time);

export function formatTimeInput(raw: string) {
  const [hours, ...parts] = raw.replace(/[^0-9:]/g, '').split(':');
  if (parts.length) return `${hours.slice(0, 2)}:${parts.join('').slice(0, 2)}`;
  const digits = hours.slice(0, 4);
  return digits.length > 2 ? `${digits.slice(0, 2)}:${digits.slice(2)}` : digits;
}

export function validDate(date: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date.startsWith('0000')) return false;
  try {
    return Temporal.PlainDate.from(date).toString() === date;
  } catch {
    return false;
  }
}

export function nowInZone(timezone: string, instant = Temporal.Now.instant()): LocalTime {
  const now = instant.toZonedDateTimeISO(timezone);
  return {
    date: now.toPlainDate().toString(),
    time: now.toPlainTime().toString({ smallestUnit: 'minute' }),
  };
}

export function addDays(date: string, days: number) {
  return Temporal.PlainDate.from(date).add({ days }).toString();
}

export function inferEndDate(start: LocalTime, endTime: string) {
  if (
    validDate(start.date) &&
    validTime(start.time) &&
    validTime(endTime) &&
    endTime < start.time
  ) {
    return addDays(start.date, 1);
  }
  return start.date;
}

export function dayOffset(from: string, to: string) {
  return Temporal.PlainDate.from(from).until(to, { largestUnit: 'days' }).days;
}

export function stepTime(value: LocalTime, direction: -1 | 1): LocalTime {
  if (!validDate(value.date) || !validTime(value.time)) return value;
  const current = Temporal.PlainDateTime.from(`${value.date}T${value.time}`);
  const remainder = current.minute % 15;
  const minutes = direction === 1 ? 15 - remainder : -(remainder || 15);
  const next = current.add({ minutes });
  return {
    date: next.toPlainDate().toString(),
    time: next.toPlainTime().toString({ smallestUnit: 'minute' }),
  };
}

export type ResolvedTime =
  | { status: 'valid' | 'ambiguous'; time: Temporal.ZonedDateTime }
  | { status: 'invalid' | 'nonexistent' };

export function resolveTime(value: LocalTime, timezone: string): ResolvedTime {
  if (!validDate(value.date) || !validTime(value.time)) return { status: 'invalid' };
  const local = Temporal.PlainDateTime.from(`${value.date}T${value.time}`);
  try {
    const earlier = local.toZonedDateTime(timezone, { disambiguation: 'earlier' });
    const later = local.toZonedDateTime(timezone, { disambiguation: 'later' });
    if (!earlier.toPlainDateTime().equals(local) || !later.toPlainDateTime().equals(local))
      return { status: 'nonexistent' };
    return {
      status: earlier.equals(later) ? 'valid' : 'ambiguous',
      time: value.occurrence === 'later' ? later : earlier,
    };
  } catch {
    return { status: 'invalid' };
  }
}

export function periodRange(
  period: Period,
  anchor: string,
  weekStart: WeekStart,
  custom: DateRange,
): DateRange | undefined {
  if (period === 'all') return undefined;
  if (period === 'custom') return custom;
  const date = Temporal.PlainDate.from(anchor);
  if (period === 'day') return { from: anchor, to: anchor };
  if (period === 'week') {
    const start = date.subtract({ days: (date.dayOfWeek - weekStart + 7) % 7 });
    return { from: start.toString(), to: start.add({ days: 6 }).toString() };
  }
  if (period === 'month') {
    return {
      from: date.with({ day: 1 }).toString(),
      to: date.with({ day: date.daysInMonth }).toString(),
    };
  }
  return {
    from: date.with({ month: 1, day: 1 }).toString(),
    to: date.with({ month: 12, day: 31 }).toString(),
  };
}

export function calendarRange(
  period: CalendarPeriod,
  anchor: string,
  weekStart: WeekStart,
): DateRange {
  return periodRange(period, anchor, weekStart, { from: anchor, to: anchor })!;
}

export function chartPeriods(period: CalendarPeriod, range: DateRange, weekStart: WeekStart) {
  const buckets: DateRange[] = [];
  for (let from = range.from; from <= range.to;) {
    const to =
      period === 'week'
        ? from
        : calendarRange(period === 'month' ? 'week' : 'month', from, weekStart).to;
    buckets.push({ from, to: to < range.to ? to : range.to });
    if (to >= range.to) break;
    from = addDays(to, 1);
  }
  return buckets;
}

export function movePeriod(period: Period, anchor: string, direction: -1 | 1, custom: DateRange) {
  const date = Temporal.PlainDate.from(anchor);
  switch (period) {
    case 'day':
      return { anchor: date.add({ days: direction }).toString(), custom };
    case 'week':
      return { anchor: date.add({ weeks: direction }).toString(), custom };
    case 'month':
      return { anchor: date.add({ months: direction }).toString(), custom };
    case 'year':
      return { anchor: date.add({ years: direction }).toString(), custom };
    case 'custom': {
      if (!validRange(custom)) return { anchor, custom };
      const days = (dayOffset(custom.from, custom.to) + 1) * direction;
      return { anchor, custom: { from: addDays(custom.from, days), to: addDays(custom.to, days) } };
    }
    default:
      return { anchor, custom };
  }
}

export const validRange = (range: DateRange) =>
  validDate(range.from) && validDate(range.to) && range.from <= range.to;

export function formatDate(date: string, locale: string, options: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' }).format(
    new Date(`${date}T12:00:00Z`),
  );
}

export function formatRange(range: DateRange, locale: string) {
  const formatter = new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
  return formatter.formatRange(
    new Date(`${range.from}T12:00:00Z`),
    new Date(`${range.to}T12:00:00Z`),
  );
}

export function formatDuration(minutes: number, format: DurationFormat, locale: string) {
  const sign = minutes < 0 ? '−' : '';
  const value = Math.abs(minutes);
  if (format === 'decimal') {
    const quarterHours = Math.round(value / 15);
    return (
      (quarterHours === 0 ? '' : sign) +
      new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(
        quarterHours / 4,
      )
    );
  }
  const hours = new Intl.NumberFormat(locale, { useGrouping: false }).format(
    Math.floor(value / 60),
  );
  const remainder = new Intl.NumberFormat(locale, { minimumIntegerDigits: 2 }).format(value % 60);
  return `${sign}${hours}:${remainder}`;
}
