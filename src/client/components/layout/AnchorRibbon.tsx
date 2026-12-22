import { Link } from 'react-router-dom';
import { useApiResource } from '@/client/lib/useApiResource';
import { useI18n } from '@/client/lib/i18n';
import { formatPct } from '@/shared/currency';
import type { AnchorEtf } from '@/shared/types';

export type AnchorRibbonVariant = 'standalone' | 'inline' | 'inline-compact' | 'inline-xs';

export interface AnchorRibbonProps {
  readonly variant?: AnchorRibbonVariant;
}

type RibbonEtf = Pick<AnchorEtf, 'ticker' | 'priceUsd' | 'dayChangePct' | 'weightedPe'>;

/**
 * Unified 36px Anchor-ETF command ribbon rendered directly below the global
 * header on sub-routes (Pulse integrates the 7-ETF breadth directly into its
 * KPI strip). Data comes from /api/anchor-etfs.
 */
export function AnchorRibbon(_props: AnchorRibbonProps) {
  const { t } = useI18n();
  const { data } = useApiResource<{ etfs?: RibbonEtf[] }>('/api/anchor-etfs');
  const etfs = data?.etfs ?? [];

  return (
    <nav
      aria-labelledby="anchor-ribbon-label"
      className="border-b overflow-x-auto overflow-y-hidden scrollbar-none"
      style={{ background: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)' }}
    >
      <div className="max-w-[1560px] mx-auto px-3 sm:px-6 h-10 flex items-center gap-2 xl:gap-3 whitespace-nowrap text-xs">
        <span
          id="anchor-ribbon-label"
          className="text-[11px] font-bold uppercase tracking-wider shrink-0 mr-1"
          style={{ color: 'var(--accent-blue-ink)' }}
        >
          {t('shell.anchorRibbon')}
        </span>
        {etfs.map((etf) => {
          const pos = etf.dayChangePct >= 0;
          return (
            <Link
              key={etf.ticker}
              to={`/etfs/${etf.ticker}`}
              title={`${etf.ticker} · $${etf.priceUsd.toFixed(2)} · ${formatPct(etf.dayChangePct)} · P/E ${etf.weightedPe.toFixed(1)}x`}
              className="inline-flex items-center gap-1.5 shrink-0 px-2.5 py-1 rounded-full border transition-colors hover:border-[var(--brand-cyan)]"
              style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-default)' }}
            >
              <span className="font-mono-num font-bold" style={{ color: 'var(--accent-blue-ink)' }}>
                {etf.ticker}
              </span>
              <span className="font-mono-num" style={{ color: 'var(--ink-secondary)' }}>
                ${etf.priceUsd.toFixed(2)}
              </span>
              <span
                className="font-mono-num font-semibold"
                style={{ color: pos ? 'var(--positive)' : 'var(--negative)' }}
              >
                {formatPct(etf.dayChangePct)}
              </span>
              <span
                className="font-mono-num text-[11px] hidden xl:inline"
                style={{ color: 'var(--ink-muted)' }}
              >
                {etf.weightedPe.toFixed(1)}x
              </span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
