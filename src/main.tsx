import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/app.css';
import i18n from './locales/i18n';
import { App } from './app/App';

const EmulatorWorkspace = import.meta.env.VITE_WORKTIMER_AUTH_EMULATOR_URL
  ? lazy(() =>
      import('./features/auth/EmulatorWorkspace').then(({ EmulatorWorkspace }) => ({
        default: EmulatorWorkspace,
      })),
    )
  : undefined;

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {EmulatorWorkspace ? (
      <Suspense
        fallback={
          <div role="status" className="main-content">
            {i18n.t('status.loading')}
          </div>
        }
      >
        <EmulatorWorkspace />
      </Suspense>
    ) : (
      <App />
    )}
  </StrictMode>,
);

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  void navigator.serviceWorker
    .register(`${import.meta.env.BASE_URL}offline.js`, { updateViaCache: 'none' })
    .catch(() => {
      // IndexedDB remains usable when the browser blocks service workers.
    });
}
