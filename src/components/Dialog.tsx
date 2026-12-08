import { useEffect, useId, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { useTranslation } from 'react-i18next';

export function Dialog({
  title,
  onClose,
  children,
  compact,
  busy,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  compact?: boolean;
  busy?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  const { t } = useTranslation();
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={compact ? 'dialog dialog--compact' : 'dialog'}
      aria-labelledby={id}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
    >
      <div className="dialog-head">
        <h2 id={id}>{title}</h2>
        <button
          className="icon-button"
          type="button"
          disabled={busy}
          onClick={onClose}
          aria-label={t('action.close')}
        >
          <X size={21} />
        </button>
      </div>
      {children}
    </dialog>
  );
}
