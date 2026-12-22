import { Link } from 'react-router-dom';
import { useI18n } from '@/client/lib/i18n';
import { useApiResource } from '@/client/lib/useApiResource';
import { formatPct } from '@/shared/currency';
import type { AnchorEtf } from '@/shared/types';
import type { ScreenerRow } from '@/worker/db/repository';

interface KpiStatStripProps {
  topGainer?: ScreenerRow;
  topDecliner?: ScreenerRow;
  topYielder?: ScreenerRow;
}

const labelStyle = { color: 'var(--ink-muted)' } as const;

/**
 * Compact 4-column KPI stat strip (Option B Precision Research Workstation):
 * anchor-ETF breadth + top 1D gainer / decliner + highest shareholder yield.
 */
export function KpiStatStrip({ topGainer, topDecliner, topYielder }: KpiStatStripProps) {
  const { t } = useI18n();
  const { data: ribbonData } = useApiResource<{
    etfs?: Array<Pick<AnchorEtf, 'ticker' | 'priceUsd' | 'dayChangePct' | 'weightedPe'>>;
  }>('/api/anchor-etfs');
  const etfs = ribbonData?.etfs ?? [];
  const upCount = etfs.filter((etf) => etf.dayChangePct >= 0).length;

  const leaders = [
    {
      label: t('pulse.kpiTopGainer'),
      row: topGainer,
      metric: topGainer ? formatPct(topGainer.dayChangePct) : '—',
      metricColor: 'var(--positive)',
    },
    {
      label: t('pulse.kpiTopDecliner'),
      row: topDecliner,
      metric: topDecliner ? formatPct(topDecliner.dayChangePct) : '—',
      metricColor: 'var(--negative)',
    },
    {
      label: t('pulse.topYielders'),
      row: topYielder,
      metric: topYielder ? `${topYielder.shareholderYieldPct.toFixed(2)}%` : '—',
      metricColor: 'var(--accent-blue)',
    },
  ];

  return (
    <section aria-label={t('pulse.kpiSectionLabel')} className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
      {/* KPI 1: Anchor ETF Breadth */}
      <div className="vp-card rounded-2xl px-5 py-4 flex flex-col justify-between gap-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wider min-w-0 leading-tight" style={labelStyle}>
            {t('pulse.kpiBreadth')}
          </span>
          <span
            className="text-[11px] font-mono-num font-bold px-2.5 py-0.5 rounded-full shrink-0 whitespace-nowrap"
            style={{ background: 'var(--positive-soft)', color: 'var(--positive-ink)' }}
          >
            {etfs.length > 0 ? `${upCount}/7 ${t('pulse.kpiUp')}` : '—'}
          </span>
        </div>
        <div className="grid grid-cols-2 gap-x-2 gap-y-1 text-[11px]">
          {etfs.map((etf) => {
            const pos = etf.dayChangePct >= 0;
            return (
              <Link
                key={etf.ticker}
                to={`/etfs/${etf.ticker}`}
                title={`${etf.ticker} · $${etf.priceUsd.toFixed(2)} · ${formatPct(etf.dayChangePct)} · P/E ${etf.weightedPe.toFixed(1)}x`}
                className="inline-flex items-center justify-between gap-1 px-1.5 py-1 min-h-6 rounded vp-row-hover transition-colors min-w-0"
              >
                <span className="font-mono-num font-bold" style={{ color: 'var(--ink-primary)' }}>
                  {etf.ticker}
                </span>
                <span
                  className="font-mono-num font-semibold whitespace-nowrap"
                  style={{ color: pos ? 'var(--positive)' : 'var(--negative)' }}
                >
                  {formatPct(etf.dayChangePct)}
                </span>
              </Link>
            );
          })}
        </div>
      </div>

      {/* KPI 2-4: Top Gainer / Top Decliner / Highest Shareholder Yield */}
      {leaders.map((leader) =>
        leader.row ? (
          <Link
            key={leader.label}
            to={`/stocks/${leader.row.shareClassFigi}`}
            className="vp-card rounded-2xl px-5 py-4 flex flex-col justify-between gap-3 transition-colors hover:border-[var(--brand-cyan)]"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider min-w-0 leading-tight" style={labelStyle}>
                {leader.label}
              </span>
              <span
                className="font-mono-num text-[11px] font-bold px-2.5 py-0.5 rounded-full border shrink-0 whitespace-nowrap"
                style={{
                  background: 'var(--accent-blue-soft)',
                  borderColor: 'var(--accent-blue-border)',
                  color: 'var(--accent-blue-ink)',
                }}
              >
                {leader.row.primaryListing.localTicker} · {leader.row.countryCode}
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-2">
              <span className="font-display text-sm font-bold truncate min-w-0" style={{ color: 'var(--ink-primary)' }}>
                {leader.row.name}
              </span>
              <span
                className="font-mono-num text-xl font-bold shrink-0 whitespace-nowrap tracking-tight"
                style={{ color: leader.metricColor }}
              >
                {leader.metric}
              </span>
            </div>
            <div
              className="flex items-center justify-between gap-2 text-[11px] pt-1.5 border-t"
              style={{ borderColor: 'var(--border-subtle)', color: 'var(--ink-muted)' }}
            >
              <span className="truncate">
                {t(`sector.${leader.row.gicsSector}`) === `sector.${leader.row.gicsSector}`
                  ? leader.row.gicsSector
                  : t(`sector.${leader.row.gicsSector}`)}
              </span>
              <span className="font-mono-num shrink-0 whitespace-nowrap">
                P/E {leader.row.fwdPe.toFixed(1)}x · F{leader.row.piotroskiFScore}/9
              </span>
            </div>
          </Link>
        ) : (
          <div key={leader.label} className="vp-card rounded-2xl px-5 py-4 flex flex-col justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider" style={labelStyle}>
              {leader.label}
            </span>
            <div className="mt-2 font-mono-num text-xl font-bold" style={labelStyle}>
              —
            </div>
          </div>
        ),
      )}
    </section>
  );
}
