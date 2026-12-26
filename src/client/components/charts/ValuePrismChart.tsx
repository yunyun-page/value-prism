import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import {
  AreaSeries,
  CandlestickSeries,
  ColorType,
  createChart,
  createSeriesMarkers,
  HistogramSeries,
  LineSeries,
  type DeepPartial,
  type IChartApi,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type MouseEventParams,
  type SeriesMarker,
  type SeriesType,
  type Time,
  type TimeChartOptions,
  type UTCTimestamp,
} from 'lightweight-charts';
import { useTheme, type ThemeMode } from '@/client/lib/theme';
import { useI18n, type Locale } from '@/client/lib/i18n';
import { ToggleChip } from '@/client/components/ui/ToggleChip';
import { formatCurrencyValue, formatPct } from '@/shared/currency';
import { normalizeBarsToPctReturn } from '@/shared/analytics';
import type { ChartEventMarker, DailyBar, NormalizedReturnPoint, SmaPoint } from '@/shared/types';
import {
  AccessibleChartFrame,
  type ChartRange,
  type ChartTableColumn,
  type ChartTableRow,
} from './AccessibleChartFrame';
import { getChartPalette } from './chartPalette';

interface ValuePrismChartProps {
  bars: DailyBar[];
  markers: ChartEventMarker[];
  currency: string;
  range: ChartRange;
  onRangeChange: (range: ChartRange) => void;
  sma20?: SmaPoint[];
  sma50?: SmaPoint[];
  benchmarkSeries?: { etfTicker: string; points: NormalizedReturnPoint[] } | null;
  availableEtfs?: string[];
  selectedBenchmarkEtf?: string;
  onBenchmarkEtfChange?: (etf: string) => void;
  dataStatus?: 'live' | 'stale_seed' | 'none' | null;
  hasMoreHistory?: boolean;
  loadingHistory?: boolean;
  onLoadMoreHistory?: () => void;
}

const EMPTY_SMA: SmaPoint[] = [];
const EMPTY_ETFS: string[] = [];

function formatUtcDate(timestampSec: number): string {
  return new Date(timestampSec * 1000).toISOString().slice(0, 10);
}

function truncateMarkerText(text: string, maxLen = 14): string {
  const trimmed = text.trim();
  return trimmed.length > maxLen ? `${trimmed.slice(0, maxLen - 1)}…` : trimmed;
}

interface OhlcvLegendHandle {
  setHoverBar: (bar: DailyBar | null) => void;
}

const OhlcvLegend = forwardRef<OhlcvLegendHandle, { latestBar: DailyBar | null }>(function OhlcvLegend(
  { latestBar },
  ref,
) {
  const [hoverBar, setHoverBar] = useState<DailyBar | null>(null);

  useImperativeHandle(
    ref,
    () => ({
      setHoverBar,
    }),
    [],
  );

  const bar = hoverBar ?? latestBar;
  if (!bar) {
    return <span />;
  }

  const changePct = bar.open > 0 ? ((bar.close - bar.open) / bar.open) * 100 : 0;

  return (
    <div className="flex flex-wrap items-center gap-3">
      <span>O <strong style={{ color: 'var(--ink-primary)' }}>{bar.open.toFixed(2)}</strong></span>
      <span>H <strong style={{ color: 'var(--ink-primary)' }}>{bar.high.toFixed(2)}</strong></span>
      <span>L <strong style={{ color: 'var(--ink-primary)' }}>{bar.low.toFixed(2)}</strong></span>
      <span>C <strong style={{ color: 'var(--ink-primary)' }}>{bar.close.toFixed(2)}</strong></span>
      <span style={{ color: changePct >= 0 ? 'var(--positive)' : 'var(--negative)' }}>
        {formatPct(changePct)}
      </span>
      <span>Vol {(bar.volume / 1_000_000).toFixed(2)}M</span>
    </div>
  );
});

