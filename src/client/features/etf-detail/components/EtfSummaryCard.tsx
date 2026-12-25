import { Link } from 'react-router-dom';
import { SlidersHorizontal } from 'lucide-react';
import { isTranslationKey, useI18n } from '@/client/lib/i18n';
import { formatMultiple, formatPct } from '@/shared/currency';
import type { EtfDetailResponse } from '../etfDetail.types';

interface EtfSummaryCardProps {
  etf: EtfDetailResponse['etf'];
}

export function EtfSummaryCard({ etf }: EtfSummaryCardProps) {
  const { t } = useI18n();
  const pos = etf.dayChangePct >= 0;

  const strategyKey = `strategy.${etf.strategyType}`;
  const strategyLabel = isTranslationKey(strategyKey)
    ? t(strategyKey)
    : etf.strategyType.replace(/_/g, ' ');

  return (
    <section className="vp-card rounded-2xl p-5 space-y-4">
      <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-4">
        <div className="space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono-num text-sm font-bold px-2.5 py-0.5 rounded" style={{ background: 'var(--accent-blue-soft)', color: 'var(--accent-blue)' }}>
              {etf.ticker}
            </span>
            <span className="inline-flex items-center whitespace-nowrap text-xs font-semibold px-2.5 py-0.5 rounded-full" style={{ background: 'var(--positive-soft)', color: 'var(--positive-ink)' }}>
              {strategyLabel}
            </span>
            <span className="text-xs font-medium" style={{ color: 'var(--ink-muted)' }}>
              {etf.issuer} · {etf.rebalanceFreq}
            </span>
          </div>
          <h1 className="font-display text-2xl font-extrabold" style={{ color: 'var(--ink-primary)' }}>
            {etf.name}
          </h1>
          <p className="text-xs" style={{ color: 'var(--ink-secondary)' }}>
            {t('etfDetail.benchmark')} <strong>{etf.indexName}</strong> · {t('etfDetail.scope')} {etf.regionScope}
          </p>
        </div>

        <div className="flex flex-col items-start md:items-end gap-2 shrink-0">
          <div className="text-left md:text-right">
            <div className="font-mono-num text-3xl font-bold">${etf.priceUsd.toFixed(2)}</div>
            <div className="font-mono-num text-sm font-bold" style={{ color: pos ? 'var(--positive)' : 'var(--negative)' }}>
              {formatPct(etf.dayChangePct)}
            </div>
          </div>
          <Link
            to={`/screener?etfs=${etf.ticker}`}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-semibold text-white transition-opacity hover:opacity-90"
            style={{ background: 'var(--brand-cobalt)' }}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
            {t('etfDetail.openInScreener')}
          </Link>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-3 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
        {[
          { label: t('etfDetail.expenseRatio'), value: `${etf.terPct.toFixed(2)}%` },
          { label: t('etfDetail.aum'), value: `$${etf.aumBillionsUsd.toFixed(2)}B` },
          { label: t('etfDetail.weightedPe'), value: formatMultiple(etf.weightedPe) },
          { label: t('etfDetail.weightedPb'), value: formatMultiple(etf.weightedPb) },
          { label: t('etfDetail.indexedDeclared'), value: `${etf.indexedHoldingsCount} / ${etf.holdingsCount}` },
        ].map((kpi) => (
          <div key={kpi.label} className="rounded-lg p-3 border" style={{ background: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)' }}>
            <div className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
              {kpi.label}
            </div>
            <div className="font-mono-num text-base font-bold mt-0.5" style={{ color: 'var(--ink-primary)' }}>
              {kpi.value}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
