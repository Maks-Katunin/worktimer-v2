import { useState } from 'react';
import { ArrowUpRight, CalendarDays, ClipboardList, Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  addDays,
  formatDate,
  formatDuration,
  formatRange,
  periodRange,
  type DateRange,
} from '../../domain/calendar';
import { calculateStatistics, dailyMinutes } from '../../domain/statistics';
import type { UserPreferences, WorkEntry } from '../../domain/types';
import { useRecords } from '../../app/useRecords';
import { EntryList, JournalLink } from '../../components/EntryList';
import { Feedback } from '../../components/Feedback';
import { Summary } from '../../components/Summary';

type HomePeriod = 'week' | 'month' | 'year';

function WeekChart({
  range,
  today,
  items,
  format,
}: {
  range: DateRange;
  today: string;
  items: WorkEntry[];
  format: UserPreferences['durationFormat'];
}) {
  const { t, i18n } = useTranslation();
  const daily = dailyMinutes(items);
  const maximum = Math.max(1, ...daily.values());
  return (
    <>
      <ol className="week-chart">
        {Array.from({ length: 7 }, (_, index) => {
          const date = addDays(range.from, index);
          const minutes = daily.get(date) ?? 0;
          const value = formatDuration(minutes, format, i18n.language);
          return (
            <li key={date} className={date === today ? 'today' : undefined} title={value}>
              <div aria-hidden="true" className="bar-track">
                <div
                  className="bar-value"
                  style={{ blockSize: minutes ? `${(minutes / maximum) * 100}%` : '3px' }}
                />
              </div>
              <span className="day-code" aria-hidden="true">
                {formatDate(date, i18n.language, { weekday: 'short' })}
              </span>
              <span className="sr-only">
                {formatDate(date, i18n.language, {
                  weekday: 'long',
                  day: 'numeric',
                  month: 'long',
                })}{' '}
                · {value}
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
  today,
  revision,
  onAdd,
  onEdit,
  onView,
}: {
  preferences: UserPreferences;
  today: string;
  revision: number;
  onAdd?: () => void;
  onEdit: (id: string) => void;
  onView: (id: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const [period, setPeriod] = useState<HomePeriod>('week');
  const todayRange = { from: today, to: today };
  const weekRange = periodRange('week', today, preferences.weekStart, todayRange)!;
  const range = periodRange(period, today, preferences.weekStart, todayRange)!;
  const summary = useRecords(range, revision);
  const recent = useRecords(undefined, revision, true, 4);
  const week = useRecords(weekRange, revision, period !== 'week');
  const weekLoad = period === 'week' ? summary : week;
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
          <label className="overview-period">
            <span className="sr-only">{t('period.title')}</span>
            <select
              value={period}
              onChange={(event) => setPeriod(event.target.value as HomePeriod)}
            >
              {(['week', 'month', 'year'] as const).map((item) => (
                <option key={item} value={item}>
                  {t(`home.${item}`)}
                </option>
              ))}
            </select>
          </label>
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
            <JournalLink />
          </div>
          {recent.result?.state === 'ready' ? (
            recent.result.records.length ? (
              <EntryList
                records={recent.result.records}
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
                <p>{t('home.emptyBody')}</p>
              </div>
            )
          ) : (
            <Feedback
              state={recent.result?.state === 'error' ? 'error' : 'loading'}
              retry={recent.retry}
            />
          )}
        </section>
        <section className="panel chart-panel" aria-labelledby="chart-heading">
          <h2 id="chart-heading">
            <a className="chart-link" href={`#/statistics?week=${weekRange.from}`}>
              {t('home.pattern')}
              <ArrowUpRight size={18} aria-hidden="true" />
            </a>
          </h2>
          <p className="muted chart-range">{formatRange(weekRange, i18n.language)}</p>
          {weekLoad.result?.state === 'ready' ? (
            <WeekChart
              range={weekRange}
              today={today}
              items={weekLoad.result.records.map(({ entry }) => entry)}
              format={preferences.durationFormat}
            />
          ) : (
            <Feedback
              state={weekLoad.result?.state === 'error' ? 'error' : 'loading'}
              retry={weekLoad.retry}
            />
          )}
        </section>
      </div>
    </>
  );
}
