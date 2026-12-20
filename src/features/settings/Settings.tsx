import { useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Dialog } from '../../components/Dialog';
import type { CalculationRule, UserPreferences } from '../../domain/types';
import { useWorkspace } from '../../app/dependencies';
import { changePreferences } from '../../services/workEntries';
import { deviceTimezone, formatDuration } from '../../domain/calendar';

type SettingsDraft = Omit<UserPreferences, 'rule'> & { rounding: CalculationRule['mode'] };

export function Settings({
  current,
  onClose,
  onSaved,
}: {
  current: UserPreferences;
  onClose: () => void;
  onSaved: (settings: UserPreferences) => void;
}) {
  const { t, i18n } = useTranslation();
  const { preferences } = useWorkspace();
  const { rule, ...values } = current;
  const [draft, setDraft] = useState<SettingsDraft>({ ...values, rounding: rule.mode });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const inProgress = useRef(false);
  const timezones = [
    ...new Set(['UTC', current.timezone, ...Intl.supportedValuesOf('timeZone')]),
  ].sort();

  function change<Key extends keyof SettingsDraft>(key: Key, value: SettingsDraft[Key]) {
    setDraft((previous) => ({ ...previous, [key]: value }));
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (inProgress.current) return;
    inProgress.current = true;
    setBusy(true);
    setError(false);
    try {
      const updated = await preferences.updateUser((previous) =>
        changePreferences(previous, draft),
      );
      onSaved(updated);
    } catch {
      setError(true);
    } finally {
      inProgress.current = false;
      setBusy(false);
    }
  }

  return (
    <Dialog title={t('settings.title')} onClose={onClose} busy={busy} compact>
      <form className="dialog-form" onSubmit={(event) => void submit(event)}>
        <div className="dialog-body">
          <fieldset className="field-grid" disabled={busy}>
            <label>
              {t('settings.language')}
              <select
                value={draft.language}
                onChange={(event) =>
                  change('language', event.target.value as SettingsDraft['language'])
                }
              >
                <option value="en">{t('settings.english')}</option>
                <option value="ru">{t('settings.russian')}</option>
              </select>
            </label>
            <label>
              {t('settings.theme')}
              <select
                value={draft.theme}
                onChange={(event) => change('theme', event.target.value as SettingsDraft['theme'])}
              >
                {(['system', 'light', 'dark'] as const).map((theme) => (
                  <option key={theme} value={theme}>
                    {t(`settings.${theme}`)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t('settings.format')}
              <select
                value={draft.durationFormat}
                onChange={(event) =>
                  change('durationFormat', event.target.value as SettingsDraft['durationFormat'])
                }
              >
                <option value="hoursMinutes">{t('settings.hoursMinutes')}</option>
                <option value="decimal">
                  {t('settings.decimal')} ({formatDuration(555, 'decimal', i18n.language)})
                </option>
              </select>
            </label>
            <label>
              {t('settings.weekStart')}
              <select
                value={draft.weekStart}
                onChange={(event) =>
                  change('weekStart', Number(event.target.value) as SettingsDraft['weekStart'])
                }
              >
                <option value={1}>{t('settings.monday')}</option>
                <option value={7}>{t('settings.sunday')}</option>
              </select>
            </label>
            <label className="full-field">
              {t('settings.timezone')}
              <select
                value={draft.timezoneMode === 'device' ? 'device' : draft.timezone}
                onChange={(event) => {
                  const value = event.currentTarget.value;
                  setDraft((previous) => ({
                    ...previous,
                    timezone: value === 'device' ? deviceTimezone() : value,
                    timezoneMode: value === 'device' ? 'device' : 'fixed',
                  }));
                }}
              >
                <option value="device">
                  {t('settings.deviceTimezone')} ({deviceTimezone()})
                </option>
                {timezones.map((timezone) => (
                  <option key={timezone} value={timezone}>
                    {timezone}
                  </option>
                ))}
              </select>
            </label>
            <label className="full-field">
              {t('settings.rounding')}
              <select
                value={draft.rounding}
                onChange={(event) =>
                  change('rounding', event.target.value as SettingsDraft['rounding'])
                }
              >
                {(['none', 'nearest', 'down', 'up'] as const).map((mode) => (
                  <option key={mode} value={mode}>
                    {t(`settings.${mode}`)}
                  </option>
                ))}
              </select>
              <span className="muted">{t('settings.ruleHint')}</span>
            </label>
          </fieldset>
          {error && (
            <p role="alert" className="error-text">
              {t('error.save')}
            </p>
          )}
        </div>
        <div className="dialog-footer">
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
