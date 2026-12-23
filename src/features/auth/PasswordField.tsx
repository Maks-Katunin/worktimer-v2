import { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { useTranslation } from 'react-i18next';

export function PasswordField({
  id,
  field,
  autoComplete,
  minLength,
}: {
  id: string;
  field: 'password' | 'currentPassword' | 'newPassword';
  autoComplete: 'current-password' | 'new-password';
  minLength?: number;
}) {
  const { t, i18n } = useTranslation();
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
          name={field}
          type={visible ? 'text' : 'password'}
          autoComplete={autoComplete}
          autoCapitalize="none"
          spellCheck={false}
          minLength={minLength}
          required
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
