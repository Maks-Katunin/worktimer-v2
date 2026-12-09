import { useId, type ChangeEvent } from 'react';
import { Minus, Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  formatTimeInput,
  resolveTime,
  stepTime,
  validDate,
  validTime,
} from '../../domain/calendar';
import type { LocalTime, Occurrence } from '../../domain/types';

export function TimeField({
  label,
  value,
  timezone,
  onChange,
}: {
  label: string;
  value: LocalTime;
  timezone: string;
  onChange: (value: LocalTime) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const canStep = validTime(value.time) && validDate(value.date);
  const ambiguous = resolveTime(value, timezone).status === 'ambiguous';
  function changeTime(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const raw = input.value;
    const time = formatTimeInput(raw);
    if (time !== raw) {
      const before = raw.slice(0, input.selectionStart ?? raw.length);
      const digitsBefore = before.replace(/[^0-9]/g, '').length;
      const separator = time.indexOf(':');
      const afterSeparator =
        separator !== -1 &&
        (digitsBefore > separator || (digitsBefore === separator && before.includes(':')));
      const caret = Math.min(time.length, digitsBefore + Number(afterSeparator));
      input.value = time;
      input.setSelectionRange(caret, caret);
    }
    onChange({ date: value.date, time });
  }
  return (
    <div className="time-field">
      <label htmlFor={id}>{label}</label>
      <div className="stepper">
        <button
          type="button"
          disabled={!canStep}
          aria-label={`${label} · ${t('entry.earlier')}`}
          onClick={() => onChange(stepTime(value, -1))}
        >
          <Minus size={16} />
        </button>
        <input
          id={id}
          type="text"
          autoComplete="off"
          inputMode="numeric"
          placeholder={t('entry.timePlaceholder')}
          value={value.time}
          onChange={changeTime}
        />
        <button
          type="button"
          disabled={!canStep}
          aria-label={`${label} · ${t('entry.later')}`}
          onClick={() => onChange(stepTime(value, 1))}
        >
          <Plus size={16} />
        </button>
      </div>
      {ambiguous && (
        <label className="occurrence-field">
          <span>{t('entry.occurrence')}</span>
          <select
            value={value.occurrence ?? 'earlier'}
            onChange={(event) =>
              onChange({ ...value, occurrence: event.target.value as Occurrence })
            }
          >
            <option value="earlier">{t('entry.firstOccurrence')}</option>
            <option value="later">{t('entry.secondOccurrence')}</option>
          </select>
        </label>
      )}
    </div>
  );
}
