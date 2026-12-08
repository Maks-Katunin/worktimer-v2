import { ArrowUpRight, CalendarDays, Clock3, Pencil } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { formatDate, formatDuration } from '../domain/calendar';
import type { DurationFormat, JournalRecord } from '../domain/types';

export function EntryList({
  records,
  format,
  onEdit,
}: {
  records: JournalRecord[];
  format: DurationFormat;
  onEdit: (id: string) => void;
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
            <div className="entry-date-icon">
              <CalendarDays size={18} aria-hidden="true" />
            </div>
            <div className="entry-info">
              <strong>{date}</strong>
              <div className="entry-meta">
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
                    {t('entry.minutes', { count: entry.totalBreakMinutes })} ·{' '}
                    {t('entry.breakTotal')}
                  </span>
                )}
              </div>
              {note && (
                <p className="note-preview">
                  {note.text.split(/\r?\n/u).find((line) => line.trim())}
                </p>
              )}
            </div>
            <div className="entry-total">
              {formatDuration(entry.roundedWorkMinutes, format, i18n.language)}
            </div>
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

export function JournalLink() {
  const { t } = useTranslation();
  return (
    <a className="text-link" href="#/journal">
      {t('action.viewJournal')}
      <ArrowUpRight size={16} aria-hidden="true" />
    </a>
  );
}
