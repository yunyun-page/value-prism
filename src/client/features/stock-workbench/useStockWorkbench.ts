import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useApiResource } from '@/client/lib/useApiResource';
import type { StockBarsResponse, StockDetailResponse, StockDetailTab } from './stock.types';

/**
 * Stock workbench data + UI state, preserved from the original page component:
 * detail/bars fetches via useApiResource, listing selection reset on figi change,
 * and the bars query-parameter assembly are unchanged.
 */
export function useStockWorkbench() {
  const { figi } = useParams<{ figi: string }>();

  const detailUrl = figi ? `/api/stocks/${encodeURIComponent(figi)}` : null;
  const { data: detail, error: detailError, refetch: refetchDetail } =
    useApiResource<StockDetailResponse>(detailUrl);
  const [selectedListingId, setSelectedListingId] = useState<string>('');
  const [range, setRange] = useState<'1M' | '3M' | '6M' | '1Y'>('6M');
  const [selectedBenchmarkEtf, setSelectedBenchmarkEtf] = useState('');
  const [activeTab, setActiveTab] = useState<StockDetailTab>('news');

  useEffect(() => {
    setSelectedListingId('');
  }, [figi]);

  const barsParams = new URLSearchParams({ range });
  if (selectedListingId) barsParams.set('listingId', selectedListingId);
  if (selectedBenchmarkEtf) barsParams.set('benchmarkEtf', selectedBenchmarkEtf);
  const barsUrl = figi ? `/api/stocks/${encodeURIComponent(figi)}/bars?${barsParams.toString()}` : null;
  const { data: barsData, error: barsError, refetch: refetchBars } = useApiResource<StockBarsResponse>(barsUrl);
  const bars = barsData?.bars ?? [];
  const markers = barsData?.markers ?? [];
  const sma20 = barsData?.sma20 ?? [];
  const sma50 = barsData?.sma50 ?? [];
  const range52w = barsData?.range52w ?? null;
  const benchmarkSeries = barsData?.benchmarkSeries ?? null;
  const chartDataStatus = barsData?.dataStatus ?? null;

  const defaultPrimaryListing = detail ? (detail.listings.find((l) => l.isPrimary) ?? detail.listings[0]) : null;
  const activeListingId = selectedListingId || defaultPrimaryListing?.id || '';
  const activeListing = detail
    ? (detail.listings.find((l) => l.id === activeListingId) ?? defaultPrimaryListing!)
    : null;

  return {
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
  };
}
