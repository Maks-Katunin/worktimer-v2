import { useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  formatRange,
  movePeriod,
  periodRange,
  validRange,
  type DateRange,
  type Period,
} from '../domain/calendar';
import type { WeekStart } from '../domain/types';

const periods: Period[] = ['day', 'week', 'month', 'year', 'custom', 'all'];

export function usePeriod(
  today: string,
  weekStart: WeekStart,
  initial: Period,
  initialAnchor = today,
) {
  const [period, setPeriod] = useState<Period>(initial);
  const [anchor, setAnchor] = useState(initialAnchor);
  const [custom, setCustom] = useState<DateRange>({ from: today, to: today });
  const range = periodRange(period, anchor, weekStart, custom);
  const valid = !range || validRange(range);
  const currentPeriod = period === 'all' || period === 'custom' ? 'month' : period;
  const currentRange = periodRange(currentPeriod, today, weekStart, custom);
  const isCurrent =
    period === currentPeriod &&
    range?.from === currentRange?.from &&
    range?.to === currentRange?.to;
  function move(direction: -1 | 1) {
    const next = movePeriod(period, anchor, direction, custom);
    setAnchor(next.anchor);
    setCustom(next.custom);
  }
  function goToCurrent() {
    setPeriod(currentPeriod);
    setAnchor(today);
  }
  return { period, setPeriod, range, valid, custom, setCustom, move, isCurrent, goToCurrent };
}

export function PeriodPicker({ value }: { value: ReturnType<typeof usePeriod> }) {
  const { t, i18n } = useTranslation();
  const { period, setPeriod, range, valid, custom, setCustom, move, isCurrent, goToCurrent } =
    value;
  return (
    <section className="panel period-panel" aria-label={t('period.title')}>
      <div className="period-line">
        <label className="period-select">
          <CalendarDays size={17} aria-hidden="true" />
          <span className="sr-only">{t('period.title')}</span>
          <select value={period} onChange={(event) => setPeriod(event.target.value as Period)}>
            {periods.map((option) => (
              <option key={option} value={option}>
                {t(`period.${option}`)}
              </option>
            ))}
          </select>
        </label>
        <div className="period-navigation">
          <button
            type="button"
            className="icon-button"
            aria-label={t('period.previous')}
            disabled={!range || !valid}
            onClick={() => move(-1)}
          >
            <ChevronLeft size={20} />
          </button>
          <span aria-live="polite">
            {range && valid ? formatRange(range, i18n.language) : !range ? t('period.all') : '—'}
          </span>
          <button
            type="button"
            className="icon-button"
            aria-label={t('period.next')}
            disabled={!range || !valid}
            onClick={() => move(1)}
          >
            <ChevronRight size={20} />
          </button>
        </div>
        <button
          type="button"
          className="button button--small button--outline"
          disabled={isCurrent}
          onClick={goToCurrent}
        >
          {t('period.current')}
        </button>
      </div>
      {period === 'custom' && (
        <div className="field-grid custom-dates">
          <label>
            {t('period.from')}
            <input
              type="date"
              value={custom.from}
              onChange={(event) => setCustom({ ...custom, from: event.target.value })}
            />
          </label>
          <label>
            {t('period.to')}
            <input
              type="date"
              value={custom.to}
              onChange={(event) => setCustom({ ...custom, to: event.target.value })}
            />
          </label>
        </div>
      )}
      {!valid && (
        <p className="error-text" role="alert">
          {t('period.invalid')}
        </p>
      )}
    </section>
  );
}
