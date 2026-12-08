import { CalendarDays, Clock3, Layers, TrendingUp } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { formatDuration } from '../domain/calendar';
import type { Statistics } from '../domain/statistics';
import type { DurationFormat } from '../domain/types';

export function Summary({ stats, format }: { stats: Statistics; format: DurationFormat }) {
  const { t, i18n } = useTranslation();
  const number = new Intl.NumberFormat(i18n.language);
  const hours = (minutes: number) => formatDuration(minutes, format, i18n.language);
  const items = [
    { key: 'total', value: hours(stats.totalMinutes), icon: Clock3, duration: true },
    { key: 'days', value: number.format(stats.workDays), icon: CalendarDays },
    { key: 'shifts', value: number.format(stats.shifts), icon: Layers },
    { key: 'average', value: hours(stats.averageMinutes), icon: TrendingUp, duration: true },
  ];
  return (
    <dl className="summary-grid" aria-label={t('statistics.summaryLabel')}>
      {items.map(({ key, value, icon: Icon, duration }) => (
        <div className="metric" key={key}>
          <dt>
            <Icon size={17} aria-hidden="true" />
            <span>{t(`statistics.${key}`)}</span>
          </dt>
          <dd>
            {value}
            {duration && (
              <span className="sr-only">
                {' '}
                {t(format === 'decimal' ? 'statistics.hours' : 'statistics.hoursMinutes')}
              </span>
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}
