import { useAuth } from '@/client/lib/auth';
import { useI18n } from '@/client/lib/i18n';
import { usePageTitle } from '@/client/lib/pageTitle';
import { ErrorState, PageSkeleton } from '@/client/components/AsyncState';
import { ValuePrismChart } from '@/client/components/charts/ValuePrismChart';
import { useStockWorkbench } from './useStockWorkbench';
import { FactorRadarCard } from './components/FactorRadarCard';
import { PeersTable } from './components/PeersTable';
import { StockDetailTabs } from './components/StockDetailTabs';
import { StockHeader } from './components/StockHeader';
import { ValueScorecards } from './components/ValueScorecards';
import { ValueTrapCard } from './components/ValueTrapCard';

/**
 * Stock workbench composition root. Data/state live in useStockWorkbench and
 * each visual section is a feature-local component receiving plain props.
 */
export function StockWorkbenchPage() {
  const { t } = useI18n();
  const { watchlistFigis, toggleWatchlist } = useAuth();
  const workbench = useStockWorkbench();
  const {
    detail,
    detailError,
    refetchDetail,
    bars,
    markers,
    sma20,
    sma50,
    range52w,
    benchmarkSeries,
    chartDataStatus,
    barsError,
    refetchBars,
    activeListing,
    range,
    setRange,
    selectedBenchmarkEtf,
    setSelectedBenchmarkEtf,
    setSelectedListingId,
    activeTab,
    setActiveTab,
    hasMoreHistory,
    loadingHistory,
    loadMoreHistory,
  } = workbench;

  const stockTitle =
    detail && activeListing
      ? `${activeListing.localTicker} · ${detail.security.name} · ${t('route.workbench')}`
      : null;
  usePageTitle(stockTitle);

  if (!detail || !activeListing) {
    if (detailError) return <ErrorState message={detailError.message} onRetry={refetchDetail} />;
    return <PageSkeleton />;
  }

  const { security, listings, etfHoldings, valueTrapReport, sectorMedians, factorPercentiles, peers, news, filings } = detail;

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      {/* Left 65% (8 cols) or full width when no Value-Trap report */}
      <div className={`${valueTrapReport ? 'xl:col-span-8' : 'xl:col-span-12'} space-y-6 min-w-0`}>
        <StockHeader
          security={security}
          listings={listings}
          etfHoldings={etfHoldings}
          activeListing={activeListing}
          range52w={range52w}
          watchlisted={watchlistFigis.has(security.shareClassFigi)}
          onToggleWatchlist={toggleWatchlist}
          onSelectListing={setSelectedListingId}
        />

        {/* TradingView Lightweight Charts v5 */}
        {barsError && <ErrorState compact message={barsError.message} onRetry={refetchBars} />}
        <ValuePrismChart
          bars={bars}
          markers={markers}
          currency={activeListing.currency}
          range={range}
          onRangeChange={setRange}
          sma20={sma20}
          sma50={sma50}
          benchmarkSeries={benchmarkSeries}
          availableEtfs={etfHoldings.map((h) => h.etfTicker)}
          selectedBenchmarkEtf={selectedBenchmarkEtf}
          onBenchmarkEtfChange={setSelectedBenchmarkEtf}
          dataStatus={chartDataStatus}
          hasMoreHistory={hasMoreHistory}
          loadingHistory={loadingHistory}
          onLoadMoreHistory={loadMoreHistory}
        />

        <FactorRadarCard security={security} factorPercentiles={factorPercentiles} />

        {/* MSCI 3-Factor Value Scorecard + Piotroski F-Score 9-Signal Matrix */}
        <ValueScorecards security={security} sectorMedians={sectorMedians} />

        <PeersTable security={security} peers={peers} />

        <StockDetailTabs
          news={news}
          filings={filings}
          etfHoldings={etfHoldings}
          activeTab={activeTab}
          onTabChange={setActiveTab}
        />
      </div>

      {/* Right 35% (4 cols): Docked Gemini Value-Trap Card */}
      {valueTrapReport && (
        <aside className="xl:col-span-4 space-y-6 min-w-0">
          <ValueTrapCard report={valueTrapReport} />
        </aside>
      )}
    </div>
  );
}
