import { useId, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { useTranslation } from 'react-i18next';

export function PasswordField({
  field,
  value,
  onChange,
  autoComplete,
  minLength,
}: {
  field: 'password' | 'currentPassword' | 'newPassword';
  value: string;
  onChange: (value: string) => void;
  autoComplete: 'current-password' | 'new-password';
  minLength?: number;
}) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const [visible, setVisible] = useState(false);
  const label = t(`auth.${field}`);
  const toggleLabel = t(visible ? 'auth.hidePassword' : 'auth.showPassword', {
    field: label.toLocaleLowerCase(i18n.resolvedLanguage),
  });
  const Icon = visible ? EyeOff : Eye;

  return (
    <div className="password-field">
      <label htmlFor={id}>{label}</label>
      <div className="password-controls">
        <input
          id={id}
          type={visible ? 'text' : 'password'}
          autoComplete={autoComplete}
          minLength={minLength}
          required
          value={value}
          onChange={(event) => onChange(event.currentTarget.value)}
        />
        <button
          type="button"
          className="icon-button password-toggle"
          aria-controls={id}
          aria-label={toggleLabel}
          onClick={() => setVisible((previous) => !previous)}
        >
          <Icon size={20} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
