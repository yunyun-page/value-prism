import { Link } from 'react-router-dom';
import { useId } from 'react';
import { isTranslationKey, useI18n } from '@/client/lib/i18n';
import { EmptyState } from '@/client/components/AsyncState';
import type { EtfsResponse } from '../etf.types';

interface ConsensusAndRebalancingProps {
  consensusHoldings: EtfsResponse['consensusHoldings'];
  rebalancingDiffs: EtfsResponse['rebalancingDiffs'];
}

export function ConsensusAndRebalancing({ consensusHoldings, rebalancingDiffs }: ConsensusAndRebalancingProps) {
  const { t } = useI18n();
  const consensusHeadingId = useId();
  const rebalancingHeadingId = useId();

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      <section
        aria-labelledby={consensusHeadingId}
        className="lg:col-span-7 rounded-xl border overflow-hidden"
        style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-default)', boxShadow: 'var(--shadow-card)' }}
      >
        <div className="px-5 py-3.5 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
          <h2 id={consensusHeadingId} className="text-base font-bold" style={{ color: 'var(--ink-primary)' }}>
            {t('etfs.consensusTitle')}
          </h2>
        </div>
        <div className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
          {consensusHoldings.length === 0 && <EmptyState message={t('common.empty')} compact />}
          {consensusHoldings.slice(0, 10).map((sec) => (
            <div key={sec.id} className="px-5 py-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <Link to={`/stocks/${sec.shareClassFigi}`} className="font-semibold text-sm hover:underline" style={{ color: 'var(--accent-blue)' }}>
                  <span className="font-mono-num mr-2">{sec.primaryTicker}</span>
                  <span style={{ color: 'var(--ink-primary)' }}>{sec.name}</span>
                </Link>
                <div className="text-xs mt-0.5" style={{ color: 'var(--ink-muted)' }}>
                  {sec.countryCode} · {(() => {
                    const key = `sector.${sec.gicsSector}`;
                    return isTranslationKey(key) ? t(key) : sec.gicsSector;
                  })()} · {t('pulse.metricFScore')}{' '}
                  <span className="font-mono-num font-semibold">{sec.piotroskiFScore}/9</span>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {sec.etfWeights.map((w) => (
                  <span
                    key={w.etfTicker}
                    className="font-mono-num text-xs px-2 py-0.5 rounded border"
                    style={{ background: 'var(--bg-surface-subtle)', borderColor: 'var(--border-subtle)', color: 'var(--ink-secondary)' }}
                  >
                    {w.etfTicker} {w.weightPct.toFixed(2)}%
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>

      <section
        aria-labelledby={rebalancingHeadingId}
        className="lg:col-span-5 rounded-xl border overflow-hidden"
        style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-default)', boxShadow: 'var(--shadow-card)' }}
      >
        <div className="px-5 py-3.5 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
          <h2 id={rebalancingHeadingId} className="text-base font-bold" style={{ color: 'var(--ink-primary)' }}>
            {t('etfs.rebalancingTitle')}
          </h2>
        </div>
        <div className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
          {rebalancingDiffs.length === 0 && <EmptyState message={t('common.empty')} compact />}
          {rebalancingDiffs.map((d) => {
            const positive = d.weightDeltaPct >= 0;
            return (
              <div key={d.id} className="px-5 py-3.5 space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-mono-num font-bold" style={{ color: 'var(--accent-blue)' }}>
                    {d.etfTicker} · {d.changeType.replace('_', ' ')}
                  </span>
                  <span className="font-mono-num" style={{ color: 'var(--ink-muted)' }}>
                    {d.detectedDate}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <Link to={`/stocks/${d.shareClassFigi}`} className="text-sm font-semibold hover:underline">
                    <span className="font-mono-num mr-1.5">{d.primaryTicker}</span>
                    {d.securityName}
                  </Link>
                  <span
                    className="font-mono-num text-sm font-bold"
                    style={{ color: positive ? 'var(--positive)' : 'var(--negative)' }}
                  >
                    {positive ? '+' : ''}
                    {d.weightDeltaPct.toFixed(2)}%
                  </span>
                </div>
                <div className="text-xs" style={{ color: 'var(--ink-muted)' }}>
                  {d.eventCycle} ({d.previousWeightPct.toFixed(2)}% → {d.newWeightPct.toFixed(2)}%)
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
