import { useRef, useState, type FormEvent } from 'react';
import { CalendarDays, LockKeyhole, Plus, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  addDays,
  dayOffset,
  formatDate,
  formatDuration,
  inferEndDate,
  validDate,
} from '../../domain/calendar';
import type {
  BreakDraft,
  EntryDraft,
  EntryRecord,
  LocalTime,
  UserPreferences,
} from '../../domain/types';
import { Dialog } from '../../components/Dialog';
import { RevisionConflict } from '../../repositories/contracts';
import { EntryValidationError, previewEntry, PROVISIONAL_RULE } from '../../services/workEntries';
import { useWorkspace } from '../../app/dependencies';
import { BreakEditor } from './BreakEditor';
import { TimeField } from './TimeField';

function editableValues(draft: EntryDraft) {
  const timeValues = (time?: LocalTime) =>
    time && [time.date, time.time, time.occurrence ?? 'earlier'];
  return [
    timeValues(draft.start),
    timeValues(draft.end),
    draft.note,
    draft.breaks.map(({ id, name, start, durationMinutes }) => [
      id,
      name,
      timeValues(start),
      durationMinutes,
    ]),
  ];
}

export function EntryEditor({
  initial,
  record,
  preferences,
  settingsReady,
  onClose,
  onSaved,
}: {
  initial: EntryDraft;
  record?: EntryRecord;
  preferences: UserPreferences;
  settingsReady: boolean;
  onClose: () => void;
  onSaved: (kind: 'saved' | 'deleted') => void;
}) {
  const { t, i18n } = useTranslation();
  const { workEntries } = useWorkspace();
  const [draft, setDraft] = useState(initial);
  const [manualEndDate, setManualEndDate] = useState(
    () => initial.end.date !== inferEndDate(initial.start, initial.end.time),
  );
  const [confirmRecalculation, setConfirmRecalculation] = useState(false);
  const lastWorkDate = useRef(initial.start.date);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const inProgress = useRef(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const provisional = !settingsReady && (!record || record.entry.calculationPending);
  const rule =
    record && !record.entry.calculationPending
      ? record.entry.calculationRuleSnapshot
      : provisional
        ? PROVISIONAL_RULE
        : preferences.rule;
  const preview = previewEntry(draft, rule, record);
  const needsRecalculation =
    record?.entry.calculationVersion === 1 && preview.ok && preview.value.calculationVersion === 2;
  const automaticOvernight = !manualEndDate && draft.end.date !== draft.start.date;
  const duration = (minutes: number) =>
    formatDuration(
      minutes,
      provisional ? 'hoursMinutes' : preferences.durationFormat,
      i18n.language,
    );

  function changeStart(start: LocalTime) {
    setConfirmRecalculation(false);
    const previousDate = lastWorkDate.current;
    const moveDates = validDate(start.date) && start.date !== previousDate;
    if (moveDates) lastWorkDate.current = start.date;

    setDraft((previous) => {
      const moveDate = (time: LocalTime): LocalTime =>
        moveDates && validDate(time.date)
          ? { date: addDays(start.date, dayOffset(previousDate, time.date)), time: time.time }
          : time;
      const end = moveDate(previous.end);
      return {
        ...previous,
        start,
        end: manualEndDate ? end : { ...end, date: inferEndDate(start, end.time) },
        breaks: moveDates
          ? previous.breaks.map((item) =>
              item.start ? { ...item, start: moveDate(item.start) } : item,
            )
          : previous.breaks,
      };
    });
  }

  function changeEnd(end: LocalTime) {
    setConfirmRecalculation(false);
    setDraft((previous) => ({
      ...previous,
      end: manualEndDate ? end : { ...end, date: inferEndDate(previous.start, end.time) },
    }));
  }

  function toggleEndDate() {
    if (manualEndDate)
      setDraft((previous) => ({
        ...previous,
        end: { date: inferEndDate(previous.start, previous.end.time), time: previous.end.time },
      }));
    setConfirmRecalculation(false);
    setManualEndDate(!manualEndDate);
  }

  function updateBreaks(change: (previous: BreakDraft[]) => BreakDraft[]) {
    setConfirmRecalculation(false);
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
      else await workEntries.save(draft, rule, record, confirmRecalculation);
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

  function requestClose() {
    if (JSON.stringify(editableValues(draft)) !== JSON.stringify(editableValues(initial))) {
      setConfirmDiscard(true);
    } else {
      onClose();
    }
  }

  if (confirmDiscard)
    return (
      <Dialog
        key="discard"
        title={t('entry.discardTitle')}
        onClose={() => setConfirmDiscard(false)}
        compact
      >
        <div className="dialog-body">
          <p>{t('entry.discardBody')}</p>
        </div>
        <div className="dialog-footer">
          <button
            type="button"
            className="button button--outline"
            onClick={() => setConfirmDiscard(false)}
          >
            {t('entry.keepEditing')}
          </button>
          <button type="button" className="button button--danger" onClick={onClose}>
            {t('entry.discardChanges')}
          </button>
        </div>
      </Dialog>
    );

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
      onClose={requestClose}
      busy={busy}
    >
      <form className="dialog-form" noValidate onSubmit={submit}>
        <div className="dialog-body editor-body">
          <fieldset className="editor-fields" disabled={busy}>
            <div className="field-grid">
              <label className="full-field">
                {t('entry.date')}
                <input
                  type="date"
                  autoFocus
                  value={draft.start.date}
                  onChange={(event) =>
                    changeStart({ date: event.target.value, time: draft.start.time })
                  }
                />
              </label>
              <TimeField
                label={t('entry.start')}
                value={draft.start}
                timezone={draft.timezone}
                onChange={changeStart}
              />
              <TimeField
                label={t('entry.end')}
                value={draft.end}
                timezone={draft.timezone}
                onChange={changeEnd}
              />
              <div className="end-date-control full-field">
                {automaticOvernight && (
                  <p className="muted" role="status">
                    {t('entry.nextDay')}
                  </p>
                )}
                <button
                  className="button button--quiet button--small"
                  type="button"
                  aria-expanded={manualEndDate}
                  onClick={toggleEndDate}
                >
                  <CalendarDays size={15} />
                  {t(manualEndDate ? 'entry.autoEndDate' : 'entry.changeEndDate')}
                </button>
              </div>
              {manualEndDate && (
                <label className="full-field">
                  {t('entry.endDate')}
                  <input
                    type="date"
                    value={draft.end.date}
                    onChange={(event) =>
                      changeEnd({ date: event.target.value, time: draft.end.time })
                    }
                  />
                </label>
              )}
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
                  aria-label={t('entry.addBreak')}
                  onClick={() =>
                    updateBreaks((items) => [
                      ...items,
                      { id: crypto.randomUUID(), name: '', durationMinutes: 15 },
                    ])
                  }
                >
                  <Plus size={16} />
                  {t('entry.addBreakShort')}
                </button>
              </div>
              {draft.breaks.map((item, index) => (
                <BreakEditor
                  key={item.id}
                  item={item}
                  index={index}
                  count={draft.breaks.length}
                  workDate={draft.start.date}
                  timezone={draft.timezone}
                  format={preferences.durationFormat}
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
          {provisional && <p role="status">{t('entry.provisional')}</p>}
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
                {preview.value.calculationVersion === 2 && (
                  <div>
                    <dt>{t('entry.adjustment')}</dt>
                    <dd>{duration(preview.value.calculation.roundingDifferenceMinutes)}</dd>
                  </div>
                )}
              </dl>
            )}
          </div>
          {needsRecalculation && (
            <label className="checkbox">
              <input
                type="checkbox"
                checked={confirmRecalculation}
                disabled={busy}
                onChange={(event) => setConfirmRecalculation(event.target.checked)}
              />
              {t('entry.confirmRecalculation')}
            </label>
          )}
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
            onClick={requestClose}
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