function buildChartOptions(theme: ThemeMode, locale: Locale): DeepPartial<TimeChartOptions> {
  const isDark = theme === 'dark';
  const chartLocale = locale === 'ko' ? 'ko-KR' : 'en-US';
  return {
    localization: {
      locale: chartLocale,
    },
    layout: {
      background: { type: ColorType.Solid, color: isDark ? '#0A1529' : '#FFFFFF' },
      textColor: isDark ? '#BDD3F2' : '#2B4268',
      fontFamily: "'JetBrains Mono', monospace",
      fontSize: 12,
      attributionLogo: true,
    },
    grid: {
      vertLines: { color: isDark ? '#13264A' : '#EEF6FF' },
      horzLines: { color: isDark ? '#13264A' : '#EEF6FF' },
    },
    rightPriceScale: {
      borderColor: isDark ? '#1D3766' : '#D0E2F5',
    },
    timeScale: {
      borderColor: isDark ? '#1D3766' : '#D0E2F5',
      timeVisible: false,
      rightOffset: 8,
    },
    crosshair: {
      vertLine: { color: isDark ? '#2EC4F1' : '#00A3D9', width: 1, style: 2 },
      horzLine: { color: isDark ? '#2EC4F1' : '#00A3D9', width: 1, style: 2 },
    },
  };
}

function buildVolumeData(sortedBars: DailyBar[], isDark: boolean) {
  return sortedBars.map((b) => ({
    time: b.timestampSec as UTCTimestamp,
    value: b.volume,
    color:
      b.close >= b.open
        ? isDark
          ? 'rgba(34, 197, 94, 0.25)'
          : 'rgba(21, 128, 61, 0.2)'
        : isDark
          ? 'rgba(239, 68, 68, 0.25)'
          : 'rgba(185, 28, 28, 0.2)',
  }));
}

/**
 * TradingView Lightweight Charts v5 implementation:
 * - Explicit ESM v5 series imports (CandlestickSeries, AreaSeries, LineSeries, HistogramSeries, createSeriesMarkers)
 * - Strictly UTC seconds timestamps
 * - Apache 2.0 NOTICE compliance via layout: { attributionLogo: true }
 */
