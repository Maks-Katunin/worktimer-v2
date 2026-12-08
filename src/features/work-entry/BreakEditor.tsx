import { ArrowDown, ArrowUp, Minus, Plus, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { BreakDraft } from '../../domain/types';
import { TimeField } from './TimeField';

export function BreakEditor({
  item,
  index,
  count,
  workDate,
  timezone,
  onChange,
  move,
  remove,
}: {
  item: BreakDraft;
  index: number;
  count: number;
  workDate: string;
  timezone: string;
  onChange: (item: BreakDraft) => void;
  move: (direction: -1 | 1) => void;
  remove: () => void;
}) {
  const { t } = useTranslation();
  const number = index + 1;
  const start = item.start ?? { date: workDate, time: '' };
  return (
    <fieldset className="break-card">
      <legend>{t('entry.breakNumber', { number })}</legend>
      <div className="break-toolbar">
        <div className="break-move">
          <button
            type="button"
            className="icon-button"
            disabled={index === 0}
            onClick={() => move(-1)}
            aria-label={t('entry.moveUp', { number })}
          >
            <ArrowUp size={15} />
          </button>
          <button
            type="button"
            className="icon-button"
            disabled={index === count - 1}
            onClick={() => move(1)}
            aria-label={t('entry.moveDown', { number })}
          >
            <ArrowDown size={15} />
          </button>
        </div>
        <button
          type="button"
          className="icon-button"
          onClick={remove}
          aria-label={t('entry.removeBreak', { number })}
        >
          <X size={17} />
        </button>
      </div>
      <div className="field-grid">
        <label>
          {t('entry.name')}
          <input
            type="text"
            value={item.name}
            onChange={(event) => onChange({ ...item, name: event.target.value })}
          />
        </label>
        <div className="time-field">
          <span>{t('entry.duration')}</span>
          <div className="stepper duration-stepper">
            <button
              type="button"
              aria-label={t('entry.lessBreak')}
              disabled={item.durationMinutes === 0}
              onClick={() => onChange({ ...item, durationMinutes: item.durationMinutes - 15 })}
            >
              <Minus size={16} />
            </button>
            <output aria-label={t('entry.duration')}>
              {t('entry.minutes', { count: item.durationMinutes })}
            </output>
            <button
              type="button"
              aria-label={t('entry.moreBreak')}
              onClick={() => onChange({ ...item, durationMinutes: item.durationMinutes + 15 })}
            >
              <Plus size={16} />
            </button>
          </div>
        </div>
        <TimeField
          label={t('entry.breakStart')}
          value={start}
          timezone={timezone}
          onChange={(value) => onChange({ ...item, start: value.time ? value : undefined })}
        />
        {item.start && (
          <label>
            {t('entry.breakDate')}
            <input
              type="date"
              value={start.date}
              onChange={(event) =>
                onChange({ ...item, start: { date: event.target.value, time: start.time } })
              }
            />
          </label>
        )}
      </div>
      <label className="checkbox">
        <input
          type="checkbox"
          checked={item.isPaid}
          onChange={(event) => onChange({ ...item, isPaid: event.target.checked })}
        />
        {t('entry.paid')}
      </label>
    </fieldset>
  );
}
