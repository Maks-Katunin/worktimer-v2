import { useCallback, lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  CalendarDays,
  Clock3,
  House,
  Settings2,
  UsersRound,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  calendarRange,
  formatDate,
  type DateRange,
  isCalendarPeriod,
  nowInZone,
  validDate,
  type CalendarPeriod,
} from '../domain/calendar';
import { PERSONAL, type EntryDraft, type EntryRecord, type UserPreferences } from '../domain/types';
import { selectStartPage } from '../domain/startPage';
import { Teams } from '../features/teams/Teams';
import { Dialog } from '../components/Dialog';
import type { LocalProfile, ProfileDetails } from '../domain/profile';
import { Feedback } from '../components/Feedback';
import { Dashboard } from '../features/dashboard/Dashboard';
import { draftForRecord } from '../services/workEntries';
import {
  isFeatureAvailable,
  localFeatures,
  type FeatureId,
} from '../features/registry/featureRegistry';
import { createWorkspace, useWorkspace, WorkspaceContext } from './dependencies';
import { createSyncEngine } from '../services/sync/engine';
import type { SyncTransport } from '../services/sync/protocol';
import { SyncFocus } from './useRecords';
import type { Account, Authentication } from '../services/auth/session';

const previewBuild = import.meta.env.MODE === 'preview';

const Journal = lazy(() =>
  import('../features/journal/Journal').then(({ Journal }) => ({ default: Journal })),
);
const StatisticsPage = lazy(() =>
  import('../features/statistics/StatisticsPage').then(({ StatisticsPage }) => ({
    default: StatisticsPage,
  })),
);
const Settings = lazy(() =>
  import('../features/settings/Settings').then(({ Settings }) => ({ default: Settings })),
);
const EntryEditor = lazy(() =>
  import('../features/work-entry/EntryEditor').then(({ EntryEditor }) => ({
    default: EntryEditor,
  })),
);

const EntryDetails = lazy(() =>
  import('../features/work-entry/EntryDetails').then(({ EntryDetails }) => ({
    default: EntryDetails,
  })),
);

const AuthDialog = lazy(() =>
  import('../features/auth/AuthDialog').then(({ AuthDialog }) => ({ default: AuthDialog })),
);
const Avatar = lazy(() =>
  import('../features/profile/Avatar').then(({ Avatar }) => ({ default: Avatar })),
);
const ProfilePage = lazy(() =>
  import('../features/profile/ProfilePage').then(({ ProfilePage }) => ({ default: ProfilePage })),
);

type AccountProps = {
  auth?: Authentication;
  account?: Account;
  authUnavailable?: string;
  syncTransport?: SyncTransport;
};

type Page = 'home' | 'journal' | 'statistics' | 'teams' | 'profile';
export type CalendarSelection = { period: CalendarPeriod; anchor: string };
const navigation = [
  { page: 'home', href: '#/', icon: House, feature: 'context.personal' },
  { page: 'journal', href: '#/journal', icon: BookOpen, feature: 'journal.personal' },
  { page: 'statistics', href: '#/statistics', icon: BarChart3, feature: 'statistics.personal' },
  { page: 'teams', href: '#/teams', icon: UsersRound, feature: 'teams.overview' },
] satisfies { page: Page; href: string; icon: typeof House; feature: FeatureId }[];
const visibleNavigation = navigation.filter(({ feature }) =>
  isFeatureAvailable(feature, localFeatures),
);
const authenticationFeatures = { ...localFeatures, modules: new Set(['local', 'auth']) };

function useToday(timezone: string) {
  const [today, setToday] = useState(() => nowInZone(timezone).date);
  useEffect(() => {
    const refresh = () => setToday(nowInZone(timezone).date);
    const timer = window.setInterval(refresh, 30_000);
    window.addEventListener('focus', refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
    };
  }, [timezone]);
  return today;
}

export function App(props: AccountProps) {
  const uid = props.account?.uid;
  const synchronization = Boolean(props.syncTransport);
  const workspace = useMemo(() => createWorkspace(uid, synchronization), [uid, synchronization]);
  return (
    <WorkspaceContext.Provider value={workspace}>
      <WorkTimer {...props} />
    </WorkspaceContext.Provider>
  );
}

