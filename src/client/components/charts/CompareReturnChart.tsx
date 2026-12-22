import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ColorType,
  createChart,
  LineSeries,
  type DeepPartial,
  type IChartApi,
  type ISeriesApi,
  type MouseEventParams,
  type Time,
  type TimeChartOptions,
  type UTCTimestamp,
} from 'lightweight-charts';
import { useTheme, type ThemeMode } from '@/client/lib/theme';
import { useI18n, type Locale } from '@/client/lib/i18n';
import { formatPct } from '@/shared/currency';
import type { CompareSecurityItem } from '@/shared/types';
import {
  AccessibleChartFrame,
  type ChartRange,
  type ChartTableColumn,
  type ChartTableRow,
} from './AccessibleChartFrame';

export const COMPARE_SERIES_COLORS = ['#0077A8', '#0B3D91', '#B01763', '#006C45'] as const;
export const COMPARE_SERIES_COLORS_DARK = ['#60A5FA', '#4ADE80', '#C084FC', '#FBBF24'] as const;

export function getCompareSeriesColors(theme: ThemeMode): readonly string[] {
  return theme === 'dark' ? COMPARE_SERIES_COLORS_DARK : COMPARE_SERIES_COLORS;
}

interface CompareReturnChartProps {
  items: CompareSecurityItem[];
  range: ChartRange;
  onRangeChange: (range: ChartRange) => void;
  title: string;
}

function formatUtcDate(timestampSec: number): string {
  return new Date(timestampSec * 1000).toISOString().slice(0, 10);
}

interface CompareReturnLegendHandle {
  setHoverValues: (values: Record<string, number> | null) => void;
}

const CompareReturnLegend = forwardRef<
  CompareReturnLegendHandle,
  { items: CompareSecurityItem[]; seriesColors: readonly string[] }
>(function CompareReturnLegend({ items, seriesColors }, ref) {
  const [hoverValues, setHoverValues] = useState<Record<string, number> | null>(null);

  useImperativeHandle(
    ref,
    () => ({
      setHoverValues,
    }),
    [],
  );

  return (
    <>
      {items.map((item, idx) => {
        const color = seriesColors[idx % seriesColors.length];
        const val = hoverValues?.[item.security.shareClassFigi] ?? item.periodReturnPct;
        return (
          <span key={item.security.shareClassFigi} className="inline-flex items-center gap-1.5 font-mono-num">
            <span className="w-2.5 h-2.5 rounded-full" style={{ background: color }} />
            <span className="font-bold" style={{ color: 'var(--ink-primary)' }}>
              {item.primaryListing.localTicker}
            </span>
            <span className="font-semibold" style={{ color: val >= 0 ? 'var(--positive)' : 'var(--negative)' }}>
              {formatPct(val)}
            </span>
          </span>
        );
      })}
    </>
  );
});

function buildCompareChartOptions(theme: ThemeMode, locale: Locale): DeepPartial<TimeChartOptions> {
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
    },
    crosshair: {
      vertLine: { color: isDark ? '#2EC4F1' : '#00A3D9', width: 1, style: 2 },
      horzLine: { color: isDark ? '#2EC4F1' : '#00A3D9', width: 1, style: 2 },
    },
  };
}

/**
 * TradingView Lightweight Charts v5 multi-series normalized return (%) overlay chart.
 * Strictly v5 LineSeries API, UTC seconds timestamps, and attributionLogo: true.
 */
