import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { BarChart3, BookOpen, CalendarDays, Clock3, House, Settings2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { formatDate, nowInZone } from '../domain/calendar';
import type { EntryDraft, EntryRecord, UserPreferences } from '../domain/types';
import { Feedback } from '../components/Feedback';
import { Dashboard } from '../features/dashboard/Dashboard';
import { draftForRecord } from '../services/workEntries';
import {
  isFeatureAvailable,
  localFeatures,
  type FeatureId,
} from '../features/registry/featureRegistry';
import { entries, preferences, workEntries } from './dependencies';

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

type Page = 'home' | 'journal' | 'statistics';
const navigation = [
  { page: 'home', href: '#/', icon: House, feature: 'context.personal' },
  { page: 'journal', href: '#/journal', icon: BookOpen, feature: 'journal.personal' },
  { page: 'statistics', href: '#/statistics', icon: BarChart3, feature: 'statistics.personal' },
] satisfies { page: Page; href: string; icon: typeof House; feature: FeatureId }[];
const visibleNavigation = navigation.filter(({ feature }) =>
  isFeatureAvailable(feature, localFeatures),
);

function currentPage(): Page {
  return visibleNavigation.find(({ href }) => href === window.location.hash)?.page ?? 'home';
}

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

export function App() {
  const { t, i18n } = useTranslation();
  const [settings, setSettings] = useState<UserPreferences>();
  const [loadFailure, setLoadFailure] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [page, setPage] = useState(currentPage);
  const [revision, setRevision] = useState(0);
  const [editor, setEditor] = useState<{ initial: EntryDraft; record?: EntryRecord }>();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [activity, setActivity] = useState<{ key: string; error?: boolean }>();
  const [editorLoading, setEditorLoading] = useState(false);
  const openingEditor = useRef(false);
  const main = useRef<HTMLElement>(null);
  const previousPage = useRef(page);

  useEffect(() => {
    let active = true;
    preferences.getUser().then(
      async (value) => {
        if (!active) return;
        await i18n.changeLanguage(value.language);
        if (active) setSettings(value);
      },
      () => {
        if (active) setLoadFailure(true);
      },
    );
    return () => {
      active = false;
    };
  }, [attempt, i18n]);
  useEffect(() => {
    const onRoute = () => setPage(currentPage());
    window.addEventListener('hashchange', onRoute);
    return () => window.removeEventListener('hashchange', onRoute);
  }, []);
  useEffect(() => {
    document.documentElement.lang = i18n.language;
    document.documentElement.dataset.theme = settings?.theme ?? 'system';
    document.title = page === 'home' ? t('app.title') : `${t(`nav.${page}`)} · ${t('app.title')}`;
  }, [i18n.language, page, settings?.theme, t]);
  useEffect(() => {
    if (previousPage.current !== page) {
      previousPage.current = page;
      main.current?.focus({ preventScroll: true });
      window.scrollTo({ top: 0 });
    }
  }, [page]);
  useEffect(() => {
    const channel =
      typeof BroadcastChannel === 'undefined'
        ? undefined
        : new BroadcastChannel('worktimer-v2-local-changes');
    const refresh = () => setRevision((value) => value + 1);
    if (channel) channel.onmessage = refresh;
    const unsubscribe = workEntries.subscribe((event) => {
      refresh();
      channel?.postMessage(event);
    });
    return () => {
      unsubscribe();
      channel?.close();
    };
  }, []);
  useEffect(() => {
    if (!activity || activity.error) return;
    const timeout = window.setTimeout(() => setActivity(undefined), 3500);
    return () => window.clearTimeout(timeout);
  }, [activity]);

  async function openEditor(id?: string) {
    if (!settings || openingEditor.current) return;
    openingEditor.current = true;
    setActivity(undefined);
    setEditorLoading(true);
    try {
      if (id) {
        const record = await entries.get(id);
        if (record) setEditor({ record, initial: draftForRecord(record) });
        else setActivity({ key: 'error.missing', error: true });
      } else setEditor({ initial: await workEntries.newDraft(settings.timezone) });
    } catch {
      setActivity({ key: 'error.load', error: true });
    } finally {
      openingEditor.current = false;
      setEditorLoading(false);
    }
  }

  const add = isFeatureAvailable('workEntry.write', localFeatures)
    ? () => void openEditor()
    : undefined;
  const edit = (id: string) => void openEditor(id);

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
        <a className="brand" href="#/" aria-label={t('app.title')}>
          <span className="brand-mark">
            <Clock3 size={24} strokeWidth={2.3} />
          </span>
          <span>{t('app.name')}</span>
        </a>
        <nav className="navigation" aria-label={t('nav.main')}>
          {visibleNavigation.map(({ page: item, href, icon: Icon }) => (
            <a key={item} href={href} aria-current={page === item ? 'page' : undefined}>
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
          <a className="brand mobile-brand" href="#/" aria-label={t('app.title')}>
            <span className="brand-mark">
              <Clock3 size={20} strokeWidth={2.3} />
            </span>
            <span>{t('app.name')}</span>
          </a>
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
          {settings ? (
            <Suspense fallback={<Feedback state="loading" retry={() => undefined} />}>
              <PageContent
                key={`${page}:${settings.timezone}`}
                page={page}
                preferences={settings}
                revision={revision}
                onAdd={add}
                onEdit={edit}
              />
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
        {editor && settings && (
          <EntryEditor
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
  preferences,
  revision,
  onAdd,
  onEdit,
}: {
  page: Page;
  preferences: UserPreferences;
  revision: number;
  onAdd?: () => void;
  onEdit: (id: string) => void;
}) {
  const today = useToday(preferences.timezone);
  const props = { preferences, today, revision, onAdd, onEdit };
  if (page === 'journal') return <Journal {...props} />;
  if (page === 'statistics') return <StatisticsPage {...props} />;
  return <Dashboard {...props} />;
}
