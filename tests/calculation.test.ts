import { describe, expect, it } from 'vitest';
import { calculateShift, roundMinutes } from '../src/domain/calculation';
import {
  formatDuration,
  formatTimeInput,
  inferEndDate,
  movePeriod,
  periodRange,
  resolveTime,
  stepTime,
} from '../src/domain/calendar';
import { INITIAL_RULE, type BreakDraft, type RoundingMode } from '../src/domain/types';

const noRounding = { ...INITIAL_RULE, mode: 'none' as const };
const base = {
  timezone: 'Europe/London',
  start: { date: '2026-12-09', time: '07:01' },
  end: { date: '2026-12-09', time: '16:31' },
  breaks: [] as BreakDraft[],
};
const rest = (durationMinutes: number, id = 'break'): BreakDraft => ({
  id,
  name: '',
  durationMinutes,
});

describe('calculation engine', () => {
  it('deducts every nonzero break without changing exact input', () => {
    const result = calculateShift(
      { ...base, breaks: [rest(30), rest(15, 'second'), rest(0, 'skipped')] },
      noRounding,
    );
    expect(result).toMatchObject({
      ok: true,
      value: {
        calculation: {
          shiftDurationMinutes: 570,
          totalBreakMinutes: 45,
          actualWorkMinutes: 525,
          roundedWorkMinutes: 525,
          roundingDifferenceMinutes: 0,
        },
        startDateTime: '2026-12-09T07:01:00Z',
      },
    });
    expect(base.start.time).toBe('07:01');
  });
  it('rounds actual time after breaks and leaves original durations intact', () => {
    expect(
      calculateShift(
        { ...base, end: { ...base.end, time: '16:39' }, breaks: [rest(30)] },
        INITIAL_RULE,
      ),
    ).toMatchObject({
      ok: true,
      value: {
        calculation: {
          shiftDurationMinutes: 578,
          actualWorkMinutes: 548,
          roundedWorkMinutes: 555,
          roundingDifferenceMinutes: 7,
        },
      },
    });
  });
  it.each<[RoundingMode, number]>([
    ['none', 547],
    ['nearest', 540],
    ['down', 540],
    ['up', 555],
  ])('supports %s rounding', (mode, expected) => {
    expect(roundMinutes(547, { ...INITIAL_RULE, mode })).toBe(expected);
  });
  it('supports different intervals without changing the stored rule definition', () => {
    expect(roundMinutes(545, { ...INITIAL_RULE, intervalMinutes: 10 })).toBe(550);
  });
  it('uses an explicit end date for overnight shifts and timed breaks', () => {
    const result = calculateShift(
      {
        ...base,
        start: { date: '2026-12-09', time: '23:55' },
        end: { date: '2026-12-10', time: '02:03' },
        breaks: [{ ...rest(15), start: { date: '2026-12-10', time: '00:20' } }],
      },
      noRounding,
    );
    expect(result).toMatchObject({
      ok: true,
      value: { calculation: { shiftDurationMinutes: 128, roundedWorkMinutes: 113 } },
    });
  });
  it('uses actual elapsed minutes across the spring clock change', () => {
    expect(
      calculateShift(
        {
          ...base,
          start: { date: '2025-03-30', time: '00:30' },
          end: { date: '2025-03-30', time: '03:00' },
        },
        noRounding,
      ),
    ).toMatchObject({ ok: true, value: { calculation: { shiftDurationMinutes: 90 } } });
  });
  it('rejects a nonexistent local time', () => {
    expect(
      calculateShift({ ...base, start: { date: '2025-03-30', time: '01:30' } }, INITIAL_RULE),
    ).toEqual({ ok: false, error: 'nonexistentTime' });
  });
  it('allows both occurrences of a repeated local time', () => {
    const local = { date: '2025-10-26', time: '01:15' };
    expect(resolveTime(local, base.timezone).status).toBe('ambiguous');
    expect(
      calculateShift({ ...base, start: local, end: { ...local, occurrence: 'later' } }, noRounding),
    ).toMatchObject({ ok: true, value: { calculation: { shiftDurationMinutes: 60 } } });
  });
  it('rejects invalid manual fields without assigning dates or rounding', () => {
    expect(calculateShift({ ...base, start: { ...base.start, time: '' } }, INITIAL_RULE)).toEqual({
      ok: false,
      error: 'invalidTime',
    });
    expect(calculateShift({ ...base, end: { ...base.end, time: '06:00' } }, INITIAL_RULE)).toEqual({
      ok: false,
      error: 'invalidOrder',
    });
  });
  it('rejects negative, excessive, overlapping, and outside breaks', () => {
    expect(calculateShift({ ...base, breaks: [rest(-15)] }, INITIAL_RULE)).toEqual({
      ok: false,
      error: 'invalidBreakDuration',
    });
    expect(calculateShift({ ...base, breaks: [rest(600)] }, INITIAL_RULE)).toEqual({
      ok: false,
      error: 'breakTotal',
    });
    expect(
      calculateShift(
        { ...base, breaks: [{ ...rest(15), start: { ...base.start, time: '06:45' } }] },
        INITIAL_RULE,
      ),
    ).toEqual({ ok: false, error: 'breakOutside' });
    expect(
      calculateShift(
        {
          ...base,
          breaks: [
            { ...rest(30), start: { ...base.start, time: '10:00' } },
            { ...rest(15, 'second'), start: { ...base.start, time: '10:15' } },
          ],
        },
        INITIAL_RULE,
      ),
    ).toEqual({ ok: false, error: 'breakOverlap' });
  });
});