export function CompareReturnChart({ items, range, onRangeChange, title }: CompareReturnChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const legendRef = useRef<CompareReturnLegendHandle | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesMetaRef = useRef<Array<{ figi: string; series: ISeriesApi<'Line'> }>>([]);

  const lastHoverTimeRef = useRef<Time | null>(null);
  const pendingValuesRef = useRef<Record<string, number> | null>(null);
  const rafIdRef = useRef<number | null>(null);

  const { theme } = useTheme();
  const { locale, t } = useI18n();
  const seriesColors = getCompareSeriesColors(theme);

  const themeRef = useRef<ThemeMode>(theme);
  const localeRef = useRef<Locale>(locale);
  const appliedThemeLocaleRef = useRef<{ theme: ThemeMode; locale: Locale } | null>(null);

  useEffect(() => {
    themeRef.current = theme;
    localeRef.current = locale;
  }, [theme, locale]);

  // 1. Mount chart, ResizeObserver, and crosshair subscription once
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const initialTheme = themeRef.current;
    const initialLocale = localeRef.current;
    const chart = createChart(el, {
      width: el.clientWidth,
      height: 340,
      ...buildCompareChartOptions(initialTheme, initialLocale),
    });
    chartRef.current = chart;
    appliedThemeLocaleRef.current = { theme: initialTheme, locale: initialLocale };

    const handleCrosshairMove = (param: MouseEventParams<Time>) => {
      const nextTime = param.time ?? null;
      if (nextTime === lastHoverTimeRef.current) {
        return;
      }

      lastHoverTimeRef.current = nextTime;
      if (nextTime === null) {
        pendingValuesRef.current = null;
      } else {
        const next: Record<string, number> = {};
        for (const { figi, series } of seriesMetaRef.current) {
          const pt = param.seriesData.get(series) as { value?: number } | undefined;
          if (pt && typeof pt.value === 'number') {
            next[figi] = pt.value;
          }
        }
        pendingValuesRef.current = next;
      }

      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
      }
      rafIdRef.current = requestAnimationFrame(() => {
        rafIdRef.current = null;
        legendRef.current?.setHoverValues(pendingValuesRef.current);
      });
    };

    chart.subscribeCrosshairMove(handleCrosshairMove);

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
      pendingValuesRef.current = null;
      ro.disconnect();
      chart.unsubscribeCrosshairMove?.(handleCrosshairMove);
      seriesMetaRef.current = [];
      appliedThemeLocaleRef.current = null;
      chart.remove();
      chartRef.current = null;
    };
  }, []);

  // 2. Apply theme and locale updates in place without destroying the canvas or resetting zoom
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const prev = appliedThemeLocaleRef.current;
    if (prev?.theme === theme && prev?.locale === locale) {
      return;
    }
    const themeChanged = prev?.theme !== theme;
    appliedThemeLocaleRef.current = { theme, locale };
    chart.applyOptions(buildCompareChartOptions(theme, locale));

    if (themeChanged) {
      const chartSeriesColors = getCompareSeriesColors(theme);
      seriesMetaRef.current.forEach(({ series }, idx) => {
        series.applyOptions({ color: chartSeriesColors[idx % chartSeriesColors.length] });
      });
    }
  }, [theme, locale]);

  // 3. Rebuild LineSeries items and fitContent only when items change
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;

    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    lastHoverTimeRef.current = null;
    pendingValuesRef.current = null;
    legendRef.current?.setHoverValues(null);

    for (const { series } of seriesMetaRef.current) {
      chart.removeSeries(series);
    }
    seriesMetaRef.current = [];

    if (items.length === 0) return;

    const nextMeta: Array<{ figi: string; series: ISeriesApi<'Line'> }> = [];
    const chartSeriesColors = getCompareSeriesColors(themeRef.current);
    items.forEach((item, idx) => {
      const color = chartSeriesColors[idx % chartSeriesColors.length];
      const lineSeries = chart.addSeries(LineSeries, {
        color,
        lineWidth: 2,
        priceFormat: {
          type: 'custom',
          formatter: (price: number) => `${price >= 0 ? '+' : ''}${price.toFixed(1)}%`,
        },
      });
      const sorted = [...item.normalizedSeries].sort((a, b) => a.timestampSec - b.timestampSec);
      lineSeries.setData(
        sorted.map((p) => ({
          time: p.timestampSec as UTCTimestamp,
          value: p.pctReturn,
        })),
      );
      nextMeta.push({ figi: item.security.shareClassFigi, series: lineSeries });
    });
    seriesMetaRef.current = nextMeta;

    chart.timeScale().fitContent();
    const visibleRange = chart.timeScale().getVisibleLogicalRange();
    if (visibleRange) {
      chart.timeScale().setVisibleLogicalRange({
        from: visibleRange.from - 1.5,
        to: visibleRange.to + 2,
      });
    }
  }, [items]);

  const { summary, tableColumns, tableRows } = useMemo(() => {
    if (items.length === 0) {
      return {
        summary: t('chart.noData'),
        tableColumns: [] as ChartTableColumn[],
        tableRows: [] as ChartTableRow[],
      };
    }

    const columns: ChartTableColumn[] = [
      { key: 'date', header: t('chart.colDate'), align: 'left' },
      ...items.map((item) => ({
        key: item.security.shareClassFigi,
        header: `${item.primaryListing.localTicker} (%)`,
        align: 'right' as const,
      })),
    ];

    const allDates = new Set<string>();
    const seriesByFigi = new Map<string, Map<string, number>>();
    for (const item of items) {
      const byDate = new Map<string, number>();
      for (const pt of item.normalizedSeries) {
        const dateStr = formatUtcDate(pt.timestampSec);
        allDates.add(dateStr);
        byDate.set(dateStr, pt.pctReturn);
      }
      seriesByFigi.set(item.security.shareClassFigi, byDate);
    }

    const sortedDatesDesc = [...allDates].sort((a, b) => (a < b ? 1 : a > b ? -1 : 0));
    const rows: ChartTableRow[] = sortedDatesDesc.map((dateStr) => {
      const cells: Record<string, ReactNode> = {
        date: <span className="font-mono-num">{dateStr}</span>,
      };
      for (const item of items) {
        const figi = item.security.shareClassFigi;
        const val = seriesByFigi.get(figi)?.get(dateStr);
        cells[figi] =
          val !== undefined ? (
            <span style={{ color: val >= 0 ? 'var(--positive)' : 'var(--negative)' }}>
              {formatPct(val)}
            </span>
          ) : (
            '—'
          );
      }
      return { key: dateStr, cells };
    });

    const returnsSummary = items
      .map((it) => `${it.primaryListing.localTicker} ${formatPct(it.periodReturnPct)}`)
      .join(' · ');
    const textSummary = `${range} ${t('chart.rangeLabel')} · ${sortedDatesDesc.length} ${t('chart.tradingDays')} · ${returnsSummary}`;

    return { summary: textSummary, tableColumns: columns, tableRows: rows };
  }, [items, range, t]);

  const chartAriaLabel = `${title} (${range}): ${items
    .map((it) => `${it.primaryListing.localTicker} ${formatPct(it.periodReturnPct)}`)
    .join(', ')}`;

  const headerLeft = (
    <div className="flex flex-wrap items-center gap-3 text-xs">
      <span className="font-bold" style={{ color: 'var(--ink-primary)' }}>
        {title}
      </span>
      <CompareReturnLegend ref={legendRef} items={items} seriesColors={seriesColors} />
    </div>
  );

  return (
    <AccessibleChartFrame
      ariaLabel={chartAriaLabel}
      summary={summary}
      tableCaption={t('chart.tableCaptionCompare')}
      range={range}
      onRangeChange={onRangeChange}
      headerLeft={headerLeft}
      columns={tableColumns}
      rows={tableRows}
    >
      <div
        ref={containerRef}
        className="w-full"
        style={{ minHeight: 340 }}
      />
    </AccessibleChartFrame>
  );
}
