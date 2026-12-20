import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatDate, nowInZone } from '../../domain/calendar';
import type { LocalProfile, ProfileDetails } from '../../domain/profile';
import type { Account, Authentication } from '../../services/auth/session';
import { AccountSecurity } from '../auth/AccountSecurity';
import { Avatar } from './Avatar';
import { AvatarPicker } from './AvatarPicker';
import { PersonalDetails } from './PersonalDetails';
import type { InstallDraftGuard } from './useDraftGuard';

export function ProfilePage({
  account,
  auth,
  profile,
  timezone,
  onSave,
  installGuard,
  onSignedOut,
}: {
  account: Account;
  auth: Authentication;
  profile: LocalProfile;
  timezone: string;
  onSave: (changes: Partial<ProfileDetails>) => Promise<void>;
  installGuard: InstallDraftGuard;
  onSignedOut: () => void;
}) {
  const { t, i18n } = useTranslation();
  const [dialog, setDialog] = useState<'personal' | 'avatar'>();
  const { details } = profile;
  const close = () => setDialog(undefined);
  return (
    <>
      <section className="welcome">
        <h1>{t('profile.title')}</h1>
      </section>
      <div className="profile-layout">
        <section className="panel profile-card profile-identity" aria-label={t('profile.avatar')}>
          <Avatar name={details.firstName} choice={details.avatar} size="large" />
          <div>
            <h2 dir="auto">{details.firstName || t('profile.title')}</h2>
            <p className="muted">{t('profile.local')}</p>
            <button
              type="button"
              className="button button--outline"
              onClick={() => setDialog('avatar')}
            >
              {t('profile.changeAvatar')}
            </button>
          </div>
        </section>
        <section className="panel profile-card" aria-labelledby="personal-details-heading">
          <div className="profile-section-heading">
            <h2 id="personal-details-heading">{t('profile.personal')}</h2>
            <button
              type="button"
              className="button button--outline"
              onClick={() => setDialog('personal')}
            >
              {t('profile.edit')}
            </button>
          </div>
          <dl className="personal-details">
            <div>
              <dt>{t('profile.firstName')}</dt>
              <dd dir="auto">{details.firstName || t('profile.empty')}</dd>
            </div>
            <div>
              <dt>{t('profile.lastName')}</dt>
              <dd dir="auto">{details.lastName || t('profile.empty')}</dd>
            </div>
            <div>
              <dt>{t('profile.birthDate')}</dt>
              <dd>
                {details.birthDate ? (
                  <time dateTime={details.birthDate}>
                    {formatDate(details.birthDate, i18n.language, {
                      year: 'numeric',
                      month: 'long',
                      day: 'numeric',
                    })}
                  </time>
                ) : (
                  t('profile.empty')
                )}
              </dd>
            </div>
          </dl>
        </section>
        <AccountSecurity account={account} auth={auth} onSignedOut={onSignedOut} />
      </div>
      {dialog === 'personal' && (
        <PersonalDetails
          original={details}
          today={nowInZone(timezone).date}
          onClose={close}
          onSave={onSave}
          installGuard={installGuard}
        />
      )}
      {dialog === 'avatar' && (
        <AvatarPicker
          original={details.avatar}
          name={details.firstName}
          onClose={close}
          onSave={(avatar) => onSave({ avatar })}
          installGuard={installGuard}
        />
      )}
    </>
  );
}
