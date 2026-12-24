import { useTranslation } from 'react-i18next';
import { Dialog } from '../../components/Dialog';
import { formatDate, formatDuration } from '../../domain/calendar';
import type { DurationFormat, EntryRecord, LocalTime } from '../../domain/types';

export function EntryDetails({
  record,
  format,
  onClose,
}: {
  record: EntryRecord;
  format: DurationFormat;
  onClose: () => void;
}) {
  const { t, i18n } = useTranslation();
  const { entry, breaks, note } = record;
  const date = (value: string) => formatDate(value, i18n.language, { dateStyle: 'long' });
  const duration = (minutes: number) =>
    formatDuration(minutes, entry.calculationPending ? 'hoursMinutes' : format, i18n.language);
  const clock = (value: LocalTime) =>
    value.date !== entry.workDate ? `${date(value.date)} · ${value.time}` : value.time;
  return (
    <Dialog title={t('entry.details')} onClose={onClose} compact dismissOnBackdrop>
      <div className="dialog-body details-body">
        {entry.calculationPending && <p>{t('entry.provisional')}</p>}
        <dl className="details-metrics">
          <div>
            <dt>{t('entry.date')}</dt>
            <dd>{date(entry.workDate)}</dd>
          </div>
          <div>
            <dt>{t('entry.start')}</dt>
            <dd>{clock(entry.start)}</dd>
          </div>
          <div>
            <dt>{t('entry.end')}</dt>
            <dd>{clock(entry.end)}</dd>
          </div>
          <div>
            <dt>{t('entry.shiftDuration')}</dt>
            <dd>{duration(entry.shiftDurationMinutes)}</dd>
          </div>
          <div>
            <dt>{t('entry.breaks')}</dt>
            <dd>
              {new Intl.NumberFormat(i18n.language).format(breaks.length)} ·{' '}
              {duration(entry.totalBreakMinutes)}
            </dd>
          </div>
          <div>
            <dt>{t('entry.actual')}</dt>
            <dd>{duration(entry.actualWorkMinutes)}</dd>
          </div>
          <div className="details-total">
            <dt>{t('entry.calculated')}</dt>
            <dd>{duration(entry.roundedWorkMinutes)}</dd>
          </div>
        </dl>
        {breaks.length > 0 && (
          <ul className="details-breaks" aria-label={t('entry.breaks')}>
            {breaks.map((item, index) => (
              <li key={item.id}>
                <span>
                  {item.name || t('entry.breakNumber', { number: index + 1 })}
                  {item.start && ` · ${clock(item.start)}`}
                </span>
                <span>{duration(item.durationMinutes)}</span>
              </li>
            ))}
          </ul>
        )}
        {note && (
          <section className="details-note">
            <h3>{t('entry.note')}</h3>
            <p>{note.text}</p>
          </section>
        )}
      </div>
    </Dialog>
  );
}
