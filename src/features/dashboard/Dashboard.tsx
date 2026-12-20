import { useState } from 'react';
import {
  ArrowUpRight,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Plus,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  formatDate,
  formatDuration,
  formatRange,
  calendarRange,
  chartPeriods,
  movePeriod,
  type CalendarPeriod,
  type DateRange,
} from '../../domain/calendar';
import { calculateStatistics, dailyMinutes } from '../../domain/statistics';
import type { UserPreferences, WeekStart, WorkEntry } from '../../domain/types';
import { useRecords } from '../../app/useRecords';
import { EntryList, JournalLink } from '../../components/EntryList';
import { Feedback } from '../../components/Feedback';
import { Summary } from '../../components/Summary';

import type { CalendarSelection } from '../../app/App';

function PeriodChart({
  range,
  period,
  weekStart,
  today,
  items,
  format,
}: {
  range: DateRange;
  period: CalendarPeriod;
  weekStart: WeekStart;
  today: string;
  items: WorkEntry[];
  format: UserPreferences['durationFormat'];
}) {
  const { t, i18n } = useTranslation();
  const values = [...dailyMinutes(items)];
  const buckets = chartPeriods(period, range, weekStart).map((bucket) => {
    const minutes = values.reduce(
      (total, [day, duration]) =>
        day >= bucket.from && day <= bucket.to ? total + duration : total,
      0,
    );
    return { ...bucket, minutes };
  });
  const maximum = Math.max(1, ...buckets.map(({ minutes }) => minutes));
  return (
    <>
      <ol className={`week-chart week-chart--${period}`}>
        {buckets.map(({ from, to, minutes }) => {
          const label =
            period === 'week'
              ? formatDate(from, i18n.language, { weekday: 'short' })
              : period === 'year'
                ? formatDate(from, i18n.language, { month: 'short' })
                : formatDate(from, i18n.language, { day: 'numeric' });
          const value = formatDuration(minutes, format, i18n.language);
          return (
            <li
              key={from}
              className={from <= today && today <= to ? 'today' : undefined}
              title={`${formatRange({ from, to }, i18n.language)} · ${value}`}
            >
              <div aria-hidden="true" className="bar-track">
                <div
                  className="bar-value"
                  style={{ blockSize: minutes ? `${(minutes / maximum) * 100}%` : '3px' }}
                />
              </div>
              <span className="day-code" aria-hidden="true">
                {label}
              </span>
              <span className="sr-only">
                {formatRange({ from, to }, i18n.language)} · {value}
              </span>
            </li>
          );
        })}
      </ol>
      {!items.length && <p className="muted chart-empty">{t('home.patternEmpty')}</p>}
    </>
  );
}

export function Dashboard({
  preferences,
  calendar,
  today,
  revision,
  onAdd,
  onEdit,
  onView,
}: {
  preferences: UserPreferences;
  calendar?: CalendarSelection;
  today: string;
  revision: number;
  onAdd?: () => void;
  onEdit: (id: string) => void;
  onView: (id: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const [period, setPeriod] = useState<CalendarPeriod>(calendar?.period ?? 'week');
  const [selectedDate, setSelectedDate] = useState(calendar?.anchor);
  const anchor = selectedDate ?? today;
  const range = calendarRange(period, anchor, preferences.weekStart);
  const current = calendarRange(period, today, preferences.weekStart);
  const summary = useRecords(range, revision);
  const ready = summary.result?.state === 'ready' ? summary.result.records : undefined;
  const routeQuery = new URLSearchParams({ period, date: anchor });

  function select(nextPeriod: CalendarPeriod, date?: string) {
    const selected = date && date < today ? date : undefined;
    setPeriod(nextPeriod);
    setSelectedDate(selected);
    const query = new URLSearchParams({ period: nextPeriod, date: selected ?? today });
    window.history.replaceState(null, '', `#/?${query}`);
  }

  function move(direction: -1 | 1) {
    const next = movePeriod(period, anchor, direction, range).anchor;
    select(period, direction === 1 && next >= current.from ? undefined : next);
  }
  const stats =
    summary.result?.state === 'ready'
      ? calculateStatistics(summary.result.records.map(({ entry }) => entry))
      : undefined;
  return (
    <>
      <section className="welcome">
        <div>
          <h1>{t('home.title')}</h1>
        </div>
        {onAdd && (
          <button type="button" className="button button--primary welcome-action" onClick={onAdd}>
            <Plus size={20} />
            {t('action.add')}
          </button>
        )}
      </section>
      <section className="overview-panel" aria-labelledby="work-time-heading">
        <div className="overview-head">
          <div>
            <h2 id="work-time-heading">{t('home.summary')}</h2>
            <p>
              <CalendarDays size={16} aria-hidden="true" />
              {formatRange(range, i18n.language)}
            </p>
          </div>
          <div className="overview-controls">
            <div className="period-navigation">
              <button
                type="button"
                className="icon-button"
                aria-label={t('period.previous')}
                disabled={range.from <= '0001-01-07'}
                onClick={() => move(-1)}
              >
                <ChevronLeft size={20} />
              </button>
              <button
                type="button"
                className="icon-button"
                aria-label={t('period.next')}
                disabled={range.from >= current.from}
                onClick={() => move(1)}
              >
                <ChevronRight size={20} />
              </button>
            </div>
            <label className="overview-period">
              <span className="sr-only">{t('period.title')}</span>
              <select
                value={period}
                onChange={(event) => select(event.target.value as CalendarPeriod, selectedDate)}
              >
                {(['week', 'month', 'year'] as const).map((item) => (
                  <option key={item} value={item}>
                    {t(`period.${item}`)}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
        {stats ? (
          <Summary stats={stats} format={preferences.durationFormat} />
        ) : (
          <Feedback
            state={summary.result?.state === 'error' ? 'error' : 'loading'}
            retry={summary.retry}
          />
        )}
      </section>
      <div className="dashboard-columns">
        <section className="panel recent-panel" aria-labelledby="recent-heading">
          <div className="section-heading">
            <h2 id="recent-heading">{t('home.recent')}</h2>
            <JournalLink href={`#/journal?${routeQuery}`} />
          </div>
          {ready ? (
            ready.length ? (
              <EntryList
                records={ready.slice(0, 4)}
                format={preferences.durationFormat}
                onEdit={onEdit}
                onView={onView}
              />
            ) : (
              <div className="empty-state">
                <span className="empty-icon">
                  <ClipboardList size={24} aria-hidden="true" />
                </span>
                <h3>{t('home.emptyTitle')}</h3>
              </div>
            )
          ) : (
            <Feedback
              state={summary.result?.state === 'error' ? 'error' : 'loading'}
              retry={summary.retry}
            />
          )}
        </section>
        <section className="panel chart-panel" aria-labelledby="chart-heading">
          <h2 id="chart-heading">
            <a className="chart-link" href={`#/statistics?${routeQuery}`}>
              {t('home.pattern')}
              <ArrowUpRight size={18} aria-hidden="true" />
            </a>
          </h2>
          <p className="muted chart-range">{formatRange(range, i18n.language)}</p>
          {ready ? (
            <PeriodChart
              range={range}
              period={period}
              weekStart={preferences.weekStart}
              today={today}
              items={ready.map(({ entry }) => entry)}
              format={preferences.durationFormat}
            />
          ) : (
            <Feedback
              state={summary.result?.state === 'error' ? 'error' : 'loading'}
              retry={summary.retry}
            />
          )}
        </section>
      </div>
    </>
  );
}