export function ValuePrismChart({
  bars,
  markers,
  currency,
  range,
  onRangeChange,
  sma20 = EMPTY_SMA,
  sma50 = EMPTY_SMA,
  benchmarkSeries = null,
  availableEtfs = EMPTY_ETFS,
  selectedBenchmarkEtf = '',
  onBenchmarkEtfChange,
  dataStatus = null,
  hasMoreHistory = false,
  loadingHistory = false,
  onLoadMoreHistory,
}: ValuePrismChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const legendRef = useRef<OhlcvLegendHandle | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const primarySeriesRef = useRef<ISeriesApi<SeriesType> | null>(null);
  const primarySeriesModeRef = useRef<'candle' | 'area' | null>(null);
  const volumeSeriesRef = useRef<ISeriesApi<'Histogram'> | null>(null);
  const stockLineRef = useRef<ISeriesApi<'Line'> | null>(null);
  const etfLineRef = useRef<ISeriesApi<'Line'> | null>(null);
  const sma20SeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const sma50SeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const lastSma20DataRef = useRef<SmaPoint[] | null>(null);
  const lastSma50DataRef = useRef<SmaPoint[] | null>(null);
  const markersPluginRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null);

  const lastHoverTimeRef = useRef<number | null>(null);
  const pendingBarRef = useRef<DailyBar | null>(null);
  const rafIdRef = useRef<number | null>(null);
  const prevBarsRef = useRef<DailyBar[]>([]);
  const historyLoadStateRef = useRef<{ hasMore: boolean; loading: boolean; onLoad?: () => void }>({
    hasMore: false,
    loading: false,
  });

  const { theme } = useTheme();
  const { locale, t } = useI18n();
  const palette = getChartPalette(theme);
  const [chartMode, setChartMode] = useState<'candle' | 'area'>('candle');
  const [showSma20, setShowSma20] = useState(false);
  const [showSma50, setShowSma50] = useState(false);

  const isBenchmarkMode = Boolean(selectedBenchmarkEtf && benchmarkSeries && benchmarkSeries.points.length > 0);

  const sortedBars = useMemo(
    () => [...bars].sort((a, b) => a.timestampSec - b.timestampSec),
    [bars],
  );
  const barByTs = useMemo(
    () => new Map(sortedBars.map((b) => [b.timestampSec, b])),
    [sortedBars],
  );
  const latestBar = sortedBars.length > 0 ? sortedBars[sortedBars.length - 1] : null;

  const themeRef = useRef<ThemeMode>(theme);
  const localeRef = useRef<Locale>(locale);
  const sortedBarsRef = useRef<DailyBar[]>(sortedBars);
  const barByTsRef = useRef<Map<number, DailyBar>>(barByTs);
  const markersRef = useRef<ChartEventMarker[]>(markers);
  const appliedThemeLocaleRef = useRef<{ theme: ThemeMode; locale: Locale } | null>(null);

  useEffect(() => {
    themeRef.current = theme;
    localeRef.current = locale;
  }, [theme, locale]);

  useEffect(() => {
    sortedBarsRef.current = sortedBars;
    barByTsRef.current = barByTs;
  }, [sortedBars, barByTs]);

  useEffect(() => {
    markersRef.current = markers;
  }, [markers]);

  useEffect(() => {
    historyLoadStateRef.current = {
      hasMore: hasMoreHistory,
      loading: loadingHistory,
      onLoad: onLoadMoreHistory,
    };
  }, [hasMoreHistory, loadingHistory, onLoadMoreHistory]);

  // 1. Mount chart, ResizeObserver, and crosshair subscription once
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const initialTheme = themeRef.current;
    const initialLocale = localeRef.current;
    const chart = createChart(el, {
      width: el.clientWidth,
      height: 360,
      ...buildChartOptions(initialTheme, initialLocale),
    });
    chartRef.current = chart;
    appliedThemeLocaleRef.current = { theme: initialTheme, locale: initialLocale };

    const handleCrosshairMove = (param: MouseEventParams<Time>) => {
      const rawTime = typeof param.time === 'number' ? param.time : null;
      const bar = rawTime !== null ? (barByTsRef.current.get(rawTime) ?? null) : null;
      const effectiveTime = bar ? rawTime : null;

      if (effectiveTime === lastHoverTimeRef.current) {
        return;
      }

      lastHoverTimeRef.current = effectiveTime;
      pendingBarRef.current = bar;

      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
      }
      rafIdRef.current = requestAnimationFrame(() => {
        rafIdRef.current = null;
        legendRef.current?.setHoverBar(pendingBarRef.current);
      });
    };

    chart.subscribeCrosshairMove(handleCrosshairMove);

    // Track C3: lazily prepend older bars when the visible logical range reaches the left edge.
    const timeScale = chart.timeScale();
    const handleVisibleRangeChange = (range: { from: number; to: number } | null) => {
      if (!range) return;
      const state = historyLoadStateRef.current;
      if (range.from <= 2 && state.hasMore && !state.loading) {
        state.onLoad?.();
      }
    };
    timeScale.subscribeVisibleLogicalRangeChange?.(handleVisibleRangeChange);

    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.contentRect.width > 0) {
          chart.applyOptions({ width: entry.contentRect.width });
        }
      }
    });
    ro.observe(el);

    return () => {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      lastHoverTimeRef.current = null;
      pendingBarRef.current = null;
      ro.disconnect();
      chart.unsubscribeCrosshairMove?.(handleCrosshairMove);
      timeScale.unsubscribeVisibleLogicalRangeChange?.(handleVisibleRangeChange);
      markersPluginRef.current?.detach();
      markersPluginRef.current = null;
      primarySeriesRef.current = null;
      primarySeriesModeRef.current = null;
      volumeSeriesRef.current = null;
      stockLineRef.current = null;
      etfLineRef.current = null;
      sma20SeriesRef.current = null;
      sma50SeriesRef.current = null;
      lastSma20DataRef.current = null;
      lastSma50DataRef.current = null;
      appliedThemeLocaleRef.current = null;
      chart.remove();
      chartRef.current = null;
    };
  }, []);

  // 2. Update theme and locale in place without destroying the canvas or resetting zoom
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const prev = appliedThemeLocaleRef.current;
    if (prev?.theme === theme && prev?.locale === locale) {
      return;
    }
    const themeChanged = prev?.theme !== theme;
    appliedThemeLocaleRef.current = { theme, locale };

    chart.applyOptions(buildChartOptions(theme, locale));

    if (!themeChanged) return;

    const isDark = theme === 'dark';
    const nextPalette = getChartPalette(theme);

    if (stockLineRef.current) {
      stockLineRef.current.applyOptions({ color: nextPalette.stockLine });
    }
    if (etfLineRef.current) {
      etfLineRef.current.applyOptions({ color: nextPalette.benchmarkLine });
    }
    if (sma20SeriesRef.current) {
      sma20SeriesRef.current.applyOptions({ color: nextPalette.sma20Line });
    }
    if (sma50SeriesRef.current) {
      sma50SeriesRef.current.applyOptions({ color: nextPalette.sma50Line });
    }
    if (primarySeriesRef.current) {
      if (primarySeriesModeRef.current === 'candle') {
        primarySeriesRef.current.applyOptions({
          upColor: nextPalette.candleUp,
          downColor: nextPalette.candleDown,
          wickUpColor: nextPalette.candleUp,
          wickDownColor: nextPalette.candleDown,
        });
      } else if (primarySeriesModeRef.current === 'area') {
        primarySeriesRef.current.applyOptions({
          lineColor: nextPalette.areaLine,
          topColor: nextPalette.areaTop,
          bottomColor: nextPalette.areaBottom,
        });
      }
    }
    if (volumeSeriesRef.current && sortedBarsRef.current.length > 0) {
      volumeSeriesRef.current.setData(buildVolumeData(sortedBarsRef.current, isDark));
    }
  }, [theme, locale]);

  // 3. Rebuild primary/benchmark series and fitContent only when data or mode changes
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;

    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    lastHoverTimeRef.current = null;
    pendingBarRef.current = null;
    legendRef.current?.setHoverBar(null);

    markersPluginRef.current?.detach();
    markersPluginRef.current = null;

    if (primarySeriesRef.current) {
      chart.removeSeries(primarySeriesRef.current);
      primarySeriesRef.current = null;
      primarySeriesModeRef.current = null;
    }
    if (volumeSeriesRef.current) {
      chart.removeSeries(volumeSeriesRef.current);
      volumeSeriesRef.current = null;
    }
    if (stockLineRef.current) {
      chart.removeSeries(stockLineRef.current);
      stockLineRef.current = null;
    }
    if (etfLineRef.current) {
      chart.removeSeries(etfLineRef.current);
      etfLineRef.current = null;
    }

    if (sortedBars.length === 0) return;

    const isDark = themeRef.current === 'dark';
    const seriesPalette = getChartPalette(themeRef.current);

    if (isBenchmarkMode && benchmarkSeries) {
      const stockPct = normalizeBarsToPctReturn(sortedBars);
      const stockLine = chart.addSeries(LineSeries, {
        color: seriesPalette.stockLine,
        lineWidth: 2,
        priceFormat: {
          type: 'custom',
          formatter: (price: number) => `${price >= 0 ? '+' : ''}${price.toFixed(1)}%`,
        },
      });
      stockLine.setData(stockPct.map((p) => ({ time: p.timestampSec as UTCTimestamp, value: p.pctReturn })));
      stockLineRef.current = stockLine;

      const etfLine = chart.addSeries(LineSeries, {
        color: seriesPalette.benchmarkLine,
        lineWidth: 2,
        lineStyle: 2,
        priceFormat: {
          type: 'custom',
          formatter: (price: number) => `${price >= 0 ? '+' : ''}${price.toFixed(1)}%`,
        },
      });
      etfLine.setData(
        benchmarkSeries.points.map((p) => ({
          time: p.timestampSec as UTCTimestamp,
          value: p.pctReturn,
        })),
      );
      etfLineRef.current = etfLine;
    } else {
      const primarySeries =
        chartMode === 'candle'
          ? chart.addSeries(CandlestickSeries, {
              upColor: seriesPalette.candleUp,
              downColor: seriesPalette.candleDown,
              borderVisible: false,
              wickUpColor: seriesPalette.candleUp,
              wickDownColor: seriesPalette.candleDown,
            })
          : chart.addSeries(AreaSeries, {
              lineColor: seriesPalette.areaLine,
              topColor: seriesPalette.areaTop,
              bottomColor: seriesPalette.areaBottom,
              lineWidth: 2,
            });

      if (chartMode === 'candle') {
        primarySeries.setData(
          sortedBars.map((b) => ({
            time: b.timestampSec as UTCTimestamp,
            open: b.open,
            high: b.high,
            low: b.low,
            close: b.close,
          })),
        );
      } else {
        primarySeries.setData(
          sortedBars.map((b) => ({
            time: b.timestampSec as UTCTimestamp,
            value: b.close,
          })),
        );
      }
      primarySeriesRef.current = primarySeries;
      primarySeriesModeRef.current = chartMode;

      const volumeSeries = chart.addSeries(HistogramSeries, {
        priceFormat: { type: 'volume' },
        priceScaleId: '',
      });
      volumeSeries.priceScale().applyOptions({
        scaleMargins: { top: 0.8, bottom: 0 },
      });
      volumeSeries.setData(buildVolumeData(sortedBars, isDark));
      volumeSeriesRef.current = volumeSeries;
    }

    const previousBars = prevBarsRef.current;
    const previousFirstTs = previousBars.length > 0 ? previousBars[0].timestampSec : null;
    const previousLastTs =
      previousBars.length > 0 ? previousBars[previousBars.length - 1].timestampSec : null;
    const prependedCount =
      previousFirstTs !== null &&
      sortedBars.length > 0 &&
      sortedBars[0].timestampSec < previousFirstTs &&
      sortedBars[sortedBars.length - 1].timestampSec === previousLastTs
        ? sortedBars.findIndex((bar) => bar.timestampSec >= previousFirstTs)
        : 0;
    const previousVisibleRange = chart.timeScale().getVisibleLogicalRange();
    if (prependedCount > 0 && previousVisibleRange) {
      // Preserve the user's viewport when older bars are prepended at the left edge.
      chart.timeScale().setVisibleLogicalRange({
        from: previousVisibleRange.from + prependedCount,
        to: previousVisibleRange.to + prependedCount,
      });
    } else {
      chart.timeScale().fitContent();
      const visibleRange = chart.timeScale().getVisibleLogicalRange();
      if (visibleRange) {
        chart.timeScale().setVisibleLogicalRange({
          from: visibleRange.from - 1.5,
          to: visibleRange.to + (markersRef.current.length > 0 && !isBenchmarkMode ? 8 : 2),
        });
      }
    }
    prevBarsRef.current = sortedBars;
  }, [sortedBars, chartMode, isBenchmarkMode, benchmarkSeries]);

  // 4. Sync event markers on primary series via v5 createSeriesMarkers plugin
  useEffect(() => {
    markersPluginRef.current?.detach();
    markersPluginRef.current = null;

    if (!isBenchmarkMode && primarySeriesRef.current && markers.length > 0) {
      const v5Markers: SeriesMarker<Time>[] = markers.map((m) => ({
        time: m.time as UTCTimestamp,
        position: m.position,
        color: m.color,
        shape: m.shape,
        text: truncateMarkerText(m.text),
      }));
      markersPluginRef.current = createSeriesMarkers(primarySeriesRef.current, v5Markers);
    }
  }, [markers, sortedBars, chartMode, isBenchmarkMode]);

  // 5. Manage SMA 20 on a persistent LineSeries ref without recreating the chart or resetting zoom
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;

    const shouldShow = !isBenchmarkMode && showSma20 && sma20.length > 0;
    if (!sma20SeriesRef.current) {
      if (!shouldShow) return;
      const series = chart.addSeries(LineSeries, {
        color: getChartPalette(themeRef.current).sma20Line,
        lineWidth: 1,
        priceLineVisible: false,
        lastValueVisible: false,
        visible: true,
      });
      series.setData(sma20.map((p) => ({ time: p.timestampSec as UTCTimestamp, value: p.value })));
      sma20SeriesRef.current = series;
      lastSma20DataRef.current = sma20;
      return;
    }

    if (lastSma20DataRef.current !== sma20) {
      sma20SeriesRef.current.setData(
        sma20.map((p) => ({ time: p.timestampSec as UTCTimestamp, value: p.value })),
      );
      lastSma20DataRef.current = sma20;
    }
    sma20SeriesRef.current.applyOptions({ visible: shouldShow });
  }, [showSma20, sma20, isBenchmarkMode]);

  // 6. Manage SMA 50 on a persistent LineSeries ref without recreating the chart or resetting zoom
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;

    const shouldShow = !isBenchmarkMode && showSma50 && sma50.length > 0;
    if (!sma50SeriesRef.current) {
      if (!shouldShow) return;
      const series = chart.addSeries(LineSeries, {
        color: getChartPalette(themeRef.current).sma50Line,
        lineWidth: 1,
        priceLineVisible: false,
        lastValueVisible: false,
        visible: true,
      });
      series.setData(sma50.map((p) => ({ time: p.timestampSec as UTCTimestamp, value: p.value })));
      sma50SeriesRef.current = series;
      lastSma50DataRef.current = sma50;
      return;
    }

    if (lastSma50DataRef.current !== sma50) {
      sma50SeriesRef.current.setData(
        sma50.map((p) => ({ time: p.timestampSec as UTCTimestamp, value: p.value })),
      );
      lastSma50DataRef.current = sma50;
    }
    sma50SeriesRef.current.applyOptions({ visible: shouldShow });
  }, [showSma50, sma50, isBenchmarkMode]);

  const { summary, tableColumns, tableRows } = useMemo(() => {
    const numberLocale = locale === 'ko' ? 'ko-KR' : 'en-US';
    const markersByDate = new Map<string, string[]>();
    for (const marker of markers) {
      const dateKey = formatUtcDate(marker.time);
      const list = markersByDate.get(dateKey) ?? [];
      list.push(marker.text.trim());
      markersByDate.set(dateKey, list);
    }

    if (sortedBars.length === 0) {
      return {
        summary: t('chart.noData'),
        tableColumns: [] as ChartTableColumn[],
        tableRows: [] as ChartTableRow[],
      };
    }

    if (isBenchmarkMode && benchmarkSeries) {
      const stockPct = normalizeBarsToPctReturn(sortedBars);
      const stockPctByDate = new Map(stockPct.map((p) => [formatUtcDate(p.timestampSec), p.pctReturn]));
      const etfPctByDate = new Map(
        benchmarkSeries.points.map((p) => [formatUtcDate(p.timestampSec), p.pctReturn]),
      );
      const stockEndReturn = stockPct[stockPct.length - 1]?.pctReturn ?? 0;
      const etfEndReturn = benchmarkSeries.points[benchmarkSeries.points.length - 1]?.pctReturn ?? 0;

      const columns: ChartTableColumn[] = [
        { key: 'date', header: t('chart.colDate'), align: 'left' },
        { key: 'stockReturn', header: t('chart.colStockReturnPct'), align: 'right' },
        { key: 'etfReturn', header: `${benchmarkSeries.etfTicker} (%)`, align: 'right' },
        { key: 'close', header: `${t('chart.colClose')} (${currency})`, align: 'right' },
        { key: 'volume', header: t('chart.colVolume'), align: 'right' },
        { key: 'events', header: t('chart.colEvents'), align: 'left' },
      ];

      const rows: ChartTableRow[] = [...sortedBars].reverse().map((bar) => {
        const dateStr = formatUtcDate(bar.timestampSec);
        const sPct = stockPctByDate.get(dateStr);
        const ePct = etfPctByDate.get(dateStr);
        const dayMarkers = markersByDate.get(dateStr) ?? [];
        return {
          key: `${bar.listingId}-${bar.timestampSec}`,
          cells: {
            date: <span className="font-mono-num">{dateStr}</span>,
            stockReturn:
              sPct !== undefined ? (
                <span style={{ color: sPct >= 0 ? 'var(--positive)' : 'var(--negative)' }}>
                  {formatPct(sPct)}
                </span>
              ) : (
                '—'
              ),
            etfReturn:
              ePct !== undefined ? (
                <span style={{ color: ePct >= 0 ? 'var(--positive)' : 'var(--negative)' }}>
                  {formatPct(ePct)}
                </span>
              ) : (
                '—'
              ),
            close: formatCurrencyValue(bar.close, currency),
            volume: bar.volume.toLocaleString(numberLocale),
            events: dayMarkers.length > 0 ? dayMarkers.join(' · ') : '—',
          },
        };
      });

      const benchmarkSummary = `${range} ${t('chart.rangeLabel')} · ${sortedBars.length} ${t('chart.tradingDays')} · ${t('chart.colStockReturnPct')} ${formatPct(stockEndReturn)} · ${benchmarkSeries.etfTicker} ${formatPct(etfEndReturn)}`;
      return { summary: benchmarkSummary, tableColumns: columns, tableRows: rows };
    }

    const firstBar = sortedBars[0];
    const lastBar = sortedBars[sortedBars.length - 1];
    const periodReturnPct = firstBar.close > 0 ? ((lastBar.close - firstBar.close) / firstBar.close) * 100 : 0;
    const periodLow = Math.min(...sortedBars.map((b) => b.low));
    const periodHigh = Math.max(...sortedBars.map((b) => b.high));

    const columns: ChartTableColumn[] = [
      { key: 'date', header: t('chart.colDate'), align: 'left' },
      { key: 'open', header: t('chart.colOpen'), align: 'right' },
      { key: 'high', header: t('chart.colHigh'), align: 'right' },
      { key: 'low', header: t('chart.colLow'), align: 'right' },
      { key: 'close', header: t('chart.colClose'), align: 'right' },
      { key: 'returnPct', header: t('chart.colReturnPct'), align: 'right' },
      { key: 'volume', header: t('chart.colVolume'), align: 'right' },
      { key: 'events', header: t('chart.colEvents'), align: 'left' },
    ];

    const rows: ChartTableRow[] = [...sortedBars].reverse().map((bar) => {
      const dateStr = formatUtcDate(bar.timestampSec);
      const dayReturnPct = bar.open > 0 ? ((bar.close - bar.open) / bar.open) * 100 : 0;
      const dayMarkers = markersByDate.get(dateStr) ?? [];
      return {
        key: `${bar.listingId}-${bar.timestampSec}`,
        cells: {
          date: <span className="font-mono-num">{dateStr}</span>,
          open: formatCurrencyValue(bar.open, currency),
          high: formatCurrencyValue(bar.high, currency),
          low: formatCurrencyValue(bar.low, currency),
          close: formatCurrencyValue(bar.close, currency),
          returnPct: (
            <span style={{ color: dayReturnPct >= 0 ? 'var(--positive)' : 'var(--negative)' }}>
              {formatPct(dayReturnPct)}
            </span>
          ),
          volume: bar.volume.toLocaleString(numberLocale),
          events: dayMarkers.length > 0 ? dayMarkers.join(' · ') : '—',
        },
      };
    });

    const eventsPart = markers.length > 0 ? ` · ${markers.length} ${t('chart.eventsUnit')}` : '';
    const priceSummary = `${range} ${t('chart.rangeLabel')} · ${sortedBars.length} ${t('chart.tradingDays')} · ${formatCurrencyValue(firstBar.close, currency)} → ${formatCurrencyValue(lastBar.close, currency)} (${formatPct(periodReturnPct)}) · ${t('chart.lowHigh')}: ${formatCurrencyValue(periodLow, currency)} / ${formatCurrencyValue(periodHigh, currency)}${eventsPart}`;
    return { summary: priceSummary, tableColumns: columns, tableRows: rows };
  }, [sortedBars, markers, currency, range, locale, t, isBenchmarkMode, benchmarkSeries]);

  const chartAriaLabel = isBenchmarkMode
    ? t('chart.relativeReturnChartAriaLabel', {
        ticker: benchmarkSeries?.etfTicker ?? 'ETF',
        range,
      })
    : t('chart.priceChartAriaLabel', { currency, range });

  const headerLeft = (
    <div className="flex flex-wrap items-center gap-2 text-xs font-medium" style={{ color: 'var(--ink-secondary)' }}>
      <span>
        {isBenchmarkMode
          ? `${t('chart.relativeReturnVs')} ${benchmarkSeries?.etfTicker}`
          : `${t('chart.priceVolume')} (${currency})`}
      </span>

      {!isBenchmarkMode && (
        <>
          <div
            className="inline-flex rounded-full border p-0.5"
            style={{ borderColor: 'var(--border-default)', background: 'var(--bg-surface)' }}
          >
            {(['candle', 'area'] as const).map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={chartMode === m}
                onClick={() => setChartMode(m)}
                className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold cursor-pointer capitalize transition-colors min-h-[44px] min-w-[44px] sm:min-h-6 sm:min-w-6 inline-flex items-center justify-center"
                style={{
                  background: chartMode === m ? 'var(--brand-cobalt)' : 'transparent',
                  color: chartMode === m ? '#FFFFFF' : 'var(--ink-muted)',
                }}
              >
                {t(`chart.${m}`)}
              </button>
            ))}
          </div>

          <ToggleChip pressed={showSma20} onToggle={() => setShowSma20((v) => !v)} tone="blue">
            SMA 20
          </ToggleChip>
          <ToggleChip pressed={showSma50} onToggle={() => setShowSma50((v) => !v)} tone="warning">
            SMA 50
          </ToggleChip>
        </>
      )}

      {onBenchmarkEtfChange && (
        <select
          value={selectedBenchmarkEtf}
          onChange={(e) => onBenchmarkEtfChange(e.target.value)}
          aria-label={t('chart.compareBenchmarkLabel')}
          className="px-2 py-0.5 min-h-[44px] sm:min-h-0 rounded border text-[11px] font-mono-num font-semibold outline-none cursor-pointer"
          style={{
            background: selectedBenchmarkEtf ? 'var(--accent-blue-soft)' : 'var(--bg-surface-subtle)',
            borderColor: selectedBenchmarkEtf ? 'var(--accent-blue-border)' : 'var(--border-control)',
            color: selectedBenchmarkEtf ? 'var(--accent-blue)' : 'var(--ink-secondary)',
          }}
        >
          <option value="">{t('chart.vsEtfOff')}</option>
          {(availableEtfs.length > 0 ? availableEtfs : ['IWVL', 'EFV', 'VTV', 'DFIV']).map((etf) => (
            <option key={etf} value={etf}>
              {t('chart.vsEtfPercent', { etf })}
            </option>
          ))}
        </select>
      )}
    </div>
  );

  const headerSubrow = (
    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono-num" style={{ color: 'var(--ink-muted)' }}>
      <OhlcvLegend ref={legendRef} latestBar={latestBar} />

      {dataStatus === 'stale_seed' && (
        <span className="inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 font-sans" style={{ borderColor: 'var(--warning)', color: 'var(--warning-ink)' }}>
          {t('chart.dataStatusStaleSeed')}
        </span>
      )}

      <div className="flex items-center gap-3 font-sans">
        <span className="inline-flex items-center gap-1">
          <span className="w-2 h-2 rounded-full" style={{ background: palette.legendFilings }} />
          {t('chart.filings')}
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="w-2 h-2 rounded-full" style={{ background: palette.legendCatalysts }} />
          {t('chart.catalysts')}
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="w-2 h-2 rounded-sm" style={{ background: palette.legendEtfRebal }} />
          {t('chart.etfRebal')}
        </span>
      </div>
    </div>
  );

  return (
    <AccessibleChartFrame
      ariaLabel={chartAriaLabel}
      summary={summary}
      tableCaption={t('chart.tableCaptionPrice')}
      range={range}
      onRangeChange={onRangeChange}
      headerLeft={headerLeft}
      headerSubrow={headerSubrow}
      columns={tableColumns}
      rows={tableRows}
    >
      <div
        ref={containerRef}
        className="w-full"
        style={{ minHeight: 360 }}
      />
    </AccessibleChartFrame>
  );
}
