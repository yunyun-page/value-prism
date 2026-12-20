import { Link } from 'react-router-dom';
import { ExternalLink, Filter } from 'lucide-react';
import { useI18n } from '@/client/lib/i18n';
import { EmptyState } from '@/client/components/AsyncState';
import { AiProvenanceBadge } from '@/client/components/compliance/AiProvenanceBadge';
import type { CatalystType, NewsEventCluster } from '@/shared/types';
import { CATALYST_FILTERS } from '../pulse.constants';

interface CatalystWireProps {
  filteredWire: NewsEventCluster[];
  catalystFilter: 'all' | CatalystType;
  onCatalystFilterChange: (next: 'all' | CatalystType) => void;
}

export function CatalystWire({ filteredWire, catalystFilter, onCatalystFilterChange }: CatalystWireProps) {
  const { t } = useI18n();

  return (
    <section className="lg:col-span-8 vp-card rounded-lg overflow-hidden">
      <div
        className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b"
        style={{ background: 'var(--bg-surface-subtle)', borderColor: 'var(--border-subtle)' }}
      >
        <div>
          <div className="text-[11px] font-bold uppercase tracking-wider mb-0.5" style={{ color: 'var(--ink-muted)' }}>
            {t('pulse.catalystEyebrow')}
          </div>
          <div className="flex items-center gap-2">
            <Filter className="w-4 h-4" style={{ color: 'var(--accent-blue)' }} aria-hidden="true" />
            <h2 className="text-base font-bold" style={{ color: 'var(--ink-primary)' }}>
              {t('pulse.catalysts')}
            </h2>
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {CATALYST_FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              aria-pressed={catalystFilter === f.id}
              onClick={() => onCatalystFilterChange(f.id)}
              className="px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer border transition-colors"
              style={{
                background: catalystFilter === f.id ? 'var(--accent-blue-soft)' : 'var(--bg-surface)',
                borderColor: catalystFilter === f.id ? 'var(--accent-blue-border)' : 'var(--border-default)',
                color: catalystFilter === f.id ? 'var(--accent-blue-ink)' : 'var(--ink-secondary)',
              }}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      <div className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
        {filteredWire.length === 0 && (
          <div className="px-4 py-6">
            <EmptyState message={t('common.empty')} compact />
          </div>
        )}
        {filteredWire.map((cluster) => (
          <article key={cluster.id} className="px-4 py-3.5 space-y-2 vp-row-hover transition-colors">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <Link
                  to={`/stocks/${cluster.shareClassFigi}`}
                  className="font-mono-num text-xs font-bold px-2 py-0.5 rounded border hover:underline"
                  style={{
                    background: 'var(--accent-blue-soft)',
                    borderColor: 'var(--accent-blue-border)',
                    color: 'var(--accent-blue-ink)',
                  }}
                >
                  {cluster.primaryTicker} · {cluster.countryCode}
                </Link>
                <span
                  className="text-xs font-semibold px-2 py-0.5 rounded uppercase"
                  style={{
                    background: cluster.fundamentalImpact === 'negative' ? 'var(--negative-soft)' : 'var(--positive-soft)',
                    color: cluster.fundamentalImpact === 'negative' ? 'var(--negative-ink)' : 'var(--positive-ink)',
                  }}
                >
                  {cluster.catalystType.replace('_', ' ')}
                </span>
              </div>
              <AiProvenanceBadge provenance={cluster.aiProvenance} />
            </div>

            <h3 className="text-[14px] font-bold leading-snug" style={{ color: 'var(--ink-primary)' }}>
              <Link to={`/stocks/${cluster.shareClassFigi}`} className="hover:underline">
                {cluster.englishHeadline}
              </Link>
            </h3>

            <ul className="space-y-1 text-[13px] leading-relaxed list-disc pl-5" style={{ color: 'var(--ink-secondary)' }}>
              {cluster.aiSummaryBullets.map((b) => (
                <li key={b}>{b}</li>
              ))}
            </ul>

            <div className="flex flex-wrap items-center gap-3 pt-0.5 text-xs" style={{ color: 'var(--ink-muted)' }}>
              {cluster.sources.map((src) => (
                <a
                  key={src.id}
                  href={src.canonicalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 hover:underline font-medium"
                  style={{ color: 'var(--accent-blue)' }}
                >
                  <ExternalLink className="w-3 h-3" aria-hidden="true" />
                  {src.sourceDomain} ({src.language.toUpperCase()})
                </a>
              ))}
              <span className="font-mono-num">{cluster.lastUpdatedAt.slice(0, 16).replace('T', ' ')} UTC</span>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
