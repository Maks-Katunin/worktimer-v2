import { useEffect, useState } from 'react';
import { PERSONAL, type JournalRecord } from '../domain/types';
import { createContext, useContext } from 'react';
import type { DateRange } from '../domain/calendar';
import { useWorkspace } from './dependencies';

export const SyncFocus = createContext<((range: DateRange) => void) | undefined>(undefined);

type Load =
  { key: string; state: 'ready'; records: JournalRecord[] } | { key: string; state: 'error' };

export function useRecords(
  range: DateRange | undefined,
  revision: number,
  enabled = true,
  limit?: number,
) {
  const { entries } = useWorkspace();
  const focus = useContext(SyncFocus);
  const [result, setResult] = useState<Load>();
  const [retryCount, setRetryCount] = useState(0);
  const from = range?.from;
  const to = range?.to;
  const key = JSON.stringify([from, to, revision, retryCount, limit]);
  useEffect(() => {
    if (enabled && from && to) focus?.({ from, to });
  }, [focus, from, to, enabled]);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    entries.list(PERSONAL, from && to ? { from, to } : undefined, limit).then(
      (records) => {
        if (active) setResult({ key, state: 'ready', records });
      },
      () => {
        if (active) setResult({ key, state: 'error' });
      },
    );
    return () => {
      active = false;
    };
  }, [entries, key, from, to, enabled, limit]);
  const retry = () => setRetryCount((count) => count + 1);
  return { result: enabled && result?.key === key ? result : undefined, retry };
}
