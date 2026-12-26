import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useApiResource } from '@/client/lib/useApiResource';
import { fetchJson } from '@/client/lib/api';
import type { ChartEventMarker, DailyBar, SmaPoint } from '@/shared/types';
import type { StockBarsResponse, StockDetailResponse, StockDetailTab } from './stock.types';

interface HistoryPageState {
  bars: DailyBar[];
  markers: ChartEventMarker[];
  sma20: SmaPoint[];
  sma50: SmaPoint[];
  hasMore: boolean;
}

const EMPTY_HISTORY: HistoryPageState = {
  bars: [],
  markers: [],
  sma20: [],
  sma50: [],
  hasMore: true,
};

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
  const baseBars = useMemo(() => barsData?.bars ?? [], [barsData]);
  const baseMarkers = useMemo(() => barsData?.markers ?? [], [barsData]);
  const baseSma20 = useMemo(() => barsData?.sma20 ?? [], [barsData]);
  const baseSma50 = useMemo(() => barsData?.sma50 ?? [], [barsData]);
  const range52w = barsData?.range52w ?? null;
  const benchmarkSeries = barsData?.benchmarkSeries ?? null;
  const chartDataStatus = barsData?.dataStatus ?? null;

  // Track C3: incrementally prepend older bars when the chart scrolls to its left edge.
  const historyKey = `${figi ?? ''}|${selectedListingId}|${range}|${selectedBenchmarkEtf}`;
  const historyKeyRef = useRef(historyKey);
  const [historyPage, setHistoryPage] = useState<HistoryPageState>(EMPTY_HISTORY);
  const [loadingHistory, setLoadingHistory] = useState(false);

  useEffect(() => {
    historyKeyRef.current = historyKey;
    setHistoryPage(EMPTY_HISTORY);
    setLoadingHistory(false);
  }, [historyKey]);

  const bars = useMemo(() => {
    if (historyPage.bars.length === 0) return baseBars;
    const byTs = new Map<number, DailyBar>();
    for (const bar of historyPage.bars) byTs.set(bar.timestampSec, bar);
    for (const bar of baseBars) byTs.set(bar.timestampSec, bar);
    return [...byTs.values()].sort((a, b) => a.timestampSec - b.timestampSec);
  }, [baseBars, historyPage.bars]);

  const markers = useMemo(() => {
    if (historyPage.markers.length === 0) return baseMarkers;
    const byKey = new Map<string, ChartEventMarker>();
    for (const marker of [...historyPage.markers, ...baseMarkers]) {
      byKey.set(`${marker.time}-${marker.category}`, marker);
    }
    return [...byKey.values()].sort((a, b) => a.time - b.time);
  }, [baseMarkers, historyPage.markers]);

  const sma20 = useMemo(() => {
    if (historyPage.sma20.length === 0) return baseSma20;
    const byTs = new Map<number, SmaPoint>();
    for (const point of [...historyPage.sma20, ...baseSma20]) byTs.set(point.timestampSec, point);
    return [...byTs.values()].sort((a, b) => a.timestampSec - b.timestampSec);
  }, [baseSma20, historyPage.sma20]);

  const sma50 = useMemo(() => {
    if (historyPage.sma50.length === 0) return baseSma50;
    const byTs = new Map<number, SmaPoint>();
    for (const point of [...historyPage.sma50, ...baseSma50]) byTs.set(point.timestampSec, point);
    return [...byTs.values()].sort((a, b) => a.timestampSec - b.timestampSec);
  }, [baseSma50, historyPage.sma50]);

  const loadMoreHistory = useCallback(() => {
    if (!figi || loadingHistory || !historyPage.hasMore || selectedBenchmarkEtf) return;
    const earliestTs = bars[0]?.timestampSec;
    if (!earliestTs) return;
    const requestKey = historyKeyRef.current;
    setLoadingHistory(true);
    const params = new URLSearchParams({ range, before: String(earliestTs) });
    if (selectedListingId) params.set('listingId', selectedListingId);
    void fetchJson<StockBarsResponse>(
      `/api/stocks/${encodeURIComponent(figi)}/bars?${params.toString()}`,
    )
      .then((res) => {
        if (historyKeyRef.current !== requestKey) return;
        const olderBars = res.bars ?? [];
        const olderMarkers = res.markers ?? [];
        setHistoryPage((prev) => ({
          bars: [...olderBars, ...prev.bars],
          markers: [...olderMarkers, ...prev.markers],
          sma20: [...(res.sma20 ?? []), ...prev.sma20],
          sma50: [...(res.sma50 ?? []), ...prev.sma50],
          hasMore: Boolean(res.hasMore),
        }));
      })
      .catch(() => {
        if (historyKeyRef.current !== requestKey) return;
        setHistoryPage((prev) => ({ ...prev, hasMore: false }));
      })
      .finally(() => {
        if (historyKeyRef.current === requestKey) setLoadingHistory(false);
      });
  }, [bars, figi, historyPage.hasMore, loadingHistory, range, selectedBenchmarkEtf, selectedListingId]);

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
    hasMoreHistory: historyPage.hasMore && !selectedBenchmarkEtf,
    loadingHistory,
    loadMoreHistory,
  };
}
