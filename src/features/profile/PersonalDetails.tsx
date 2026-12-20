import { useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Dialog } from '../../components/Dialog';
import {
  maxProfileNameLength,
  validBirthDate,
  validProfileName,
  type ProfileDetails,
} from '../../domain/profile';
import { useDraftGuard, type InstallDraftGuard } from './useDraftGuard';

export function PersonalDetails({
  original,
  today,
  onClose,
  onSave,
  installGuard,
}: {
  original: ProfileDetails;
  today: string;
  onClose: () => void;
  onSave: (changes: Partial<ProfileDetails>) => Promise<void>;
  installGuard: InstallDraftGuard;
}) {
  const { t } = useTranslation();
  const [firstName, setFirstName] = useState(original.firstName ?? '');
  const [lastName, setLastName] = useState(original.lastName ?? '');
  const [birthDate, setBirthDate] = useState(original.birthDate ?? '');
  const dateRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const dirty =
    firstName !== (original.firstName ?? '') ||
    lastName !== (original.lastName ?? '') ||
    birthDate !== (original.birthDate ?? '');
  useDraftGuard(dirty, busy, t('profile.discard'), installGuard);

  function close() {
    if (!dirty || window.confirm(t('profile.discard'))) onClose();
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (!validProfileName(firstName) || !validProfileName(lastName)) {
      setError('profile.invalidName');
      return;
    }
    if (dateRef.current?.validity.badInput || !validBirthDate(birthDate, today)) {
      setError('profile.invalidBirthDate');
      dateRef.current?.focus();
      return;
    }
    setBusy(true);
    setError(undefined);
    try {
      await onSave({
        firstName: firstName.trim() || undefined,
        lastName: lastName.trim() || undefined,
        birthDate: birthDate || undefined,
      });
      onClose();
    } catch {
      setError('error.save');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog title={t('profile.edit')} onClose={close} compact busy={busy}>
      <form className="dialog-form" noValidate onSubmit={(event) => void submit(event)}>
        <div className="dialog-body">
          <fieldset className="field-grid" disabled={busy}>
            <label>
              {t('profile.firstName')}
              <input
                autoFocus
                autoComplete="given-name"
                maxLength={maxProfileNameLength}
                value={firstName}
                onChange={(event) => setFirstName(event.currentTarget.value)}
              />
            </label>
            <label>
              {t('profile.lastName')}
              <input
                autoComplete="family-name"
                maxLength={maxProfileNameLength}
                value={lastName}
                onChange={(event) => setLastName(event.currentTarget.value)}
              />
            </label>
            <label className="full-field">
              {t('profile.birthDate')}
              <input
                ref={dateRef}
                type="date"
                min="0001-01-01"
                max={today}
                value={birthDate}
                onChange={(event) => setBirthDate(event.currentTarget.value)}
              />
            </label>
            {birthDate && (
              <button
                type="button"
                className="button button--small button--outline"
                onClick={() => {
                  setBirthDate('');
                  dateRef.current?.focus();
                }}
              >
                {t('profile.clearDate')}
              </button>
            )}
          </fieldset>
          {error && (
            <p role="alert" className="error-text">
              {t(error)}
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
            {t('action.save')}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
