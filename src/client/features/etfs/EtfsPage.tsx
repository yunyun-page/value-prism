import { useI18n } from '@/client/lib/i18n';
import { ErrorState, PageSkeleton } from '@/client/components/AsyncState';
import { useEtfsPage } from './useEtfsPage';
import { AnchorEtfTable } from './components/AnchorEtfTable';
import { ConsensusAndRebalancing } from './components/ConsensusAndRebalancing';
import { OverlapMatrix } from './components/OverlapMatrix';
import { PortfolioXRayCard } from './components/PortfolioXRayCard';
import { SectorExposure } from './components/SectorExposure';

/**
 * Etfs feature composition root. Data/interaction state live in useEtfsPage;
 * PortfolioXRayCard is feature-local here (single consumer: this page).
 */
export function EtfsPage() {
  const { t } = useI18n();
  const {
    data,
    etfsError,
    refetchEtfs,
    overlap,
    overlapError,
    refetchOverlap,
    overlapMode,
    setOverlapMode,
    selectedPair,
    setSelectedPair,
  } = useEtfsPage();

  if (!data) {
    if (etfsError) return <ErrorState message={etfsError.message} onRetry={refetchEtfs} />;
    return <PageSkeleton />;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-extrabold" style={{ color: 'var(--ink-primary)' }}>
          {t('etfs.title')}
        </h1>
        <p className="text-sm mt-0.5" style={{ color: 'var(--ink-muted)' }}>
          {t('etfs.subtitle')}
        </p>
      </div>

      {/* 7 Anchor ETFs Comparison Table */}
      <AnchorEtfTable etfs={data.etfs} />

      {/* Interactive Portfolio X-Ray */}
      <PortfolioXRayCard etfs={data.etfs} />

      {/* 7x7 Pairwise ETF Overlap Heatmap Matrix */}
      {!overlap && overlapError && (
        <ErrorState compact message={overlapError.message} onRetry={refetchOverlap} />
      )}
      {overlap && (
        <OverlapMatrix
          overlap={overlap}
          overlapMode={overlapMode}
          onOverlapModeChange={setOverlapMode}
          selectedPair={selectedPair}
          onSelectedPairChange={setSelectedPair}
        />
      )}

      {/* Sector-Neutral (IWVL/VLUE) vs Deep Value (DFIV/EFV) Sector Exposure */}
      <SectorExposure sectorBreakdownByEtf={data.sectorBreakdownByEtf} />

      {/* Consensus Global Value Overlap + Rebalancing Diffs */}
      <ConsensusAndRebalancing
        consensusHoldings={data.consensusHoldings}
        rebalancingDiffs={data.rebalancingDiffs}
      />
    </div>
  );
}
