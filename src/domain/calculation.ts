import { resolveTime } from './calendar';
import type { Calculation, CalculationRule, EntryDraft } from './types';

export type CalculationError =
  | 'invalidTime'
  | 'nonexistentTime'
  | 'invalidOrder'
  | 'invalidBreakDuration'
  | 'breakOutside'
  | 'breakOverlap'
  | 'breakTotal'
  | 'invalidRule';

export function roundMinutes(minutes: number, rule: CalculationRule): number {
  if (rule.mode === 'none') return minutes;
  if (!Number.isSafeInteger(rule.intervalMinutes) || rule.intervalMinutes <= 0)
    throw new RangeError('Invalid rounding interval');
  const units = minutes / rule.intervalMinutes;
  const round = { nearest: Math.round, down: Math.floor, up: Math.ceil }[rule.mode];
  return round(units) * rule.intervalMinutes;
}

interface Result {
  calculation: Calculation;
  startDateTime: string;
  endDateTime: string;
  breakStartTimes: Map<string, string>;
}

type CalculationResult = { ok: true; value: Result } | { ok: false; error: CalculationError };

export function calculateShift(
  draft: Pick<EntryDraft, 'start' | 'end' | 'breaks' | 'timezone'>,
  rule: CalculationRule,
): CalculationResult {
  const start = resolveTime(draft.start, draft.timezone);
  const end = resolveTime(draft.end, draft.timezone);
  if (start.status === 'nonexistent' || end.status === 'nonexistent')
    return { ok: false, error: 'nonexistentTime' };
  if (!('time' in start) || !('time' in end)) return { ok: false, error: 'invalidTime' };
  const minute = 60_000;
  const startMs = start.time.epochMilliseconds;
  const endMs = end.time.epochMilliseconds;
  // Historical IANA offsets may include seconds.
  const shiftDurationMinutes = Math.round((endMs - startMs) / minute);
  if (shiftDurationMinutes <= 0) return { ok: false, error: 'invalidOrder' };

  let totalBreakMinutes = 0;
  let paidBreakMinutes = 0;
  const timed: { from: number; to: number }[] = [];
  const breakStartTimes = new Map<string, string>();

  for (const item of draft.breaks) {
    const duration = item.durationMinutes;
    if (!Number.isSafeInteger(duration) || duration < 0 || duration % 15 !== 0)
      return { ok: false, error: 'invalidBreakDuration' };
    if (duration === 0) continue;
    totalBreakMinutes += duration;
    if (item.isPaid) paidBreakMinutes += duration;
    if (!item.start) continue;
    const resolved = resolveTime(item.start, draft.timezone);
    if (!('time' in resolved))
      return {
        ok: false,
        error: resolved.status === 'nonexistent' ? 'nonexistentTime' : 'invalidTime',
      };
    const from = resolved.time.epochMilliseconds;
    const to = from + duration * minute;
    if (from < startMs || to > endMs) return { ok: false, error: 'breakOutside' };
    timed.push({ from, to });
    breakStartTimes.set(item.id, resolved.time.toInstant().toString());
  }

  if (totalBreakMinutes > shiftDurationMinutes) return { ok: false, error: 'breakTotal' };
  timed.sort((a, b) => a.from - b.from);
  if (timed.some((item, index) => index > 0 && item.from < timed[index - 1].to))
    return { ok: false, error: 'breakOverlap' };
  if (
    rule.mode !== 'none' &&
    (!Number.isSafeInteger(rule.intervalMinutes) || rule.intervalMinutes <= 0)
  )
    return { ok: false, error: 'invalidRule' };

  const unpaidBreakMinutes = totalBreakMinutes - paidBreakMinutes;
  const creditedWorkMinutes = shiftDurationMinutes - unpaidBreakMinutes;
  const roundedWorkMinutes = roundMinutes(creditedWorkMinutes, rule);
  return {
    ok: true,
    value: {
      calculation: {
        shiftDurationMinutes,
        totalBreakMinutes,
        paidBreakMinutes,
        unpaidBreakMinutes,
        actualWorkMinutes: shiftDurationMinutes - totalBreakMinutes,
        creditedWorkMinutes,
        roundedWorkMinutes,
        roundingDifferenceMinutes: roundedWorkMinutes - creditedWorkMinutes,
      },
      startDateTime: start.time.toInstant().toString(),
      endDateTime: end.time.toInstant().toString(),
      breakStartTimes,
    },
  };
}
