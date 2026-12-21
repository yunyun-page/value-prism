import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AreaSeries,
  CandlestickSeries,
  ColorType,
  createChart,
  createSeriesMarkers,
  HistogramSeries,
  LineSeries,
  type SeriesMarker,
  type Time,
  type UTCTimestamp,
} from 'lightweight-charts';
import { useTheme } from '@/client/lib/theme';
import { useI18n } from '@/client/lib/i18n';
import { formatCurrencyValue, formatPct } from '@/shared/currency';
import { normalizeBarsToPctReturn } from '@/shared/analytics';
import type { ChartEventMarker, DailyBar, NormalizedReturnPoint, SmaPoint } from '@/shared/types';
import {
  AccessibleChartFrame,
  type ChartRange,
  type ChartTableColumn,
  type ChartTableRow,
} from './AccessibleChartFrame';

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

interface HoverLegend {
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  changePct: number;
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
}: ValuePrismChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const { theme } = useTheme();
  const { locale, t } = useI18n();
  const [chartMode, setChartMode] = useState<'candle' | 'area'>('candle');
  const [showSma20, setShowSma20] = useState(false);
  const [showSma50, setShowSma50] = useState(false);
  const [hoverLegend, setHoverLegend] = useState<HoverLegend | null>(null);

  const isBenchmarkMode = Boolean(selectedBenchmarkEtf && benchmarkSeries && benchmarkSeries.points.length > 0);

  const latestBar = bars.length > 0 ? bars[bars.length - 1] : null;
  const activeLegend: HoverLegend | null =
    hoverLegend ??
    (latestBar
      ? {
          open: latestBar.open,
          high: latestBar.high,
          low: latestBar.low,
          close: latestBar.close,
          volume: latestBar.volume,
          changePct: latestBar.open > 0 ? ((latestBar.close - latestBar.open) / latestBar.open) * 100 : 0,
        }
      : null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || bars.length === 0) return;

    const isDark = theme === 'dark';
    const chartLocale = locale === 'ko' ? 'ko-KR' : 'en-US';
    const chart = createChart(el, {
      width: el.clientWidth,
      height: 360,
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
    });

    const sortedBars = [...bars].sort((a, b) => a.timestampSec - b.timestampSec);
    const barByTs = new Map(sortedBars.map((b) => [b.timestampSec, b]));

    if (isBenchmarkMode && benchmarkSeries) {
      const stockPct = normalizeBarsToPctReturn(sortedBars);
      const stockLine = chart.addSeries(LineSeries, {
        color: isDark ? '#2EC4F1' : '#0B3D91',
        lineWidth: 2,
        priceFormat: {
          type: 'custom',
          formatter: (price: number) => `${price >= 0 ? '+' : ''}${price.toFixed(1)}%`,
        },
      });
      stockLine.setData(stockPct.map((p) => ({ time: p.timestampSec as UTCTimestamp, value: p.pctReturn })));

      const etfLine = chart.addSeries(LineSeries, {
        color: isDark ? '#FF75BC' : '#FF5CAE',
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
    } else {
      const primarySeries =
        chartMode === 'candle'
          ? chart.addSeries(CandlestickSeries, {
              upColor: isDark ? '#4ADE80' : '#006C45',
              downColor: isDark ? '#FF5CAE' : '#BB0F43',
              borderVisible: false,
              wickUpColor: isDark ? '#4ADE80' : '#006C45',
              wickDownColor: isDark ? '#FF5CAE' : '#BB0F43',
            })
          : chart.addSeries(AreaSeries, {
              lineColor: isDark ? '#2EC4F1' : '#00A3D9',
              topColor: isDark ? 'rgba(46, 196, 241, 0.32)' : 'rgba(0, 163, 217, 0.24)',
              bottomColor: isDark ? 'rgba(46, 196, 241, 0.02)' : 'rgba(0, 163, 217, 0.02)',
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

      const volumeSeries = chart.addSeries(HistogramSeries, {
        priceFormat: { type: 'volume' },
        priceScaleId: '',
      });
      volumeSeries.priceScale().applyOptions({
        scaleMargins: { top: 0.8, bottom: 0 },
      });
      volumeSeries.setData(
        sortedBars.map((b) => ({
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
        })),
      );

      if (showSma20 && sma20.length > 0) {
        const sma20Series = chart.addSeries(LineSeries, {
          color: isDark ? '#2EC4F1' : '#0B3D91',
          lineWidth: 1,
          priceLineVisible: false,
          lastValueVisible: false,
        });
        sma20Series.setData(sma20.map((p) => ({ time: p.timestampSec as UTCTimestamp, value: p.value })));
      }

      if (showSma50 && sma50.length > 0) {
        const sma50Series = chart.addSeries(LineSeries, {
          color: '#FF5CAE',
          lineWidth: 1,
          priceLineVisible: false,
          lastValueVisible: false,
        });
        sma50Series.setData(sma50.map((p) => ({ time: p.timestampSec as UTCTimestamp, value: p.value })));
      }

      if (markers.length > 0) {
        const v5Markers: SeriesMarker<Time>[] = markers.map((m) => ({
          time: m.time as UTCTimestamp,
          position: m.position,
          color: m.color,
          shape: m.shape,
          text: truncateMarkerText(m.text),
        }));
        createSeriesMarkers(primarySeries, v5Markers);
      }
    }

    chart.subscribeCrosshairMove((param) => {
      if (!param.time || typeof param.time !== 'number') {
        setHoverLegend(null);
        return;
      }
      const b = barByTs.get(param.time);
      if (!b) {
        setHoverLegend(null);
        return;
      }
      setHoverLegend({
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
        volume: b.volume,
        changePct: b.open > 0 ? ((b.close - b.open) / b.open) * 100 : 0,
      });
    });

    chart.timeScale().fitContent();
    const visibleRange = chart.timeScale().getVisibleLogicalRange();
    if (visibleRange) {
      chart.timeScale().setVisibleLogicalRange({
        from: visibleRange.from - 1.5,
        to: visibleRange.to + (markers.length > 0 && !isBenchmarkMode ? 8 : 2),
      });
    }

    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.contentRect.width > 0) {
          chart.applyOptions({ width: entry.contentRect.width });
        }
      }
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      chart.remove();
    };
  }, [bars, markers, theme, locale, chartMode, showSma20, showSma50, sma20, sma50, isBenchmarkMode, benchmarkSeries]);

  const sortedBars = useMemo(
    () => [...bars].sort((a, b) => a.timestampSec - b.timestampSec),
    [bars],
  );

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
    ? `${t('chart.relativeReturnChartLabel')} ${benchmarkSeries?.etfTicker ?? 'ETF'}, ${range}`
    : `${t('chart.priceChartLabel')} (${currency}), ${range}`;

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
                className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold cursor-pointer capitalize transition-colors"
                style={{
                  background: chartMode === m ? 'var(--brand-cobalt)' : 'transparent',
                  color: chartMode === m ? '#FFFFFF' : 'var(--ink-muted)',
                }}
              >
                {t(`chart.${m}`)}
              </button>
            ))}
          </div>

          <button
            type="button"
            aria-pressed={showSma20}
            onClick={() => setShowSma20((v) => !v)}
            className="px-2 py-0.5 rounded border text-[11px] font-mono-num font-semibold cursor-pointer"
            style={{
              background: showSma20 ? 'var(--accent-blue-soft)' : 'var(--bg-surface-subtle)',
              borderColor: showSma20 ? 'var(--accent-blue-border)' : 'var(--border-subtle)',
              color: showSma20 ? 'var(--accent-blue)' : 'var(--ink-muted)',
            }}
          >
            SMA 20
          </button>
          <button
            type="button"
            aria-pressed={showSma50}
            onClick={() => setShowSma50((v) => !v)}
            className="px-2 py-0.5 rounded border text-[11px] font-mono-num font-semibold cursor-pointer"
            style={{
              background: showSma50 ? 'var(--warning-soft)' : 'var(--bg-surface-subtle)',
              borderColor: showSma50 ? 'var(--warning)' : 'var(--border-subtle)',
              color: showSma50 ? 'var(--warning-ink)' : 'var(--ink-muted)',
            }}
          >
            SMA 50
          </button>
        </>
      )}

      {onBenchmarkEtfChange && (
        <select
          value={selectedBenchmarkEtf}
          onChange={(e) => onBenchmarkEtfChange(e.target.value)}
          aria-label={t('chart.compareBenchmarkLabel')}
          className="px-2 py-0.5 rounded border text-[11px] font-mono-num font-semibold outline-none cursor-pointer"
          style={{
            background: selectedBenchmarkEtf ? 'var(--accent-blue-soft)' : 'var(--bg-surface-subtle)',
            borderColor: selectedBenchmarkEtf ? 'var(--accent-blue-border)' : 'var(--border-subtle)',
            color: selectedBenchmarkEtf ? 'var(--accent-blue)' : 'var(--ink-secondary)',
          }}
        >
          <option value="">{t('chart.vsEtfOff')}</option>
          {(availableEtfs.length > 0 ? availableEtfs : ['IWVL', 'EFV', 'VTV', 'DFIV']).map((etf) => (
            <option key={etf} value={etf}>
              vs {etf} (%)
            </option>
          ))}
        </select>
      )}
    </div>
  );

  const headerSubrow = (
    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono-num" style={{ color: 'var(--ink-muted)' }}>
      {activeLegend ? (
        <div className="flex flex-wrap items-center gap-3">
          <span>O <strong style={{ color: 'var(--ink-primary)' }}>{activeLegend.open.toFixed(2)}</strong></span>
          <span>H <strong style={{ color: 'var(--ink-primary)' }}>{activeLegend.high.toFixed(2)}</strong></span>
          <span>L <strong style={{ color: 'var(--ink-primary)' }}>{activeLegend.low.toFixed(2)}</strong></span>
          <span>C <strong style={{ color: 'var(--ink-primary)' }}>{activeLegend.close.toFixed(2)}</strong></span>
          <span style={{ color: activeLegend.changePct >= 0 ? 'var(--positive)' : 'var(--negative)' }}>
            {formatPct(activeLegend.changePct)}
          </span>
          <span>Vol {(activeLegend.volume / 1_000_000).toFixed(2)}M</span>
        </div>
      ) : (
        <span />
      )}

      <div className="flex items-center gap-3 font-sans">
        <span className="inline-flex items-center gap-1">
          <span className="w-2 h-2 rounded-full" style={{ background: '#0B3D91' }} />
          {t('chart.filings')}
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="w-2 h-2 rounded-full" style={{ background: '#FF5CAE' }} />
          {t('chart.catalysts')}
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="w-2 h-2 rounded-sm" style={{ background: '#00A3D9' }} />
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
