import { Fragment } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { useI18n } from '@/client/lib/i18n';
import { usePageTitle } from '@/client/lib/pageTitle';
import { useApiResource } from '@/client/lib/useApiResource';
import { ErrorState, PageSkeleton } from '@/client/components/AsyncState';
import type { EtfDetailResponse } from './etfDetail.types';
import { EtfSwitcherHeader } from './components/EtfSwitcherHeader';
import { EtfSummaryCard } from './components/EtfSummaryCard';
import { ExposureBreakdowns } from './components/ExposureBreakdowns';
import { HoldingsTable } from './components/HoldingsTable';
import { RebalancingEvents } from './components/RebalancingEvents';

/**
 * ETF detail feature composition root. Data loading stays in the page
 * (single useApiResource call); sections are feature-local components.
 */
export function EtfDetailPage() {
  const { t } = useI18n();
  const { ticker } = useParams<{ ticker: string }>();
  const url = ticker ? `/api/etfs/${encodeURIComponent(ticker)}` : null;
  const { data, error, refetch } = useApiResource<EtfDetailResponse>(url);

  const etfTitle = data?.etf
    ? `${data.etf.ticker} · ${data.etf.name} · ${t('nav.etfs')}`
    : null;
  usePageTitle(etfTitle);

  if (error) {
    return (
      <Fragment>
        <ErrorState message={error.message} onRetry={refetch} />
        <div className="text-center mt-4">
          <Link to="/etfs" className="inline-flex items-center gap-1.5 text-sm font-semibold hover:underline" style={{ color: 'var(--accent-blue)' }}>
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            {t('etfDetail.backToList')}
          </Link>
        </div>
      </Fragment>
    );
  }

  if (!data) {
    return <PageSkeleton />;
  }

  const { etf, sectorBreakdown, countryBreakdown, holdings, rebalancingDiffs, peerEtfs } = data;

  return (
    <div className="space-y-5">
      {/* Breadcrumb & 7-ETF Quick Switcher */}
      <EtfSwitcherHeader activeTicker={etf.ticker} peerEtfs={peerEtfs} />

      {/* ETF Header Summary Card */}
      <EtfSummaryCard etf={etf} />

      {/* Exposure Breakdowns: GICS Sector + Developed Country */}
      <ExposureBreakdowns sectorBreakdown={sectorBreakdown} countryBreakdown={countryBreakdown} />

      {/* Constituent Holdings Table */}
      <HoldingsTable ticker={etf.ticker} holdings={holdings} />

      {/* Rebalancing Diffs for this ETF */}
      <RebalancingEvents ticker={etf.ticker} diffs={rebalancingDiffs} />
    </div>
  );
}
