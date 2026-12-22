import { Link } from 'react-router-dom';
import { ExternalLink, FileCheck2 } from 'lucide-react';
import { useI18n } from '@/client/lib/i18n';
import { EmptyState } from '@/client/components/AsyncState';
import type { WireResponse } from '../wire.types';

interface WireFilingsListProps {
  data: WireResponse;
  loading?: boolean;
}

export function WireFilingsList({ data, loading = false }: WireFilingsListProps) {
  const { t } = useI18n();
  const formatRegime = (regime: string) => {
    const key = `regime.${regime}`;
    const label = t(key);
    return label === key ? regime.replace(/_/g, ' ') : label;
  };

  return (
    <section
      className="lg:col-span-5 vp-card rounded-2xl p-5 space-y-4"
      style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-default)', boxShadow: 'var(--shadow-card)' }}
    >
      <div className="flex items-center gap-2">
        <FileCheck2 className="w-4 h-4" style={{ color: 'var(--positive)' }} aria-hidden="true" />
        <h2 className="font-display text-base font-bold">
          {t('wire.officialFilings')} ({data.filingsTotal ?? data.filings.length})
          {(data.filingsTotal ?? data.filings.length) > data.filings.length && (
            <span className="font-mono-num text-xs font-medium" style={{ color: 'var(--ink-muted)' }}>
              {' '}· showing {data.filings.length}
            </span>
          )}
        </h2>
      </div>

      <div className="space-y-3">
        {loading && data.filings.length === 0 && (
          <div className="space-y-3 animate-pulse" role="status" aria-label="Loading regulatory filings">
            {[0, 1, 2].map((idx) => (
              <div
                key={idx}
                className="rounded-lg border p-4 space-y-2"
                style={{ background: 'var(--bg-surface-subtle)', borderColor: 'var(--border-subtle)' }}
              >
                <div className="h-3.5 w-32 rounded" style={{ background: 'var(--bg-surface-hover)' }} />
                <div className="h-4 w-3/4 rounded" style={{ background: 'var(--bg-surface-hover)' }} />
                <div className="h-3 w-full rounded" style={{ background: 'var(--bg-surface-hover)' }} />
              </div>
            ))}
          </div>
        )}
        {!loading && data.filings.length === 0 && <EmptyState message={t('common.empty')} compact />}
        {data.filings.map((f) => (
          <div key={f.id} className="rounded-lg border p-4 space-y-2" style={{ background: 'var(--bg-surface-subtle)', borderColor: 'var(--border-subtle)' }}>
            <div className="flex items-center justify-between text-xs">
              <span className="font-mono-num font-bold" style={{ color: 'var(--accent-blue)' }}>
                {formatRegime(f.regime)} · {f.docCode}
              </span>
              <Link to={`/stocks/${f.shareClassFigi}`} className="font-mono-num font-bold hover:underline">
                {f.primaryTicker} ({f.countryCode})
              </Link>
            </div>
            <div className="text-sm font-bold leading-snug">{f.title}</div>
            <p className="text-xs leading-relaxed" style={{ color: 'var(--ink-secondary)' }}>
              {f.aiSummary}
            </p>
            <div className="flex items-center justify-between pt-1">
              <a
                href={f.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs font-medium hover:underline"
                style={{ color: 'var(--accent-blue)' }}
              >
                <ExternalLink className="w-3 h-3" aria-hidden="true" />
                {t('wire.officialSource')}
              </a>
              <span className="font-mono-num text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                {f.filedAt.slice(0, 10)}
              </span>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
