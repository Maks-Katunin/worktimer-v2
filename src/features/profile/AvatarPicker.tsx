import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Dialog } from '../../components/Dialog';
import type { AvatarChoice } from '../../domain/profile';
import { Avatar } from './Avatar';
import { categories, localizedAvatars, type AvatarCategory } from './avatarCatalog';
import { decodePhoto, defaultCrop, drawPhoto, photoLimits, savePhoto } from './photo';
import { useDraftGuard, type InstallDraftGuard } from './useDraftGuard';

export function AvatarPicker({
  original,
  name,
  onSave,
  onClose,
  installGuard,
}: {
  original?: AvatarChoice;
  name?: string;
  onSave: (choice?: AvatarChoice) => Promise<void>;
  onClose: () => void;
  installGuard: InstallDraftGuard;
}) {
  const { t, i18n } = useTranslation();
  const fileInput = useRef<HTMLInputElement>(null);
  const [selected, setSelected] = useState(original);
  const [category, setCategory] = useState<AvatarCategory>('sport');
  const [query, setQuery] = useState('');
  const [image, setImage] = useState<ImageBitmap>();
  const [crop, setCrop] = useState(defaultCrop);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const canvas = useRef<HTMLCanvasElement>(null);
  const dirty = Boolean(image) || JSON.stringify(original) !== JSON.stringify(selected);
  useDraftGuard(dirty, busy, t('profile.discard'), installGuard);
  useEffect(() => () => image?.close(), [image]);
  useEffect(() => {
    if (image && canvas.current) drawPhoto(canvas.current, image, crop);
  }, [crop, image]);

  async function load(file?: File) {
    if (!file) return;
    setBusy(true);
    setError(undefined);
    try {
      setImage(await decodePhoto(file));
      setCrop(defaultCrop);
    } catch {
      setError('profile.photoError');
    } finally {
      setBusy(false);
    }
  }

  function choose(choice?: AvatarChoice) {
    setImage(undefined);
    setSelected(choice);
    setError(undefined);
  }

  async function submit() {
    setBusy(true);
    setError(undefined);
    try {
      const choice = image
        ? { kind: 'photo' as const, dataUrl: await savePhoto(image, crop) }
        : selected;
      await onSave(choice);
      onClose();
    } catch {
      setError('error.save');
    } finally {
      setBusy(false);
    }
  }

  const options = localizedAvatars(category, i18n.language, t, query);
  function requestClose() {
    if (!busy && (!dirty || window.confirm(t('profile.discard')))) onClose();
  }

  return (
    <Dialog title={t('profile.changeAvatar')} onClose={requestClose} busy={busy}>
      <div className="dialog-body avatar-picker">
        <div className="avatar-photo-row">
          <div className="avatar-preview" role="group" aria-label={t('profile.preview')}>
            {image ? (
              <canvas
                ref={canvas}
                width={photoLimits.side}
                height={photoLimits.side}
                role="img"
                aria-label={t('profile.preview')}
              />
            ) : (
              <Avatar name={name} choice={selected} size="large" />
            )}
          </div>
          <div className="avatar-photo-actions">
            <button
              type="button"
              className="button button--small button--outline"
              disabled={busy}
              aria-pressed={!image && !selected}
              onClick={() => choose()}
            >
              {t('profile.automatic')}
            </button>
            <button
              type="button"
              className="button button--small button--outline"
              disabled={busy}
              onClick={() => fileInput.current?.click()}
            >
              {t(image || selected?.kind === 'photo' ? 'profile.replacePhoto' : 'profile.photo')}
            </button>
            <input
              ref={fileInput}
              type="file"
              hidden
              accept="image/jpeg,image/png,image/webp"
              disabled={busy}
              onChange={(event) => {
                const input = event.currentTarget;
                void load(input.files?.[0]);
                input.value = '';
              }}
            />
            {(image || selected?.kind === 'photo') && (
              <button
                type="button"
                className="button button--small button--outline"
                disabled={busy}
                onClick={() => choose()}
              >
                {t('profile.removePhoto')}
              </button>
            )}
          </div>
        </div>
        {image && (
          <fieldset className="avatar-crop" disabled={busy}>
            {(['zoom', 'x', 'y'] as const).map((axis) => (
              <label key={axis}>
                {t(
                  axis === 'zoom'
                    ? 'profile.zoom'
                    : axis === 'x'
                      ? 'profile.horizontal'
                      : 'profile.vertical',
                )}
                <input
                  type="range"
                  min={axis === 'zoom' ? 1 : -1}
                  max={axis === 'zoom' ? 4 : 1}
                  step={0.05}
                  value={crop[axis]}
                  onChange={(event) =>
                    setCrop({ ...crop, [axis]: event.currentTarget.valueAsNumber })
                  }
                />
              </label>
            ))}
          </fieldset>
        )}
        <div className="avatar-filters">
          <label className="avatar-category-select">
            {t('profile.categories')}
            <select
              value={category}
              disabled={busy}
              onChange={(event) => {
                setCategory(event.currentTarget.value as AvatarCategory);
                setQuery('');
              }}
            >
              {categories.map((item) => (
                <option key={item} value={item}>
                  {t(`profile.category.${item}`)}
                </option>
              ))}
            </select>
          </label>
          {category === 'country' && (
            <label className="avatar-category-select">
              {t('profile.filterFlags')}
              <input
                type="search"
                disabled={busy}
                value={query}
                onChange={(event) => setQuery(event.currentTarget.value)}
              />
            </label>
          )}
        </div>
        <div className="avatar-grid" role="group" aria-label={t('profile.category.' + category)}>
          {options.length === 0 && (
            <p className="muted" role="status">
              {t('profile.noFlags')}
            </p>
          )}
          {options.map(({ id: avatarId, label }) => (
            <button
              type="button"
              key={avatarId}
              className="avatar-option"
              disabled={busy}
              aria-label={label}
              title={label}
              aria-pressed={!image && selected?.kind === 'built-in' && selected.id === avatarId}
              onClick={() => choose({ kind: 'built-in', id: avatarId })}
            >
              <Avatar choice={{ kind: 'built-in', id: avatarId }} size="tile" />
            </button>
          ))}
        </div>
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
          onClick={requestClose}
        >
          {t('action.cancel')}
        </button>
        <button
          type="button"
          className="button button--primary"
          disabled={busy}
          onClick={() => void submit()}
        >
          {t('action.save')}
        </button>
      </div>
    </Dialog>
  );
}