describe('calendar and time display', () => {
  it.each<[string, -1 | 1, string, string]>([
    ['07:01', 1, '07:15', '2026-12-09'],
    ['07:01', -1, '07:00', '2026-12-09'],
    ['07:15', 1, '07:30', '2026-12-09'],
    ['07:15', -1, '07:00', '2026-12-09'],
    ['18:06', -1, '18:00', '2026-12-09'],
    ['18:06', 1, '18:15', '2026-12-09'],
    ['23:59', 1, '00:00', '2026-12-10'],
    ['00:00', -1, '23:45', '2026-12-08'],
  ])('steps %s by direction %i', (time, direction, expected, date) => {
    expect(stepTime({ date: '2026-12-09', time }, direction)).toEqual({ date, time: expected });
  });
  it('keeps a cleared input empty', () => {
    expect(stepTime({ date: '2026-12-09', time: '' }, 1).time).toBe('');
  });
  it.each([
    ['0600', '06:00'],
    ['1730', '17:30'],
    ['0701', '07:01'],
    ['2359', '23:59'],
    ['17:30', '17:30'],
    ['17:0', '17:0'],
    ['7:30', '7:30'],
    ['', ''],
    ['2501', '25:01'],
  ])('formats editable time %s without rounding', (input, expected) => {
    expect(formatTimeInput(input)).toBe(expected);
  });
  it.each([
    ['06:00', '18:00', '2026-12-09', 720],
    ['22:00', '06:00', '2026-12-10', 480],
    ['06:00', '06:00', '2026-12-09', 0],
  ])('infers the end date for %s to %s', (startTime, endTime, expectedDate, minutes) => {
    const start = { date: '2026-12-09', time: startTime };
    const date = inferEndDate(start, endTime);
    expect(date).toBe(expectedDate);
    const result = calculateShift({ ...base, start, end: { date, time: endTime } }, noRounding);
    if (minutes)
      expect(result).toMatchObject({
        ok: true,
        value: { calculation: { shiftDurationMinutes: minutes } },
      });
    else expect(result).toEqual({ ok: false, error: 'invalidOrder' });
  });
  it.each([
    [660, '11,00'],
    [667, '11,00'],
    [668, '11,25'],
    [682, '11,25'],
    [683, '11,50'],
    [697, '11,50'],
    [698, '11,75'],
    [712, '11,75'],
    [713, '12,00'],
    [-8, '−0,25'],
    [-7, '0,00'],
  ])('displays %i minutes to the nearest quarter hour in Russian', (minutes, expected) => {
    expect(formatDuration(minutes, 'decimal', 'ru')).toBe(expected);
  });
  it('uses the selected decimal separator and keeps exact minutes in hours and minutes', () => {
    expect(formatDuration(668, 'decimal', 'en')).toBe('11.25');
    expect(formatDuration(668, 'hoursMinutes', 'en')).toBe('11:08');
    expect(formatDuration(667, 'hoursMinutes', 'ru')).toBe('11:07');
    expect(formatDuration(-7, 'hoursMinutes', 'ru')).toBe('−0:07');
  });
  it('supports locale-independent date bounds, week starts, leap dates, and custom navigation', () => {
    const custom = { from: '2024-02-28', to: '2024-03-01' };
    expect(periodRange('week', '2024-02-29', 7, custom)).toEqual({
      from: '2024-02-25',
      to: '2024-03-02',
    });
    expect(periodRange('week', '2024-02-29', 1, custom)).toEqual({
      from: '2024-02-26',
      to: '2024-03-03',
    });
    expect(periodRange('month', '2024-02-29', 1, custom)).toEqual({
      from: '2024-02-01',
      to: '2024-02-29',
    });
    expect(periodRange('all', '2024-02-29', 1, custom)).toBeUndefined();
    expect(movePeriod('custom', '2024-02-29', 1, custom).custom).toEqual({
      from: '2024-03-02',
      to: '2024-03-04',
    });
  });
});
