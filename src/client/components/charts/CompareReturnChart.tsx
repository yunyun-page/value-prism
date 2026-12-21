import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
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

export const COMPARE_SERIES_COLORS = ['#1D4ED8', '#15803D', '#9333EA', '#D97706'] as const;

interface CompareReturnChartProps {
  items: CompareSecurityItem[];
  range: '1M' | '3M' | '6M' | '1Y';
  onRangeChange: (range: '1M' | '3M' | '6M' | '1Y') => void;
  title: string;
}

const RANGES: Array<'1M' | '3M' | '6M' | '1Y'> = ['1M', '3M', '6M', '1Y'];

interface CompareReturnLegendHandle {
  setHoverValues: (values: Record<string, number> | null) => void;
}

const CompareReturnLegend = forwardRef<CompareReturnLegendHandle, { items: CompareSecurityItem[] }>(
  function CompareReturnLegend({ items }, ref) {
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
          const color = COMPARE_SERIES_COLORS[idx % COMPARE_SERIES_COLORS.length];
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
  },
);

function buildCompareChartOptions(theme: ThemeMode, locale: Locale): DeepPartial<TimeChartOptions> {
  const isDark = theme === 'dark';
  const chartLocale = locale === 'ko' ? 'ko-KR' : 'en-US';
  return {
    localization: {
      locale: chartLocale,
    },
    layout: {
      background: { type: ColorType.Solid, color: isDark ? '#111114' : '#FFFFFF' },
      textColor: isDark ? '#CBD5E1' : '#334155',
      fontFamily: "'JetBrains Mono', monospace",
      fontSize: 12,
      attributionLogo: true,
    },
    grid: {
      vertLines: { color: isDark ? '#1E293B' : '#F1F5F9' },
      horzLines: { color: isDark ? '#1E293B' : '#F1F5F9' },
    },
    rightPriceScale: {
      borderColor: isDark ? '#2D3D55' : '#CBD5E1',
    },
    timeScale: {
      borderColor: isDark ? '#2D3D55' : '#CBD5E1',
      timeVisible: false,
    },
    crosshair: {
      vertLine: { color: isDark ? '#60A5FA' : '#1D4ED8', width: 1, style: 2 },
      horzLine: { color: isDark ? '#60A5FA' : '#1D4ED8', width: 1, style: 2 },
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
  const { locale } = useI18n();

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
    if (
      appliedThemeLocaleRef.current?.theme === theme &&
      appliedThemeLocaleRef.current?.locale === locale
    ) {
      return;
    }
    appliedThemeLocaleRef.current = { theme, locale };
    chart.applyOptions(buildCompareChartOptions(theme, locale));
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
    items.forEach((item, idx) => {
      const color = COMPARE_SERIES_COLORS[idx % COMPARE_SERIES_COLORS.length];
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

  return (
    <div
      className="rounded-xl border overflow-hidden"
      style={{
        background: 'var(--bg-surface)',
        borderColor: 'var(--border-default)',
        boxShadow: 'var(--shadow-card)',
      }}
    >
      <div
        className="px-4 py-3 border-b flex flex-wrap items-center justify-between gap-3"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <span className="font-bold" style={{ color: 'var(--ink-primary)' }}>
            {title}
          </span>
          <CompareReturnLegend ref={legendRef} items={items} />
        </div>

        <div
          className="inline-flex rounded-lg border p-0.5"
          style={{ borderColor: 'var(--border-default)', background: 'var(--bg-surface-subtle)' }}
        >
          {RANGES.map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => onRangeChange(r)}
              className="px-2.5 py-1 rounded-md text-xs font-mono-num font-semibold cursor-pointer transition-colors"
              style={{
                background: range === r ? 'var(--bg-surface)' : 'transparent',
                color: range === r ? 'var(--accent-blue)' : 'var(--ink-muted)',
              }}
            >
              {r}
            </button>
          ))}
        </div>
      </div>

      <div
        ref={containerRef}
        className="w-full"
        style={{ minHeight: 340 }}
        role="img"
        aria-label={`${title}: ${items
          .map((it) => `${it.primaryListing.localTicker} ${it.periodReturnPct.toFixed(1)}%`)
          .join(', ')}`}
      />
    </div>
  );
}
