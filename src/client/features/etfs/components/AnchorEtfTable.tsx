import { Link } from 'react-router-dom';
import { useI18n } from '@/client/lib/i18n';
import { formatMultiple, formatPct } from '@/shared/currency';
import type { EtfsResponse } from '../etf.types';

interface AnchorEtfTableProps {
  etfs: EtfsResponse['etfs'];
}

export function AnchorEtfTable({ etfs }: AnchorEtfTableProps) {
  const { t } = useI18n();

  return (
    <section className="vp-card rounded-2xl overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[840px] text-left border-collapse text-sm">
          <thead>
            <tr
              className="border-b text-xs uppercase tracking-wider"
              style={{ background: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)', color: 'var(--ink-muted)' }}
            >
              <th className="py-3 px-4 font-semibold whitespace-nowrap">ETF / Issuer</th>
              <th className="py-3 px-3 font-semibold whitespace-nowrap">Strategy Style</th>
              <th className="py-3 px-3 font-semibold whitespace-nowrap">Market Scope</th>
              <th className="py-3 px-3 font-semibold text-right whitespace-nowrap">Indexed / Declared</th>
              <th className="py-3 px-3 font-semibold text-right whitespace-nowrap">TER</th>
              <th className="py-3 px-3 font-semibold text-right whitespace-nowrap">AUM</th>
              <th className="py-3 px-3 font-semibold text-right whitespace-nowrap">P/E</th>
              <th className="py-3 px-3 font-semibold text-right whitespace-nowrap">P/B</th>
              <th className="py-3 px-4 font-semibold text-right whitespace-nowrap">1D %</th>
            </tr>
          </thead>
          <tbody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
            {etfs.map((etf) => {
              const strategyKey = `strategy.${etf.strategyType}`;
              const strategyLabel = t(strategyKey);
              return (
              <tr key={etf.ticker} style={{ height: 54 }}>
                <td className="py-3 px-4">
                  <Link to={`/etfs/${etf.ticker}`} className="group block">
                    <span className="font-mono-num font-bold group-hover:underline" style={{ color: 'var(--accent-blue)' }}>
                      {etf.ticker}
                    </span>
                    <div className="text-xs" style={{ color: 'var(--ink-secondary)' }}>
                      {etf.name} · <span style={{ color: 'var(--ink-muted)' }}>{etf.issuer}</span>
                    </div>
                  </Link>
                </td>
                <td className="py-3 px-3 whitespace-nowrap">
                  <span
                    className="inline-flex items-center whitespace-nowrap text-xs font-semibold px-2.5 py-0.5 rounded-full"
                    style={{
                      background: etf.strategyType === 'sector_relative_value' ? 'var(--accent-blue-soft)' : 'var(--positive-soft)',
                      color: etf.strategyType === 'sector_relative_value' ? 'var(--accent-blue)' : 'var(--positive-ink)',
                    }}
                  >
                    {strategyLabel === strategyKey ? etf.strategyType.replace(/_/g, ' ') : strategyLabel}
                  </span>
                </td>
                <td className="py-3 px-3 text-xs whitespace-nowrap" style={{ color: 'var(--ink-secondary)' }}>
                  {etf.regionScope}
                </td>
                <td className="py-3 px-3 text-right font-mono-num text-xs whitespace-nowrap">
                  <span className="font-bold" style={{ color: 'var(--accent-blue)' }}>{etf.indexedHoldingsCount ?? 0}</span>
                  <span style={{ color: 'var(--ink-muted)' }}> / {etf.holdingsCount}</span>
                </td>
                <td className="py-3 px-3 text-right font-mono-num whitespace-nowrap">{etf.terPct.toFixed(2)}%</td>
                <td className="py-3 px-3 text-right font-mono-num whitespace-nowrap">${etf.aumBillionsUsd.toFixed(1)}B</td>
                <td className="py-3 px-3 text-right font-mono-num whitespace-nowrap">{formatMultiple(etf.weightedPe)}</td>
                <td className="py-3 px-3 text-right font-mono-num whitespace-nowrap">{formatMultiple(etf.weightedPb)}</td>
                <td
                  className="py-3 px-4 text-right font-mono-num font-semibold whitespace-nowrap"
                  style={{ color: etf.dayChangePct >= 0 ? 'var(--positive)' : 'var(--negative)' }}
                >
                  {formatPct(etf.dayChangePct)}
                </td>
              </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
