import type { CalendarSelection } from '../../app/App';
import { useMemo, useState } from 'react';
import { ClipboardList, Plus, Search, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useRecords } from '../../app/useRecords';
import { calculateStatistics, selectRecords } from '../../domain/statistics';
import { PERSONAL, type UserPreferences } from '../../domain/types';
import { PeriodPicker, usePeriod } from '../../components/PeriodPicker';
import { EntryList } from '../../components/EntryList';
import { Feedback } from '../../components/Feedback';
import { Pagination } from '../../components/Pagination';
import { Summary } from '../../components/Summary';

const pageSize = 12;

export function Journal({
  preferences,
  today,
  calendar,
  revision,
  onAdd,
  onEdit,
  onView,
}: {
  preferences: UserPreferences;
  today: string;
  calendar?: CalendarSelection;
  revision: number;
  onAdd?: () => void;
  onEdit: (id: string) => void;
  onView: (id: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const [query, setQuery] = useState('');
  const [pagination, setPagination] = useState({ key: '', page: 1 });
  const period = usePeriod(
    today,
    preferences.weekStart,
    calendar?.period ?? 'all',
    calendar?.anchor,
  );
  const { result, retry } = useRecords(period.range, revision, period.valid);
  const records = useMemo(
    () =>
      result?.state === 'ready'
        ? selectRecords(result.records, { context: PERSONAL, query, locale: i18n.language })
        : [],
    [result, query, i18n.language],
  );
  const stats = useMemo(() => calculateStatistics(records.map(({ entry }) => entry)), [records]);
  const key = JSON.stringify([period.range, query]);
  const pages = Math.max(1, Math.ceil(records.length / pageSize));
  const page = pagination.key === key ? Math.min(pagination.page, pages) : 1;
  const visible = records.slice((page - 1) * pageSize, page * pageSize);

  return (
    <>
      <section className="welcome">
        <div>
          <h1>{t('journal.title')}</h1>
        </div>
        {onAdd && (
          <button type="button" className="button button--primary welcome-action" onClick={onAdd}>
            <Plus size={20} />
            {t('action.add')}
          </button>
        )}
      </section>
      <PeriodPicker value={period} />
      <div className="panel search-panel">
        <label className="search-field">
          <Search size={18} aria-hidden="true" />
          <span className="sr-only">{t('journal.search')}</span>
          <input
            type="search"
            placeholder={t('journal.placeholder')}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        {query && (
          <button
            type="button"
            className="icon-button"
            aria-label={t('action.reset')}
            onClick={() => setQuery('')}
          >
            <X size={18} />
          </button>
        )}
      </div>
      {period.valid &&
        (result?.state === 'ready' ? (
          <>
            <div className="panel journal-summary">
              <Summary stats={stats} format={preferences.durationFormat} />
            </div>
            <section className="panel journal-list" aria-labelledby="journal-results">
              <div className="section-heading">
                <h2 id="journal-results">
                  {t(query.trim() ? 'journal.searchMatch' : 'journal.results')}
                </h2>
                <span className="result-count">
                  {t('journal.count', { count: records.length })}
                </span>
              </div>
              {visible.length ? (
                <EntryList
                  records={visible}
                  format={preferences.durationFormat}
                  onEdit={onEdit}
                  onView={onView}
                />
              ) : (
                <div className="empty-state">
                  <span className="empty-icon">
                    <ClipboardList size={24} aria-hidden="true" />
                  </span>
                  <h3>{t('journal.emptyTitle')}</h3>
                  <p>{t('journal.emptyBody')}</p>
                </div>
              )}
              <Pagination
                page={page}
                pages={pages}
                onChange={(next) => setPagination({ key, page: next })}
              />
            </section>
          </>
        ) : (
          <Feedback state={result?.state === 'error' ? 'error' : 'loading'} retry={retry} />
        ))}
    </>
  );
}
