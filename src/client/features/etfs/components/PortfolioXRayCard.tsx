import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Layers, PieChart, Globe2 } from 'lucide-react';
import { SectionHeading } from '@/client/components/ui/SectionHeading';
import { StatusAnnouncer } from '@/client/components/ui/StatusAnnouncer';
import { isTranslationKey, useI18n, type TranslationKey } from '@/client/lib/i18n';
import { fetchJson } from '@/client/lib/api';
import { formatMultiple } from '@/shared/currency';
import type { AnchorEtf, PortfolioXRayResult } from '@/shared/types';

interface PortfolioXRayCardProps {
  etfs: AnchorEtf[];
  /** Track B2: one-shot allocation override pushed from the Portfolio Tracker. */
  externalPreset?: { nonce: number; weights: Record<string, number> } | null;
}

const XRAY_PRESETS: Array<{ labelKey: TranslationKey; weights: Record<string, number> }> = [
  { labelKey: 'etfs.xrayPreset.globalCore', weights: { IWVL: 60, AVDV: 40 } },
  { labelKey: 'etfs.xrayPreset.usIntlDeep', weights: { VTV: 50, DFIV: 50 } },
  { labelKey: 'etfs.xrayPreset.enhancedEafe', weights: { VLUE: 45, EFV: 35, AVDV: 20 } },
  {
    labelKey: 'etfs.xrayPreset.equal7',
    weights: { IWVL: 14, XDEV: 14, EFV: 14, VLUE: 15, VTV: 15, DFIV: 14, AVDV: 14 },
  },
];