function WorkTimer({ auth, account, authUnavailable, syncTransport }: AccountProps) {
  const { t, i18n } = useTranslation();
  const {
    entries,
    preferences,
    profile: profileRepository,
    workEntries,
    changesChannel,
    sync,
  } = useWorkspace();
  const [profile, setProfile] = useState<LocalProfile>();
  const [profileError, setProfileError] = useState(false);
  const [personalize, setPersonalize] = useState(false);
  const invitation = useRef<Promise<boolean>>(undefined);
  const draftGuard = useRef<() => boolean>(undefined);
  const installGuard = useCallback((guard?: () => boolean) => {
    draftGuard.current = guard;
  }, []);
  const [accountOpen, setAccountOpen] = useState(false);
  const openAccount =
    auth && isFeatureAvailable('account.signIn', authenticationFeatures)
      ? () => setAccountOpen(true)
      : undefined;
  const [settings, setSettings] = useState<UserPreferences>();
  const [loadFailure, setLoadFailure] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [hash, setHash] = useState(() => window.location.hash);
  const [startPage, setStartPage] = useState<Page>('home');
  const [path, query] = hash.split('?');
  const page =
    path === '#/profile'
      ? 'profile'
      : (visibleNavigation.find(({ href }) => href === path)?.page ?? startPage);
  const params = new URLSearchParams(query);
  const week = params.get('week');
  const period = params.get('period') ?? (week ? 'week' : null);
  const anchor = params.get('date') ?? week;
  const calendar =
    isCalendarPeriod(period) && anchor && validDate(anchor) ? { period, anchor } : undefined;
  const title = page === 'profile' ? t('profile.title') : t(`nav.${page}`);
  const [revision, setRevision] = useState(0);
  const [editor, setEditor] = useState<{ initial: EntryDraft; record?: EntryRecord }>();
  const [details, setDetails] = useState<EntryRecord>();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [activity, setActivity] = useState<{ key: string; error?: boolean }>();
  const [editorLoading, setEditorLoading] = useState(false);
  const openingEditor = useRef(false);
  const main = useRef<HTMLElement>(null);
  const previousPage = useRef(page);
  const engine = useRef<ReturnType<typeof createSyncEngine> | undefined>(undefined);
  const focusRange = useRef<DateRange | undefined>(undefined);
  const onSyncFocus = useCallback((range: DateRange) => {
    focusRange.current = range;
    engine.current?.focus(range);
  }, []);
  const [settingsReady, setSettingsReady] = useState(!sync);
  const verifiedUid = account?.emailVerified ? account.uid : undefined;
  const newRegistration = account?.newRegistration;

  useEffect(() => {
    if (!sync) return;
    let active = true;
    function refresh() {
      if (!sync) return;
      void Promise.all([sync.settingsReady(), preferences.getUser()])
        .then(([ready, value]) => {
          if (!active) return;
          setSettingsReady(ready);
          setSettings(value);
          setRevision((prior) => prior + 1);
        })
        .catch(() => undefined);
    }
    if (newRegistration)
      void sync
        .ensureSettings()
        .then(refresh)
        .catch(() => undefined);
    else refresh();
    if (!syncTransport || !verifiedUid)
      return () => {
        active = false;
      };
    const broadcasts =
      typeof BroadcastChannel === 'undefined' ? undefined : new BroadcastChannel(changesChannel);
    const worker = createSyncEngine({
      local: sync,
      transport: syncTransport,
      online: () => navigator.onLine,
      changed: () => {
        refresh();
        broadcasts?.postMessage('sync.applied');
      },
      status: () => undefined,
      exclusive: async (task) =>
        navigator.locks
          ? navigator.locks.request(changesChannel + ':sync', async () => {
              await task();
            })
          : sync.withLease(task),
    });
    engine.current = worker;
    void preferences
      .getUser()
      .then((value) => {
        if (!active || focusRange.current) return;
        worker.focus(calendarRange('week', nowInZone(value.timezone).date, value.weekStart));
      })
      .catch(() => undefined);
    worker.focus(focusRange.current);
    const wake = () => worker.wake();
    window.addEventListener('online', wake);
    window.addEventListener('offline', wake);
    window.addEventListener('focus', wake);
    worker.start();
    return () => {
      active = false;
      worker.stop();
      broadcasts?.close();
      engine.current = undefined;
      window.removeEventListener('online', wake);
      window.removeEventListener('offline', wake);
      window.removeEventListener('focus', wake);
    };
  }, [changesChannel, newRegistration, preferences, sync, syncTransport, verifiedUid]);

  useEffect(() => {
    let active = true;
    Promise.all([preferences.getUser(), entries.list(PERSONAL, undefined, 1)]).then(
      async ([value, recent]) => {
        if (!active) return;
        await i18n.changeLanguage(value.language);
        if (active) {
          setStartPage(selectStartPage(recent.length > 0, false));
          setSettings(value);
        }
      },
      () => {
        if (active) setLoadFailure(true);
      },
    );
    return () => {
      active = false;
    };
  }, [attempt, entries, i18n, preferences]);
  useEffect(() => {
    if (!profileRepository) return;
    let active = true;
    void profileRepository.get().then(
      (value) => {
        if (active) {
          setProfile(value);
          setProfileError(false);
        }
      },
      () => {
        if (active) setProfileError(true);
      },
    );
    return () => {
      active = false;
    };
  }, [attempt, profileRepository, revision]);

  useEffect(() => {
    if (!account?.newRegistration || !profileRepository) return;
    let active = true;
    invitation.current ??= profileRepository.claimPersonalization();
    void invitation.current.then(
      (claimed) => {
        if (active && claimed) setPersonalize(true);
      },
      () => undefined,
    );
    return () => {
      active = false;
    };
  }, [account?.newRegistration, profileRepository]);

  async function saveProfile(changes: Partial<ProfileDetails>) {
    if (!profileRepository) return;
    setProfile(await profileRepository.save(changes));
    engine.current?.wake();
    if (typeof BroadcastChannel !== 'undefined') {
      const channel = new BroadcastChannel(changesChannel);
      channel.postMessage('profile.update');
      channel.close();
    }
  }

  useEffect(() => {
    const onRoute = () => {
      const next = window.location.hash;
      if (draftGuard.current && !draftGuard.current()) {
        window.history.pushState(null, '', hash || '#/');
        return;
      }
      setHash(next);
    };
    window.addEventListener('hashchange', onRoute);
    return () => window.removeEventListener('hashchange', onRoute);
  }, [hash]);
  useEffect(() => {
    document.documentElement.lang = i18n.language;
    document.documentElement.dataset.theme = settings?.theme ?? 'system';
    const appTitle = previewBuild ? 'WorkTimer 2.0 — Preview' : t('app.title');
    document.title = page === 'home' ? appTitle : `${title} · ${appTitle}`;
  }, [i18n.language, page, settings?.theme, t, title]);
  useEffect(() => {
    if (previousPage.current !== page) {
      previousPage.current = page;
      main.current?.focus({ preventScroll: true });
      window.scrollTo({ top: 0 });
    }
  }, [page]);
  useEffect(() => {
    const channel =
      typeof BroadcastChannel === 'undefined' ? undefined : new BroadcastChannel(changesChannel);
    const refresh = () => {
      setRevision((value) => value + 1);
      engine.current?.wake();
    };
    if (channel)
      channel.onmessage = ({ data }) => {
        if (data !== 'sync.applied') engine.current?.wake();
        if (data === 'sync.applied' || data === 'settings.update') {
          void preferences
            .getUser()
            .then(setSettings)
            .catch(() => undefined);
          void sync
            ?.settingsReady()
            .then(setSettingsReady)
            .catch(() => undefined);
        }
        setRevision((value) => value + 1);
      };
    const unsubscribe = workEntries.subscribe((event) => {
      refresh();
      channel?.postMessage(event);
    });
    return () => {
      unsubscribe();
      channel?.close();
    };
  }, [changesChannel, preferences, sync, workEntries]);
  useEffect(() => {
    if (!activity || activity.error) return;
    const timeout = window.setTimeout(() => setActivity(undefined), 3500);
    return () => window.clearTimeout(timeout);
  }, [activity]);

  async function openEntry(mode: 'edit' | 'view', id?: string) {
    if (!settings || openingEditor.current) return;
    openingEditor.current = true;
    setActivity(undefined);
    setEditorLoading(true);
    try {
      if (id) {
        const record = await entries.get(id);
        if (!record) setActivity({ key: 'error.missing', error: true });
        else if (mode === 'view') setDetails(record);
        else setEditor({ record, initial: draftForRecord(record) });
      } else setEditor({ initial: await workEntries.newDraft(settings.timezone) });
    } catch {
      setActivity({ key: 'error.load', error: true });
    } finally {
      openingEditor.current = false;
      setEditorLoading(false);
    }
  }

  const openProfile = () => {
    window.location.hash = '#/profile';
  };
  const brandAction = account ? openProfile : openAccount;
  const add = isFeatureAvailable('workEntry.write', localFeatures)
    ? () => void openEntry('edit')
    : undefined;
  const edit = (id: string) => void openEntry('edit', id);
  const view = (id: string) => void openEntry('view', id);

  return (
    <div className="app-shell">
      <a
        href="#main-content"
        className="skip-link"
        onClick={(event) => {
          event.preventDefault();
          main.current?.focus();
        }}
      >
        {t('app.skip')}
      </a>
      <aside className="sidebar">
        <WorkspaceBrand account={account} profile={profile} onOpen={brandAction} />
        <nav className="navigation" aria-label={t('nav.main')}>
          {visibleNavigation.map(({ page: item, href, icon: Icon }) => (
            <a
              key={item}
              href={href}
              aria-current={page === item ? 'page' : undefined}
              title={t(`nav.${item}`)}
            >
              <Icon size={20} aria-hidden="true" />
              <span>{t(`nav.${item}`)}</span>
            </a>
          ))}
        </nav>
        <div className="local-status">
          <span className="status-dot" />
          {t('app.local')}
        </div>
      </aside>
      <div className="workspace">
        <header className="topbar">
          <WorkspaceBrand account={account} profile={profile} onOpen={brandAction} mobile />
          {settings && <TopDate key={settings.timezone} timezone={settings.timezone} />}
          <button
            className="settings-trigger"
            type="button"
            disabled={!settings || editorLoading}
            aria-label={t('nav.settings')}
            title={t('nav.settings')}
            onClick={() => setSettingsOpen(true)}
          >
            <Settings2 size={19} aria-hidden="true" />
          </button>
        </header>
        <main
          id="main-content"
          tabIndex={-1}
          ref={main}
          className="main-content"
          aria-busy={editorLoading || undefined}
        >
          {previewBuild && <p className="preview-notice">{t('app.preview')}</p>}
          {authUnavailable && (
            <p className="error-text" role="alert">
              {authUnavailable}
            </p>
          )}
          {settings ? (
            <Suspense fallback={<Feedback state="loading" retry={() => undefined} />}>
              {page === 'profile' ? (
                account && auth ? (
                  profile ? (
                    <ProfilePage
                      account={account}
                      auth={auth}
                      profile={profile}
                      timezone={settings.timezone}
                      onSave={saveProfile}
                      installGuard={installGuard}
                      onSignedOut={() => {
                        window.location.hash = '#/';
                      }}
                    />
                  ) : (
                    <Feedback
                      state={profileError ? 'error' : 'loading'}
                      retry={() => setAttempt((value) => value + 1)}
                    />
                  )
                ) : (
                  <section className="panel profile-card">
                    <h1>{t('profile.title')}</h1>
                    <p>{t('profile.signIn')}</p>
                    {openAccount && (
                      <button
                        type="button"
                        className="button button--primary"
                        onClick={openAccount}
                      >
                        {t('auth.signIn')}
                      </button>
                    )}
                  </section>
                )
              ) : (
                <SyncFocus.Provider value={onSyncFocus}>
                  <PageContent
                    key={`${page}:${settings.timezone}:${calendar?.period ?? ''}:${calendar?.anchor ?? ''}`}
                    page={page}
                    calendar={calendar}
                    preferences={settings}
                    revision={revision}
                    onAdd={add}
                    onEdit={edit}
                    onView={view}
                    signedIn={Boolean(account)}
                    onSignIn={account ? undefined : openAccount}
                  />
                </SyncFocus.Provider>
              )}
            </Suspense>
          ) : (
            <Feedback
              state={loadFailure ? 'error' : 'loading'}
              retry={() => {
                setLoadFailure(false);
                setAttempt((count) => count + 1);
              }}
            />
          )}
        </main>
      </div>
      <Suspense fallback={null}>
        {accountOpen && auth && !account && (
          <AuthDialog auth={auth} onClose={() => setAccountOpen(false)} />
        )}
        {personalize && account && (
          <Dialog compact title={t('profile.welcome')} onClose={() => setPersonalize(false)}>
            <div className="dialog-body">
              <p>{t('profile.invitation')}</p>
            </div>
            <div className="dialog-footer">
              <button
                type="button"
                className="button button--outline"
                onClick={() => setPersonalize(false)}
              >
                {t('profile.later')}
              </button>
              <button
                type="button"
                className="button button--primary"
                onClick={() => {
                  setPersonalize(false);
                  openProfile();
                }}
              >
                {t('profile.customize')}
              </button>
            </div>
          </Dialog>
        )}
        {details && settings && (
          <EntryDetails
            record={details}
            format={settings.durationFormat}
            onClose={() => setDetails(undefined)}
          />
        )}
        {editor && settings && (
          <EntryEditor
            settingsReady={settingsReady}
            initial={editor.initial}
            record={editor.record}
            preferences={settings}
            onClose={() => setEditor(undefined)}
            onSaved={(kind) => {
              setEditor(undefined);
              setActivity({ key: kind === 'saved' ? 'entry.saved' : 'journal.deleted' });
            }}
          />
        )}
        {settingsOpen && settings && (
          <Settings
            current={settings}
            onClose={() => setSettingsOpen(false)}
            onSaved={(value) => {
              void i18n.changeLanguage(value.language);
              setSettings(value);
              engine.current?.wake();
              if (typeof BroadcastChannel !== 'undefined') {
                const channel = new BroadcastChannel(changesChannel);
                channel.postMessage('settings.update');
                channel.close();
              }
              setSettingsOpen(false);
              setActivity({ key: 'settings.saved' });
            }}
          />
        )}
      </Suspense>
      {activity && (
        <div className="toast" role={activity.error ? 'alert' : 'status'}>
          {t(activity.key)}
        </div>
      )}
    </div>
  );
}

