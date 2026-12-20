import { BellDot, UserRound } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { avatarInitial, type AvatarChoice } from '../../domain/profile';
import { avatarImage, avatarSymbol } from './avatarCatalog';

function AvatarImage({ source, fallback }: { source: string; fallback: ReactNode }) {
  const [failed, setFailed] = useState(false);
  return failed ? (
    fallback
  ) : (
    <img src={source} alt="" loading="lazy" onError={() => setFailed(true)} />
  );
}

export function Avatar({
  name,
  choice,
  size = 'small',
  frame,
  badge,
  unread = false,
}: {
  name?: string;
  choice?: AvatarChoice;
  size?: 'small' | 'large' | 'tile';
  frame?: boolean;
  badge?: ReactNode;
  unread?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const initial = avatarInitial(name, i18n.language);
  const fallback = initial ? <span className="avatar-initial">{initial}</span> : <UserRound />;
  const Symbol = choice?.kind === 'built-in' ? avatarSymbol(choice.id) : undefined;
  const source =
    choice?.kind === 'built-in'
      ? avatarImage(choice.id)
      : choice?.kind === 'photo' && /^data:image\/(webp|jpeg);base64,/.test(choice.dataUrl)
        ? choice.dataUrl
        : undefined;
  return (
    <span className={`avatar avatar--${size}`}>
      <span className="avatar-face" aria-hidden="true">
        {source ? (
          <AvatarImage key={source} source={source} fallback={fallback} />
        ) : Symbol ? (
          <Symbol />
        ) : (
          fallback
        )}
      </span>
      {frame && <span className="avatar-frame" aria-hidden="true" />}
      {badge && <span className="avatar-badge">{badge}</span>}
      {unread && (
        <>
          <span className="avatar-ring" aria-hidden="true" />
          <BellDot className="avatar-unread-icon" aria-hidden="true" />
          <span className="sr-only">{t('profile.unread')}</span>
        </>
      )}
    </span>
  );
}
