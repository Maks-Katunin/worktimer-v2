import { LogIn, Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';

export function Teams({ signedIn, onSignIn }: { signedIn: boolean; onSignIn?: () => void }) {
  const { t } = useTranslation();
  return (
    <>
      <section className="welcome">
        <h1>{t('nav.teams')}</h1>
      </section>
      <section className="panel teams-panel" aria-label={t('teams.empty')}>
        <h2>{t('teams.empty')}</h2>
        <p id="teams-access" className="muted">
          {t(signedIn ? 'teams.unavailable' : onSignIn ? 'teams.signIn' : 'teams.access')}
        </p>
        <div className="team-actions">
          <button
            type="button"
            className="button button--primary"
            aria-describedby="teams-access"
            disabled={!onSignIn}
            onClick={onSignIn}
          >
            <Plus size={18} aria-hidden="true" />
            {t('teams.create')}
          </button>
          <button
            type="button"
            className="button button--outline"
            aria-describedby="teams-access"
            disabled={!onSignIn}
            onClick={onSignIn}
          >
            <LogIn size={18} aria-hidden="true" />
            {t('teams.join')}
          </button>
        </div>
      </section>
    </>
  );
}
