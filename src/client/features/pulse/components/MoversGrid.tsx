import { Link } from 'react-router-dom';
import { TrendingDown, TrendingUp } from 'lucide-react';
import { SectionHeading } from '@/client/components/ui/SectionHeading';
import { EmptyState } from '@/client/components/AsyncState';
import { useI18n } from '@/client/lib/i18n';
import { formatMultiple, formatPct } from '@/shared/currency';
import type { PulseTreemapSecurity } from '@/shared/types';

interface MoversGridProps {
  topGainers: PulseTreemapSecurity[];
  topDecliners: PulseTreemapSecurity[];
  topYielders: PulseTreemapSecurity[];
  deepQuality: PulseTreemapSecurity[];
}

const changeColor = (value: number) => (value >= 0 ? 'var(--positive)' : 'var(--negative)');

export function MoversGrid({ topGainers, topDecliners, topYielders, deepQuality }: MoversGridProps) {
  const { t } = useI18n();

  return (
    <section className="space-y-2.5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <div className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
            {t('pulse.moversEyebrow')}
          </div>
          <h2 className="font-display text-lg font-bold" style={{ color: 'var(--ink-primary)' }}>
            {t('pulse.moversTitle')}
          </h2>
        </div>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        {[
          {
            title: t('pulse.topGainers'),
            icon: TrendingUp,
            accent: 'var(--positive)',
            items: topGainers,
            metric: (s: PulseTreemapSecurity) => formatPct(s.dayChangePct),
            metricColor: (s: PulseTreemapSecurity) => changeColor(s.dayChangePct),
          },
          {
            title: t('pulse.topDecliners'),
            icon: TrendingDown,
            accent: 'var(--negative)',
            items: topDecliners,
            metric: (s: PulseTreemapSecurity) => formatPct(s.dayChangePct),
            metricColor: (s: PulseTreemapSecurity) => changeColor(s.dayChangePct),
          },
          {
            title: t('pulse.topYielders'),
            icon: TrendingUp,
            accent: 'var(--accent-blue)',
            items: topYielders,
            metric: (s: PulseTreemapSecurity) => `${s.shareholderYieldPct.toFixed(2)}%`,
            metricColor: (s: PulseTreemapSecurity) => changeColor(s.shareholderYieldPct),
          },
          {
            title: t('pulse.deepValue'),
            icon: TrendingUp,
            accent: 'var(--accent-ai)',
            items: deepQuality,
            metric: (s: PulseTreemapSecurity) => `${formatMultiple(s.fwdPe)} · F${s.piotroskiFScore}`,
            metricColor: () => 'var(--accent-blue)',
          },
        ].map((card) => {
          const Icon = card.icon;
          return (
            <div key={card.title} className="vp-card rounded-2xl overflow-hidden">
              <SectionHeading
                as="h3"
                variant="cardBar"
                style={{
                  background: 'var(--bg-surface-subtle)',
                  color: 'var(--ink-secondary)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" style={{ color: card.accent }} aria-hidden="true" />
                <span className="truncate">{card.title}</span>
              </SectionHeading>
              <div className="divide-y divide-[var(--border-subtle)]">
                {card.items.length === 0 ? (
                  <div className="px-3.5">
                    <EmptyState message={t('common.empty')} compact />
                  </div>
                ) : (
                  card.items.map((s) => (
                    <Link
                      key={s.shareClassFigi}
                      to={`/stocks/${s.shareClassFigi}`}
                      className="px-3.5 py-2 flex items-center justify-between gap-2 text-xs vp-row-hover transition-colors"
                    >
                      <div className="flex items-center gap-1.5 min-w-0 flex-1">
                        <span className="font-mono-num font-bold shrink-0" style={{ color: 'var(--accent-blue)' }}>
                          {s.primaryListing.localTicker}
                        </span>
                        <span className="truncate min-w-0" style={{ color: 'var(--ink-primary)' }}>
                          {s.name}
                        </span>
                      </div>
                      <span
                        className="font-mono-num font-bold shrink-0 ml-2 whitespace-nowrap"
                        style={{ color: card.metricColor(s) }}
                      >
                        {card.metric(s)}
                      </span>
                    </Link>
                  ))
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
