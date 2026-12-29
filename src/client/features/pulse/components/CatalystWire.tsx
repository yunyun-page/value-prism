import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Filter } from 'lucide-react';
import { ExternalSourceLink, formatNewsSourceContext } from '@/client/components/ExternalSourceLink';
import { isTranslationKey, useI18n } from '@/client/lib/i18n';
import { EmptyState } from '@/client/components/AsyncState';
import { AiProvenanceBadge } from '@/client/components/compliance/AiProvenanceBadge';
import { StatusAnnouncer } from '@/client/components/ui/StatusAnnouncer';
import { StatusBadge } from '@/client/components/ui/StatusBadge';
import type { CatalystType, NewsEventCluster } from '@/shared/types';
import { CATALYST_FILTERS } from '../pulse.constants';

interface CatalystWireProps {
  filteredWire: NewsEventCluster[];
  catalystFilter: 'all' | CatalystType;
  onCatalystFilterChange: (next: 'all' | CatalystType) => void;
}

export function CatalystWire({ filteredWire, catalystFilter, onCatalystFilterChange }: CatalystWireProps) {
  const { locale, t } = useI18n();
  const enLang = locale === 'ko' ? 'en' : undefined;
  const interactedRef = useRef(false);
  const [announcement, setAnnouncement] = useState('');

  const formatCatalyst = (catalystType: string) => {
    const key = `catalyst.${catalystType}`;
    return isTranslationKey(key) ? t(key) : catalystType.replace(/_/g, ' ');
  };

  useEffect(() => {
    if (!interactedRef.current) return;
    setAnnouncement(t('pulse.catalystResultsSummary', { count: filteredWire.length }));
  }, [filteredWire, catalystFilter, t]);

  return (
    <section className="lg:col-span-8 vp-card rounded-2xl overflow-hidden">
      <div
        className="vp-halftone-cyan flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b"
        style={{ borderColor: 'var(--border-default)' }}
      >
        <div>
          <div className="text-[11px] font-bold uppercase tracking-wider mb-0.5" style={{ color: 'var(--accent-blue)' }}>
            {t('pulse.catalystEyebrow')}
          </div>
          <div className="flex items-center gap-2">
            <Filter className="w-4 h-4" style={{ color: 'var(--accent-blue)' }} aria-hidden="true" />
            <h2 className="font-display text-base font-bold" style={{ color: 'var(--ink-primary)' }}>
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
              onClick={() => {
                interactedRef.current = true;
                onCatalystFilterChange(f.id);
              }}
              className="px-3 py-1.5 min-h-[32px] rounded-full text-xs font-semibold cursor-pointer border transition-colors"
              style={{
                background: catalystFilter === f.id ? 'var(--brand-cobalt)' : 'var(--bg-surface)',
                borderColor: catalystFilter === f.id ? 'var(--brand-cobalt)' : 'var(--border-control)',
                color: catalystFilter === f.id ? '#FFFFFF' : 'var(--ink-secondary)',
              }}
            >
              {f.id === 'all' ? t('wire.allCatalysts') : formatCatalyst(f.id)}
            </button>
          ))}
        </div>
      </div>

      <div className="divide-y divide-[var(--border-subtle)]">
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
                  className="inline-flex items-center min-h-[44px] sm:min-h-[24px] font-mono-num text-xs font-bold px-2.5 py-0.5 rounded-full border hover:underline"
                  style={{
                    background: 'var(--accent-blue-soft)',
                    borderColor: 'var(--accent-blue-border)',
                    color: 'var(--accent-blue-ink)',
                  }}
                >
                  {cluster.primaryTicker} · {cluster.countryCode}
                </Link>
                <StatusBadge
                  tone={cluster.fundamentalImpact}
                  label={formatCatalyst(cluster.catalystType)}
                  srLabel={t(`impact.${cluster.fundamentalImpact}`)}
                  className="uppercase"
                />
              </div>
              <AiProvenanceBadge provenance={cluster.aiProvenance} />
            </div>

            <h3 className="text-[14px] font-bold leading-snug" style={{ color: 'var(--ink-primary)' }} lang={enLang}>
              <Link to={`/stocks/${cluster.shareClassFigi}`} className="hover:underline">
                {cluster.englishHeadline}
              </Link>
            </h3>

            <ul className="space-y-1 text-[13px] leading-relaxed list-disc pl-5" style={{ color: 'var(--ink-secondary)' }} lang={enLang}>
              {cluster.aiSummaryBullets.map((b) => (
                <li key={b}>{b}</li>
              ))}
            </ul>

            <div className="flex flex-wrap items-center gap-3 pt-0.5 text-xs" style={{ color: 'var(--ink-muted)' }}>
              {cluster.sources.map((src) => (
                <ExternalSourceLink
                  key={src.id}
                  href={src.canonicalUrl}
                  label={`${src.sourceDomain} (${src.language.toUpperCase()})`}
                  context={formatNewsSourceContext(cluster.primaryTicker, cluster.englishHeadline)}
                  className="inline-flex items-center gap-1 min-h-[44px] sm:min-h-[24px] text-xs font-medium hover:underline"
                />
              ))}
              <span className="font-mono-num">{cluster.lastUpdatedAt.slice(0, 16).replace('T', ' ')} UTC</span>
            </div>
          </article>
        ))}
      </div>
      <StatusAnnouncer message={announcement} visuallyHidden />
    </section>
  );
}
