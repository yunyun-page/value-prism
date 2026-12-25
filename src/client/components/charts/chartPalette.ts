import type { ThemeMode } from '@/client/lib/theme';

export interface ChartPalette {
  /** Primary stock line in relative benchmark mode */
  stockLine: string;
  /** Area series stroke and gradient fill */
  areaLine: string;
  areaTop: string;
  areaBottom: string;
  /** ETF benchmark overlay line */
  benchmarkLine: string;
  /** Moving average lines */
  sma20Line: string;
  sma50Line: string;
  /** Candlestick up/down colors */
  candleUp: string;
  candleDown: string;
  /** Header legend marker dots (Filings, Catalysts, ETF Rebal) */
  legendFilings: string;
  legendCatalysts: string;
  legendEtfRebal: string;
  /** Factor radar polygon stroke and translucent fill */
  radarStroke: string;
  radarFill: string;
}

/**
 * WCAG 2.2 SC 1.4.11 (>= 3:1 non-text contrast) theme-aware chart palettes
 * for ValuePrismChart and FactorRadarCard.
 */
export const CHART_PALETTE_LIGHT: ChartPalette = {
  stockLine: '#0B3D91',
  areaLine: '#0077A8',
  areaTop: 'rgba(0, 119, 168, 0.24)',
  areaBottom: 'rgba(0, 119, 168, 0.02)',
  benchmarkLine: '#B01763',
  sma20Line: '#0B3D91',
  sma50Line: '#B01763',
  candleUp: '#006C45',
  candleDown: '#BB0F43',
  legendFilings: '#0B3D91',
  legendCatalysts: '#B01763',
  legendEtfRebal: '#0077A8',
  radarStroke: '#0077A8',
  radarFill: 'rgba(0, 163, 217, 0.16)',
};

export const CHART_PALETTE_DARK: ChartPalette = {
  stockLine: '#2EC4F1',
  areaLine: '#2EC4F1',
  areaTop: 'rgba(46, 196, 241, 0.32)',
  areaBottom: 'rgba(46, 196, 241, 0.02)',
  benchmarkLine: '#FF75BC',
  sma20Line: '#2EC4F1',
  sma50Line: '#FF75BC',
  candleUp: '#4ADE80',
  candleDown: '#FF5CAE',
  legendFilings: '#60A5FA',
  legendCatalysts: '#FF75BC',
  legendEtfRebal: '#2EC4F1',
  radarStroke: '#2EC4F1',
  radarFill: 'rgba(46, 196, 241, 0.20)',
};

export function getChartPalette(theme: ThemeMode): ChartPalette {
  return theme === 'dark' ? CHART_PALETTE_DARK : CHART_PALETTE_LIGHT;
}