function WorkspaceBrand({
  account,
  profile,
  onOpen,
  mobile,
}: {
  account?: Account;
  profile?: LocalProfile;
  onOpen?: () => void;
  mobile?: boolean;
}) {
  const { t } = useTranslation();
  const className = mobile ? 'brand mobile-brand' : 'brand';
  const label = account ? profile?.details.firstName || t('profile.title') : t('app.name');
  const content = (
    <>
      {account ? (
        <Suspense fallback={<span className="brand-mark" aria-hidden="true" />}>
          <Avatar name={profile?.details.firstName} choice={profile?.details.avatar} />
        </Suspense>
      ) : (
        <span className="brand-mark">
          <Clock3 size={mobile ? 20 : 24} strokeWidth={2.3} aria-hidden="true" />
        </span>
      )}
      <span className="brand-name" dir="auto" title={label}>
        {label}
      </span>
    </>
  );
  return onOpen ? (
    <button
      type="button"
      className={className}
      onClick={onOpen}
      aria-label={account ? label : t('auth.account')}
    >
      {content}
    </button>
  ) : (
    <a className={className} href="#/" aria-label={t('app.title')}>
      {content}
    </a>
  );
}

function TopDate({ timezone }: { timezone: string }) {
  const { i18n } = useTranslation();
  const today = useToday(timezone);
  return (
    <div className="top-date">
      <CalendarDays size={16} aria-hidden="true" />
      <time dateTime={today}>
        {formatDate(today, i18n.language, { weekday: 'long', day: 'numeric', month: 'long' })}
      </time>
    </div>
  );
}

function PageContent({
  page,
  calendar,
  preferences,
  revision,
  onAdd,
  onEdit,
  onView,
  signedIn,
  onSignIn,
}: {
  page: Exclude<Page, 'profile'>;
  calendar?: CalendarSelection;
  preferences: UserPreferences;
  revision: number;
  onAdd?: () => void;
  onEdit: (id: string) => void;
  onView: (id: string) => void;
  signedIn: boolean;
  onSignIn?: () => void;
}) {
  const today = useToday(preferences.timezone);
  const props = { preferences, today, revision, onAdd, onEdit, onView };
  if (page === 'journal') return <Journal {...props} calendar={calendar} />;
  if (page === 'statistics') return <StatisticsPage {...props} calendar={calendar} />;
  if (page === 'teams') return <Teams signedIn={signedIn} onSignIn={onSignIn} />;
  return <Dashboard {...props} calendar={calendar} />;
}
