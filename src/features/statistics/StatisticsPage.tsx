import type { CalendarSelection } from '../../app/App';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useRecords } from '../../app/useRecords';
import { formatDate, formatDuration } from '../../domain/calendar';
import { calculateStatistics, dailyMinutes } from '../../domain/statistics';
import type { UserPreferences } from '../../domain/types';
import { PeriodPicker, usePeriod } from '../../components/PeriodPicker';
import { Feedback } from '../../components/Feedback';
import { Summary } from '../../components/Summary';
import { Pagination } from '../../components/Pagination';

const pageSize = 12;

export function StatisticsPage({
  preferences,
  today,
  revision,
  calendar,
}: {
  preferences: UserPreferences;
  today: string;
  revision: number;
  calendar?: CalendarSelection;
}) {
  const { t, i18n } = useTranslation();
  const [pagination, setPagination] = useState({ key: '', page: 1 });
  const period = usePeriod(
    today,
    preferences.weekStart,
    calendar?.period ?? 'month',
    calendar?.anchor,
  );
  const { result, retry } = useRecords(period.range, revision, period.valid);
  const entries = useMemo(
    () => (result?.state === 'ready' ? result.records.map(({ entry }) => entry) : []),
    [result],
  );
  const totals = useMemo(
    () => [...dailyMinutes(entries)].sort(([a], [b]) => b.localeCompare(a)),
    [entries],
  );
  const key = JSON.stringify(period.range ?? null);
  const pages = Math.max(1, Math.ceil(totals.length / pageSize));
  const page = pagination.key === key ? Math.min(pagination.page, pages) : 1;
  const maximum = useMemo(
    () => totals.reduce((max, [, minutes]) => Math.max(max, minutes), 1),
    [totals],
  );

  return (
    <>
      <section className="welcome">
        <div>
          <h1>{t('statistics.title')}</h1>
        </div>
      </section>
      <PeriodPicker value={period} />
      {period.valid &&
        (result?.state === 'ready' ? (
          <>
            <section className="panel statistics-summary" aria-labelledby="statistics-summary">
              <h2 id="statistics-summary">{t('statistics.summary')}</h2>
              <Summary stats={calculateStatistics(entries)} format={preferences.durationFormat} />
            </section>
            <section className="panel statistics-days" aria-labelledby="recorded-days">
              <h2 id="recorded-days">{t('statistics.recorded')}</h2>
              {totals.length ? (
                <ul className="daily-chart">
                  {totals.slice((page - 1) * pageSize, page * pageSize).map(([date, minutes]) => (
                    <li key={date}>
                      <span>
                        {formatDate(date, i18n.language, {
                          day: 'numeric',
                          month: 'short',
                          year: 'numeric',
                          weekday: 'short',
                        })}
                      </span>
                      <span className="daily-track" aria-hidden="true">
                        <span style={{ inlineSize: `${(minutes / maximum) * 100}%` }} />
                      </span>
                      <strong>
                        {formatDuration(minutes, preferences.durationFormat, i18n.language)}
                      </strong>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted">{t('statistics.noData')}</p>
              )}
              <Pagination
                page={page}
                pages={pages}
                onChange={(next) => setPagination({ key, page: next })}
              />
            </section>
          </>
        ) : (
          <Feedback state={result?.state === 'error' ? 'error' : 'loading'} retry={retry} />
        ))}
    </>
  );
}
