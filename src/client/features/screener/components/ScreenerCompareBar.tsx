import { Link } from 'react-router-dom';
import { GitCompareArrows } from 'lucide-react';
import { useI18n } from '@/client/lib/i18n';

interface ScreenerCompareBarProps {
  compareFigis: string[];
  onClear: () => void;
}

export function ScreenerCompareBar({ compareFigis, onClear }: ScreenerCompareBarProps) {
  const { t } = useI18n();

  if (compareFigis.length === 0) return null;

  return (
    <div
      className="sticky bottom-4 z-30 rounded-xl border px-4 py-3 flex flex-wrap items-center justify-between gap-3"
      style={{
        background: 'var(--bg-surface)',
        borderColor: 'var(--accent-blue-border)',
        boxShadow: '0 10px 30px rgba(15, 23, 42, 0.18)',
      }}
    >
      <div className="flex items-center gap-2 text-xs font-semibold" style={{ color: 'var(--ink-primary)' }}>
        <GitCompareArrows className="w-4 h-4" style={{ color: 'var(--accent-blue)' }} aria-hidden="true" />
        <span>
          {compareFigis.length} / 4 selected for Side-by-Side Comparison
          {compareFigis.length < 2 ? ' (select at least 2)' : ''}
        </span>
      </div>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onClear}
          className="px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer"
          style={{ background: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)', color: 'var(--ink-secondary)' }}
        >
          Clear
        </button>
        {compareFigis.length >= 2 && (
          <Link
            to={`/compare?figis=${encodeURIComponent(compareFigis.join(','))}`}
            className="vp-btn-primary inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-semibold"
          >
            <GitCompareArrows className="w-3.5 h-3.5" aria-hidden="true" />
            {t('screener.compareSelected')} ({compareFigis.length})
          </Link>
        )}
      </div>
    </div>
  );
}