export function PortfolioXRayCard({ etfs, externalPreset }: PortfolioXRayCardProps) {
  const { t } = useI18n();
  const [weights, setWeights] = useState<Record<string, number>>({
    IWVL: 60,
    XDEV: 0,
    EFV: 0,
    VLUE: 0,
    VTV: 0,
    DFIV: 0,
    AVDV: 40,
  });
  const [result, setResult] = useState<PortfolioXRayResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [xrayError, setXrayError] = useState<string | null>(null);
  const [announcementReady, setAnnouncementReady] = useState(false);
  const hasUserInteractedRef = useRef(false);

  const totalRaw = Object.values(weights).reduce((acc, v) => acc + v, 0);

  useEffect(() => {
    if (!externalPreset) return;
    hasUserInteractedRef.current = true;
    setAnnouncementReady(false);
    const next: Record<string, number> = {};
    for (const etf of etfs) {
      next[etf.ticker] = externalPreset.weights[etf.ticker] ?? 0;
    }
    setWeights(next);
  }, [externalPreset, etfs]);

  useEffect(() => {
    const allocations = Object.entries(weights)
      .filter(([, w]) => w > 0)
      .map(([ticker, weightPct]) => ({ ticker, weightPct }));

    if (allocations.length === 0) {
      setResult(null);
      setLoading(false);
      setAnnouncementReady(false);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => {
      setLoading(true);
      if (hasUserInteractedRef.current) {
        setAnnouncementReady(false);
      }
      fetchJson<PortfolioXRayResult>('/api/etfs/xray', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ allocations }),
        signal: controller.signal,
      })
        .then((data) => {
          if (controller.signal.aborted) return;
          setResult(data);
          setXrayError(null);
          if (hasUserInteractedRef.current) {
            setAnnouncementReady(true);
          }
        })
        .catch((err: unknown) => {
          if (err instanceof Error && err.name === 'AbortError') return;
          setXrayError(err instanceof Error ? err.message : t('etfs.xrayError'));
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, 150);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [weights, t]);

  const applyPreset = (presetWeights: Record<string, number>) => {
    hasUserInteractedRef.current = true;
    setAnnouncementReady(false);
    const next: Record<string, number> = {};
    for (const etf of etfs) {
      next[etf.ticker] = presetWeights[etf.ticker] ?? 0;
    }
    setWeights(next);
  };

  return (
    <section className="vp-card rounded-2xl p-5 space-y-5">
      <StatusAnnouncer visuallyHidden message={announcementReady ? t('etfs.xrayUpdated') : ''} />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <PieChart className="w-4 h-4" style={{ color: 'var(--accent-blue)' }} aria-hidden="true" />
            <h2 className="font-display text-base font-bold" style={{ color: 'var(--ink-primary)' }}>
              {t('etfs.xrayTitle')}
            </h2>
          </div>
          <p className="text-xs mt-0.5" style={{ color: 'var(--ink-muted)' }}>
            {t('etfs.xraySubtitle')}
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {XRAY_PRESETS.map((p) => (
            <button
              key={p.labelKey}
              type="button"
              onClick={() => applyPreset(p.weights)}
              className="inline-flex items-center justify-center px-3 py-1 min-h-[32px] rounded-full border text-xs font-medium cursor-pointer transition-colors hover:border-[var(--brand-cyan)]"
              style={{
                background: 'var(--bg-surface-subtle)',
                borderColor: 'var(--border-default)',
                color: 'var(--ink-secondary)',
              }}
            >
              {t(p.labelKey)}
            </button>
          ))}
        </div>
      </div>

      {/* Allocation Sliders */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 gap-3">
        {etfs.map((etf) => {
          const val = weights[etf.ticker] ?? 0;
          const normPct = totalRaw > 0 ? (val / totalRaw) * 100 : 0;
          const formattedPct = normPct.toFixed(0);
          return (
            <div
              key={etf.ticker}
              className="rounded-lg border p-3 space-y-2"
              style={{
                background: val > 0 ? 'var(--accent-blue-soft)' : 'var(--bg-surface-subtle)',
                borderColor: val > 0 ? 'var(--accent-blue-border)' : 'var(--border-subtle)',
              }}
            >
              <div className="flex items-center justify-between text-xs">
                <span className="font-mono-num font-bold" style={{ color: val > 0 ? 'var(--accent-blue)' : 'var(--ink-primary)' }}>
                  {etf.ticker}
                </span>
                <span className="font-mono-num font-semibold" style={{ color: 'var(--ink-secondary)' }}>
                  {formattedPct}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={val}
                aria-label={t('etfs.allocationWeightLabel', { ticker: etf.ticker })}
                aria-valuetext={t('etfs.allocationWeightValueText', { pct: formattedPct })}
                onChange={(e) => {
                  hasUserInteractedRef.current = true;
                  setAnnouncementReady(false);
                  setWeights((prev) => ({ ...prev, [etf.ticker]: Number(e.target.value) }));
                }}
                className="w-full accent-blue-600 cursor-pointer"
              />
              <div className="text-[11px] font-mono-num flex justify-between" style={{ color: 'var(--ink-muted)' }}>
                <span>TER {etf.terPct.toFixed(2)}%</span>
                <span>P/E {etf.weightedPe.toFixed(1)}x</span>
              </div>
            </div>
          );
        })}
      </div>

      {xrayError && (
        <p role="alert" className="text-xs font-medium" style={{ color: 'var(--negative-ink)' }}>
          {xrayError}
        </p>
      )}

      {/* KPI Strip */}
      {result && (
        <div aria-busy={loading} className="space-y-5">
          <div className={`grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 transition-opacity ${loading ? 'opacity-60' : ''}`}>
            {[
              { key: 'ter', label: t('etfs.xrayKpi.weightedTer'), value: `${result.weightedTerPct.toFixed(2)}%` },
              { key: 'pe', label: t('etfDetail.weightedPe'), value: formatMultiple(result.weightedPe) },
              { key: 'pb', label: t('etfDetail.weightedPb'), value: formatMultiple(result.weightedPb) },
              { key: 'fscore', label: t('etfs.xrayKpi.weightedFScore'), value: `${result.weightedFScore.toFixed(1)} / 9` },
              { key: 'shYield', label: t('peers.colShYield'), value: `${result.weightedShareholderYieldPct.toFixed(2)}%` },
              {
                key: 'top10',
                label: t('etfs.xrayKpi.top10Unique'),
                value: `${result.top10ConcentrationPct.toFixed(1)}% · ${result.uniqueSecuritiesCount}`,
              },
            ].map((kpi) => (
              <div
                key={kpi.key}
                className="rounded-lg border p-3"
                style={{ background: 'var(--bg-surface-subtle)', borderColor: 'var(--border-subtle)' }}
              >
                <div className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
                  {kpi.label}
                </div>
                <div className="font-mono-num text-sm font-bold mt-0.5" style={{ color: 'var(--ink-primary)' }}>
                  {kpi.value}
                </div>
              </div>
            ))}
          </div>

          {/* Look-Through Breakdowns */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Top Look-Through Holdings */}
            <div className="lg:col-span-6 space-y-2.5">
              <SectionHeading
                as="h3"
                variant="subsection"
                className="flex items-center gap-2"
                style={{ color: 'var(--ink-secondary)' }}
              >
                <Layers className="w-3.5 h-3.5" style={{ color: 'var(--accent-blue)' }} aria-hidden="true" />
                {t('etfs.xrayTopHoldings')}
              </SectionHeading>
              <div className="divide-y rounded-lg border overflow-hidden" style={{ borderColor: 'var(--border-subtle)' }}>
                {result.topHoldings.slice(0, 8).map((h) => (
                  <div
                    key={h.securityId}
                    className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                    style={{ background: 'var(--bg-surface-subtle)' }}
                  >
                    <div className="min-w-0">
                      <Link
                        to={`/stocks/${h.shareClassFigi}`}
                        className="font-semibold hover:underline truncate block"
                        style={{ color: 'var(--accent-blue)' }}
                      >
                        <span className="font-mono-num mr-1.5">{h.primaryTicker}</span>
                        <span style={{ color: 'var(--ink-primary)' }}>{h.name}</span>
                      </Link>
                      <div className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                        {h.countryCode} · {(() => {
                          const key = `sector.${h.gicsSector}`;
                          return isTranslationKey(key) ? t(key) : h.gicsSector;
                        })()} ·{' '}
                        {h.contributingEtfs.map((c) => `${c.etfTicker} ${c.contributionPct.toFixed(1)}%`).join(' + ')}
                      </div>
                    </div>
                    <span className="font-mono-num font-bold shrink-0" style={{ color: 'var(--ink-primary)' }}>
                      {h.combinedWeightPct.toFixed(2)}%
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Look-Through Sectors */}
            <div className="lg:col-span-3 space-y-2.5">
              <SectionHeading as="h3" variant="subsection" style={{ color: 'var(--ink-secondary)' }}>
                {t('etfs.xraySectors')}
              </SectionHeading>
              <div className="space-y-2">
                {result.sectorBreakdown.slice(0, 6).map((s) => (
                  <div key={s.sector} className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="truncate pr-2" style={{ color: 'var(--ink-secondary)' }}>
                        {(() => {
                          const key = `sector.${s.sector}`;
                          return isTranslationKey(key) ? t(key) : s.sector;
                        })()}
                      </span>
                      <span className="font-mono-num font-semibold shrink-0">{s.weightPct.toFixed(1)}%</span>
                    </div>
                    <div aria-hidden="true" className="h-2 rounded-full overflow-hidden" style={{ background: 'var(--bg-surface-subtle)' }}>
                      <div
                        className="h-full rounded-full"
                        style={{ width: `${Math.min(100, s.weightPct)}%`, background: 'var(--accent-blue)' }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Look-Through Countries */}
            <div className="lg:col-span-3 space-y-2.5">
              <SectionHeading
                as="h3"
                variant="subsection"
                className="flex items-center gap-1.5"
                style={{ color: 'var(--ink-secondary)' }}
              >
                <Globe2 className="w-3.5 h-3.5" style={{ color: 'var(--positive)' }} aria-hidden="true" />
                {t('etfs.xrayCountries')}
              </SectionHeading>
              <div className="space-y-2">
                {result.countryBreakdown.slice(0, 6).map((c) => (
                  <div key={c.countryCode} className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span style={{ color: 'var(--ink-secondary)' }}>
                        <span className="font-mono-num font-bold mr-1">{c.countryCode}</span>
                        {(() => {
                          const key = `region.${c.region}`;
                          return isTranslationKey(key) ? t(key) : c.region;
                        })()}
                      </span>
                      <span className="font-mono-num font-semibold">{c.weightPct.toFixed(1)}%</span>
                    </div>
                    <div aria-hidden="true" className="h-2 rounded-full overflow-hidden" style={{ background: 'var(--bg-surface-subtle)' }}>
                      <div
                        className="h-full rounded-full"
                        style={{ width: `${Math.min(100, c.weightPct)}%`, background: 'var(--positive)' }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
