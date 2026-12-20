import { useEffect } from 'react';

export type InstallDraftGuard = (guard?: () => boolean) => void;

export function useDraftGuard(
  dirty: boolean,
  busy: boolean,
  message: string,
  install: InstallDraftGuard,
) {
  useEffect(() => {
    if (!dirty && !busy) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => event.preventDefault();
    install(() => !busy && (!dirty || window.confirm(message)));
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      install(undefined);
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  }, [busy, dirty, install, message]);
}
