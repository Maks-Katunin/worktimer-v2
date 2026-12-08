import { useRef, useState, type FormEvent } from 'react';
import { LockKeyhole, Plus, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { addDays, dayOffset, formatDate, formatDuration, validDate } from '../../domain/calendar';
import { calculateShift } from '../../domain/calculation';
import type { BreakDraft, EntryDraft, EntryRecord, UserPreferences } from '../../domain/types';
import { Dialog } from '../../components/Dialog';
import { RevisionConflict } from '../../repositories/contracts';
import { EntryValidationError } from '../../services/workEntries';
import { workEntries } from '../../app/dependencies';
import { BreakEditor } from './BreakEditor';
import { TimeField } from './TimeField';

export function EntryEditor({
  initial,
  record,
  preferences,
  onClose,
  onSaved,
}: {
  initial: EntryDraft;
  record?: EntryRecord;
  preferences: UserPreferences;
  onClose: () => void;
  onSaved: (kind: 'saved' | 'deleted') => void;
}) {
  const { t, i18n } = useTranslation();
  const [draft, setDraft] = useState(initial);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const inProgress = useRef(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const rule = record?.entry.calculationRuleSnapshot ?? preferences.rule;
  const preview = calculateShift(draft, rule);
  const duration = (minutes: number) =>
    formatDuration(minutes, preferences.durationFormat, i18n.language);

  function changeDate(date: string) {
    setDraft((previous) => {
      const { start, end, breaks } = previous;
      if (!validDate(date) || !validDate(start.date))
        return { ...previous, start: { date, time: start.time } };
      const shiftDate = (value: string) =>
        validDate(value) ? addDays(date, dayOffset(start.date, value)) : value;
      return {
        ...previous,
        start: { date, time: start.time },
        end: { date: shiftDate(end.date), time: end.time },
        breaks: breaks.map((item) =>
          item.start
            ? { ...item, start: { date: shiftDate(item.start.date), time: item.start.time } }
            : item,
        ),
      };
    });
  }

  function updateBreaks(change: (previous: BreakDraft[]) => BreakDraft[]) {
    setDraft((previous) => ({ ...previous, breaks: change(previous.breaks) }));
  }

  function moveBreak(index: number, direction: -1 | 1) {
    updateBreaks((items) => {
      const next = [...items];
      const other = index + direction;
      [next[index], next[other]] = [next[other], next[index]];
      return next;
    });
  }

  async function persist(kind: 'saved' | 'deleted') {
    if (inProgress.current) return;
    inProgress.current = true;
    setBusy(true);
    setError('');
    try {
      if (kind === 'deleted' && record) await workEntries.archive(record);
      else await workEntries.save(draft, rule, record);
      onSaved(kind);
    } catch (failure) {
      setError(
        failure instanceof RevisionConflict
          ? 'conflict'
          : failure instanceof EntryValidationError
            ? failure.reason
            : kind === 'deleted'
              ? 'remove'
              : 'save',
      );
    } finally {
      inProgress.current = false;
      setBusy(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void persist('saved');
  }

  if (confirmDelete && record)
    return (
      <Dialog
        key="delete"
        title={t('journal.deleteTitle')}
        onClose={() => {
          setConfirmDelete(false);
          setError('');
        }}
        compact
        busy={busy}
      >
        <div className="dialog-body">
          <p>
            {t('journal.deleteBody', {
              date: formatDate(record.entry.workDate, i18n.language, { dateStyle: 'long' }),
            })}
          </p>
          {error && (
            <p className="error-text" role="alert">
              {t(`error.${error}`)}
            </p>
          )}
        </div>
        <div className="dialog-footer">
          <button
            type="button"
            className="button button--outline"
            disabled={busy}
            onClick={() => {
              setConfirmDelete(false);
              setError('');
            }}
          >
            {t('action.cancel')}
          </button>
          <button
            type="button"
            className="button button--danger"
            disabled={busy}
            onClick={() => void persist('deleted')}
          >
            {t(busy ? 'status.saving' : 'action.remove')}
          </button>
        </div>
      </Dialog>
    );

  return (
    <Dialog
      key="editor"
      title={t(record ? 'entry.editTitle' : 'entry.addTitle')}
      onClose={onClose}
      busy={busy}
    >
      <form className="dialog-form" noValidate onSubmit={submit}>
        <div className="dialog-body editor-body">
          <fieldset className="editor-fields" disabled={busy}>
            <div className="field-grid">
              <label>
                {t('entry.date')}
                <input
                  type="date"
                  autoFocus
                  value={draft.start.date}
                  onChange={(event) => changeDate(event.target.value)}
                />
              </label>
              <label>
                {t('entry.endDate')}
                <input
                  type="date"
                  value={draft.end.date}
                  onChange={(event) =>
                    setDraft({ ...draft, end: { date: event.target.value, time: draft.end.time } })
                  }
                />
              </label>
              <TimeField
                label={t('entry.start')}
                value={draft.start}
                timezone={draft.timezone}
                onChange={(start) => setDraft({ ...draft, start })}
              />
              <TimeField
                label={t('entry.end')}
                value={draft.end}
                timezone={draft.timezone}
                onChange={(end) => setDraft({ ...draft, end })}
              />
            </div>
            <div className="form-meta">
              <span>{t('entry.timeHint')}</span>
              <span>
                {t('entry.timezone')} · {draft.timezone}
              </span>
            </div>
            <section className="editor-section" aria-label={t('entry.breaks')}>
              <div className="section-heading">
                <h3>{t('entry.breaks')}</h3>
                <button
                  type="button"
                  className="button button--outline button--small"
                  onClick={() =>
                    updateBreaks((items) => [
                      ...items,
                      { id: crypto.randomUUID(), name: '', durationMinutes: 15, isPaid: false },
                    ])
                  }
                >
                  <Plus size={16} />
                  {t('entry.addBreak')}
                </button>
              </div>
              {!draft.breaks.length && <p className="muted">{t('entry.noBreaks')}</p>}
              {draft.breaks.map((item, index) => (
                <BreakEditor
                  key={item.id}
                  item={item}
                  index={index}
                  count={draft.breaks.length}
                  workDate={draft.start.date}
                  timezone={draft.timezone}
                  onChange={(updated) =>
                    updateBreaks((items) =>
                      items.map((value) => (value.id === item.id ? updated : value)),
                    )
                  }
                  move={(direction) => moveBreak(index, direction)}
                  remove={() =>
                    updateBreaks((items) => items.filter((value) => value.id !== item.id))
                  }
                />
              ))}
            </section>
            <label className="note-field">
              <span>
                {t('entry.note')} <span className="optional">{t('entry.optional')}</span>
              </span>
              <textarea
                rows={3}
                value={draft.note}
                placeholder={t('entry.notePlaceholder')}
                onChange={(event) => setDraft({ ...draft, note: event.target.value })}
              />
            </label>
            <p className="privacy-line">
              <LockKeyhole size={14} aria-hidden="true" />
              {t('entry.privacy')}
            </p>
          </fieldset>
          <div className="calculation-box">
            <div className="calculation-total">
              <span>{t('entry.calculated')}</span>
              <strong aria-live="polite">
                {preview.ok ? duration(preview.value.calculation.roundedWorkMinutes) : '—'}
              </strong>
            </div>
            {preview.ok && (
              <dl>
                <div>
                  <dt>{t('entry.shiftDuration')}</dt>
                  <dd>{duration(preview.value.calculation.shiftDurationMinutes)}</dd>
                </div>
                <div>
                  <dt>{t('entry.actual')}</dt>
                  <dd>{duration(preview.value.calculation.actualWorkMinutes)}</dd>
                </div>
                <div>
                  <dt>{t('entry.credited')}</dt>
                  <dd>{duration(preview.value.calculation.creditedWorkMinutes)}</dd>
                </div>
                <div>
                  <dt>{t('entry.adjustment')}</dt>
                  <dd>{duration(preview.value.calculation.roundingDifferenceMinutes)}</dd>
                </div>
              </dl>
            )}
          </div>
          {error && (
            <p className="error-text" role="alert">
              {t(`error.${error}`)}
            </p>
          )}
        </div>
        <div className="dialog-footer">
          {record && (
            <button
              type="button"
              className="button button--quiet delete-button"
              disabled={busy}
              onClick={() => {
                setConfirmDelete(true);
                setError('');
              }}
            >
              <Trash2 size={17} />
              {t('action.remove')}
            </button>
          )}
          <button
            type="button"
            className="button button--outline"
            disabled={busy}
            onClick={onClose}
          >
            {t('action.cancel')}
          </button>
          <button type="submit" className="button button--primary" disabled={busy}>
            {t(busy ? 'status.saving' : 'action.save')}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
