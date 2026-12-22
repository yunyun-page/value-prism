import { ErrorState, PageSkeleton } from '@/client/components/AsyncState';
import { ValueTreemap } from '@/client/components/charts/ValueTreemap';
import { useI18n } from '@/client/lib/i18n';
import { usePulse } from './usePulse';
import { BriefingCard } from './components/BriefingCard';
import { CatalystWire } from './components/CatalystWire';
import { FxStrip } from './components/FxStrip';
import { KpiStatStrip } from './components/KpiStatStrip';
import { MoversGrid } from './components/MoversGrid';
import { RecentFilings } from './components/RecentFilings';
import { SessionClocks } from './components/SessionClocks';

/**
 * Pulse (home) feature composition root — Option B Precision Research Workstation
 * (Light) + Option C Obsidian Quantitative Terminal (Dark).
 */
export function PulsePage() {
  const { t } = useI18n();
  const {
    data,
    error,
    refetch,
    catalystFilter,
    setCatalystFilter,
    filteredWire,
    topGainers,
    topDecliners,
    topYielders,
    deepQuality,
  } = usePulse();

  return (
    <>
      <h1 className="sr-only">{t('shell.pulseTitle')}</h1>
      {!data ? (
        error ? (
          <ErrorState message={error.message} onRetry={refetch} />
        ) : (
          <PageSkeleton />
        )
      ) : (
        <div className="space-y-6">
          {/* Integrated Command Status Bar: Exchange Sessions + ECB FX Reference Rates */}
          <div
            className="vp-halftone-cyan rounded-2xl border px-4 sm:px-5 py-3 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5 lg:gap-4"
            style={{
              borderColor: 'var(--border-default)',
              boxShadow: 'var(--shadow-card)',
            }}
          >
            <SessionClocks sessions={data.exchangeSessions} />
            {data.fx && <FxStrip fx={data.fx} />}
          </div>

          {/* KPI Stat Strip: anchor-ETF breadth + 1D leaders + top yielder */}
          <KpiStatStrip
            etfs={data.etfs}
            topGainer={topGainers[0]}
            topDecliner={topDecliners[0]}
            topYielder={topYielders[0]}
          />

          {/* Primary Focal Workspace: Treemap (8-col) + AI Rotation Brief (4-col) */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
            <div className="xl:col-span-8 flex flex-col">
              <ValueTreemap securities={data.treemapSecurities} />
            </div>

            <BriefingCard briefing={data.briefing} />
          </div>

          {/* Market Movers & Value Leaders Matrix */}
          <MoversGrid
            topGainers={topGainers}
            topDecliners={topDecliners}
            topYielders={topYielders}
            deepQuality={deepQuality}
          />

          {/* Bottom Row: High-Signal Catalyst Wire + Primary Filings */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <CatalystWire
              filteredWire={filteredWire}
              catalystFilter={catalystFilter}
              onCatalystFilterChange={setCatalystFilter}
            />
            <RecentFilings filings={data.recentFilings} />
          </div>
        </div>
      )}
    </>
  );
}
