import { ArrowUpRight, CalendarDays, Clock3, Pencil } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { formatDate, formatDuration } from '../domain/calendar';
import type { DurationFormat, JournalRecord } from '../domain/types';

export function EntryList({
  records,
  format,
  onEdit,
  onView,
}: {
  records: JournalRecord[];
  format: DurationFormat;
  onEdit: (id: string) => void;
  onView: (id: string) => void;
}) {
  const { t, i18n } = useTranslation();
  return (
    <ul className="entry-list">
      {records.map(({ entry, note }) => {
        const date = formatDate(entry.workDate, i18n.language, {
          day: 'numeric',
          month: 'short',
          weekday: 'short',
        });
        return (
          <li className="entry-row" key={entry.id}>
            <button
              type="button"
              className="entry-open"
              aria-label={`${t('entry.details')} · ${date} · ${entry.start.time}`}
              onClick={() => onView(entry.id)}
            >
              <span className="entry-date-icon">
                <CalendarDays size={18} aria-hidden="true" />
              </span>
              <span className="entry-info">
                <strong>{date}</strong>
                <span className="entry-meta">
                  <span>
                    {t('entry.timeRange', { start: entry.start.time, end: entry.end.time })}
                  </span>
                  {entry.start.date !== entry.end.date && (
                    <span>
                      {t('entry.overnightShort', {
                        date: formatDate(entry.end.date, i18n.language, {
                          day: 'numeric',
                          month: 'short',
                        }),
                      })}
                    </span>
                  )}
                  {entry.totalBreakMinutes > 0 && (
                    <span>
                      <Clock3 size={12} aria-hidden="true" />
                      {formatDuration(entry.totalBreakMinutes, format, i18n.language)} ·{' '}
                      {t('entry.breakTotal')}
                    </span>
                  )}
                </span>
                {note && (
                  <span className="note-preview">
                    {note.text.split(/\r?\n/u).find((line) => line.trim())}
                  </span>
                )}
              </span>
              <span className="entry-total">
                {formatDuration(
                  entry.roundedWorkMinutes,
                  entry.calculationPending ? 'hoursMinutes' : format,
                  i18n.language,
                )}
                {entry.calculationPending && (
                  <span className="sr-only"> {t('entry.provisional')}</span>
                )}
              </span>
            </button>
            <button
              className="icon-button"
              type="button"
              aria-label={`${t('action.edit')} · ${date} · ${entry.start.time}`}
              onClick={() => onEdit(entry.id)}
            >
              <Pencil size={17} />
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export function JournalLink({ href = '#/journal' }: { href?: string }) {
  const { t } = useTranslation();
  return (
    <a className="text-link" href={href}>
      {t('action.viewJournal')}
      <ArrowUpRight size={16} aria-hidden="true" />
    </a>
  );
}
