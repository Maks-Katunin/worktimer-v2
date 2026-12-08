import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';

export function Pagination({
  page,
  pages,
  onChange,
}: {
  page: number;
  pages: number;
  onChange: (page: number) => void;
}) {
  const { t } = useTranslation();
  if (pages < 2) return null;
  return (
    <div className="pagination">
      <button
        type="button"
        className="icon-button"
        aria-label={t('journal.previousPage')}
        disabled={page <= 1}
        onClick={() => onChange(page - 1)}
      >
        <ChevronLeft size={20} />
      </button>
      <span aria-live="polite">{t('journal.page', { page, pages })}</span>
      <button
        type="button"
        className="icon-button"
        aria-label={t('journal.nextPage')}
        disabled={page >= pages}
        onClick={() => onChange(page + 1)}
      >
        <ChevronRight size={20} />
      </button>
    </div>
  );
}
