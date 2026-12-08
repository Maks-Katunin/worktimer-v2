import { useTranslation } from 'react-i18next';

export function Feedback({ state, retry }: { state: 'loading' | 'error'; retry: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="panel feedback" role={state === 'error' ? 'alert' : 'status'}>
      <p>{t(state === 'error' ? 'error.load' : 'status.loading')}</p>
      {state === 'error' && (
        <button type="button" className="button button--outline" onClick={retry}>
          {t('action.retry')}
        </button>
      )}
    </div>
  );
}
