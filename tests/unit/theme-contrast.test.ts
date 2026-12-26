import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  COMPARE_SERIES_COLORS,
  COMPARE_SERIES_COLORS_DARK,
  getCompareSeriesColors,
} from '@/client/components/charts/CompareReturnChart';
import {
  CHART_PALETTE_DARK,
  CHART_PALETTE_LIGHT,
  getChartPalette,
} from '@/client/components/charts/chartPalette';

function relativeLuminance(hex: string): number {
  const clean = hex.replace('#', '');
  const channels = [0, 2, 4].map((offset) => {
    const srgb = parseInt(clean.slice(offset, offset + 2), 16) / 255;
    return srgb <= 0.03928 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrastRatio(hexA: string, hexB: string): number {
  const lumA = relativeLuminance(hexA);
  const lumB = relativeLuminance(hexB);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

describe('theme contrast tokens and comparison chart palette', () => {
  it('returns WCAG AA compliant chart series palettes for light and dark themes', () => {
    const light = getCompareSeriesColors('light');
    const dark = getCompareSeriesColors('dark');

    expect(light).toEqual(COMPARE_SERIES_COLORS);
    expect(light).toEqual(['#0077A8', '#0B3D91', '#B01763', '#006C45']);

    expect(dark).toEqual(COMPARE_SERIES_COLORS_DARK);
    expect(dark).toEqual(['#60A5FA', '#4ADE80', '#C084FC', '#FBBF24']);

    for (const color of light) {
      expect(contrastRatio(color, '#FFFFFF')).toBeGreaterThanOrEqual(3);
    }

    for (const color of dark) {
      expect(contrastRatio(color, '#0A1529')).toBeGreaterThanOrEqual(3);
    }
  });

  it('defines semantic solid accent button tokens and .vp-btn-primary in index.css', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/client/index.css'), 'utf8');

    expect(css).toContain('--accent-blue-solid: #0B3D91;');
    expect(css).toContain('--accent-blue-solid-hover: #082F73;');
    expect(css).toContain('--accent-blue-solid: #2563EB;');
    expect(css).toContain('--accent-blue-solid-hover: #1D4ED8;');
    expect(css).toContain('--on-accent-blue: #FFFFFF;');
    expect(css).toMatch(/\.vp-btn-primary\s*\{[^}]*background:\s*var\(--accent-blue-solid\);[^}]*color:\s*var\(--on-accent-blue\);/s);
    expect(css).toMatch(/\.vp-btn-primary\s*\{[^}]*border:\s*1px solid transparent;/s);

    // Light primary button: #FFFFFF on #0B3D91 (>= 4.5:1 text)
    expect(contrastRatio('#FFFFFF', '#0B3D91')).toBeGreaterThanOrEqual(4.5);
    // Dark primary button: #FFFFFF on #2563EB (>= 4.5:1 text) and >= 3:1 against dark surfaces
    expect(contrastRatio('#FFFFFF', '#2563EB')).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio('#2563EB', '#0A1529')).toBeGreaterThanOrEqual(3);
    expect(contrastRatio('#2563EB', '#060D1C')).toBeGreaterThanOrEqual(3);
  });

  it('defines WCAG 2.2 SC 1.4.11 --focus-ring and --border-control tokens and updates :focus-visible in index.css', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/client/index.css'), 'utf8');

    // Light and dark semantic tokens
    expect(css).toContain('--focus-ring: #0077A8;');
    expect(css).toContain('--focus-ring: #2EC4F1;');
    expect(css).toContain('--border-control: #647EA3;');
    expect(css).toContain('--border-control: #5C7DB0;');

    // Decorative card borders remain unchanged
    expect(css).toContain('--border-default: #D0E2F5;');
    expect(css).toContain('--border-default: #1D3766;');
    expect(css).toMatch(/\.vp-card\s*\{[^}]*border:\s*1px solid var\(--border-default\);/s);

    // Global :focus-visible uses var(--focus-ring) with 2px solid and 2px offset
    expect(css).toMatch(/:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--focus-ring\);[^}]*outline-offset:\s*2px;/s);

    // Focus ring >= 3:1 against all four surfaces in both themes
    const lightSurfaces = ['#FFFFFF', '#F6FAFF', '#EEF6FF', '#E4EFFB'];
    const darkSurfaces = ['#0A1529', '#060D1C', '#0F1E3A', '#14274A'];

    for (const surface of lightSurfaces) {
      expect(contrastRatio('#0077A8', surface)).toBeGreaterThanOrEqual(3);
    }
    for (const surface of darkSurfaces) {
      expect(contrastRatio('#2EC4F1', surface)).toBeGreaterThanOrEqual(3);
    }

    // Control border >= 3:1 against adjacent form/card surfaces in both themes
    for (const surface of ['#FFFFFF', '#F6FAFF', '#EEF6FF']) {
      expect(contrastRatio('#647EA3', surface)).toBeGreaterThanOrEqual(3);
    }
    for (const surface of ['#060D1C', '#0A1529', '#0F1E3A']) {
      expect(contrastRatio('#5C7DB0', surface)).toBeGreaterThanOrEqual(3);
    }
  });

  it('returns WCAG 2.2 SC 1.4.11 compliant theme chart palettes for ValuePrismChart and FactorRadarCard', () => {
    const light = getChartPalette('light');
    const dark = getChartPalette('dark');

    expect(light).toEqual(CHART_PALETTE_LIGHT);
    expect(dark).toEqual(CHART_PALETTE_DARK);

    expect(light.areaLine).toBe('#0077A8');
    expect(light.benchmarkLine).toBe('#B01763');
    expect(light.sma50Line).toBe('#B01763');
    expect(light.radarStroke).toBe('#0077A8');
    expect([light.legendFilings, light.legendCatalysts, light.legendEtfRebal]).toEqual([
      '#0B3D91',
      '#B01763',
      '#0077A8',
    ]);

    expect(dark.areaLine).toBe('#2EC4F1');
    expect(dark.benchmarkLine).toBe('#FF75BC');
    expect(dark.sma50Line).toBe('#FF75BC');
    expect(dark.radarStroke).toBe('#2EC4F1');
    expect([dark.legendFilings, dark.legendCatalysts, dark.legendEtfRebal]).toEqual([
      '#60A5FA',
      '#FF75BC',
      '#2EC4F1',
    ]);

    // Light chart strokes on #FFFFFF and legend dots on #EEF6FF / #FFFFFF
    for (const stroke of [light.stockLine, light.areaLine, light.benchmarkLine, light.sma20Line, light.sma50Line, light.radarStroke]) {
      expect(contrastRatio(stroke, '#FFFFFF')).toBeGreaterThanOrEqual(3);
    }
    for (const dot of [light.legendFilings, light.legendCatalysts, light.legendEtfRebal]) {
      expect(contrastRatio(dot, '#EEF6FF')).toBeGreaterThanOrEqual(3);
      expect(contrastRatio(dot, '#FFFFFF')).toBeGreaterThanOrEqual(3);
    }

    // Dark chart strokes on #0A1529 and legend dots on #0F1E3A / #0A1529
    for (const stroke of [dark.stockLine, dark.areaLine, dark.benchmarkLine, dark.sma20Line, dark.sma50Line, dark.radarStroke]) {
      expect(contrastRatio(stroke, '#0A1529')).toBeGreaterThanOrEqual(3);
    }
    for (const dot of [dark.legendFilings, dark.legendCatalysts, dark.legendEtfRebal]) {
      expect(contrastRatio(dot, '#0F1E3A')).toBeGreaterThanOrEqual(3);
      expect(contrastRatio(dot, '#0A1529')).toBeGreaterThanOrEqual(3);
    }
  });

  it('applies --border-control to form controls and preserves attributionLogo in ValuePrismChart', () => {
    const screenerSrc = readFileSync(
      resolve(process.cwd(), 'src/client/features/screener/components/ScreenerFilterBar.tsx'),
      'utf8',
    );
    const wireSrc = readFileSync(
      resolve(process.cwd(), 'src/client/features/wire/components/WireFilters.tsx'),
      'utf8',
    );
    const comboboxSrc = readFileSync(
      resolve(process.cwd(), 'src/client/components/ui/SearchCombobox.tsx'),
      'utf8',
    );
    const chartSrc = readFileSync(
      resolve(process.cwd(), 'src/client/components/charts/ValuePrismChart.tsx'),
      'utf8',
    );

    expect(screenerSrc.match(/var\(--border-control\)/g)?.length).toBe(6);
    expect(wireSrc.match(/var\(--border-control\)/g)?.length).toBe(3);
    expect(comboboxSrc).toContain("borderColor: 'var(--border-control)'");
    expect(chartSrc).toContain("selectedBenchmarkEtf ? 'var(--accent-blue-border)' : 'var(--border-control)'");
    expect(chartSrc).toContain('attributionLogo: true');
  });

  it('separates light-mode active blue toggle tokens from --bg-surface-subtle with WCAG AA contrast', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/client/index.css'), 'utf8');

    expect(css).toContain('--accent-blue-active-soft: #CCE7FF;');
    expect(css).toContain('--accent-blue-active-border: #0077A8;');
    expect(css).toContain('--accent-blue-active-soft: rgba(0, 163, 217, 0.24);');
    expect(css).toContain('--accent-blue-active-border: #2EC4F1;');

    // Light active blue ToggleChip: #0B3D91 text on #CCE7FF fill (>= 4.5:1)
    expect(contrastRatio('#0B3D91', '#CCE7FF')).toBeGreaterThanOrEqual(4.5);
    // Light active blue border #0077A8 against card surface #FFFFFF, subtle #EEF6FF, and active fill #CCE7FF (>= 3:1)
    expect(contrastRatio('#0077A8', '#FFFFFF')).toBeGreaterThanOrEqual(3);
    expect(contrastRatio('#0077A8', '#EEF6FF')).toBeGreaterThanOrEqual(3);
    expect(contrastRatio('#0077A8', '#CCE7FF')).toBeGreaterThanOrEqual(3);

    // Light active warning ToggleChip: #662C00 text on #FFF2E5 fill (>= 4.5:1) and #9B4500 border (>= 3:1)
    expect(contrastRatio('#662C00', '#FFF2E5')).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio('#9B4500', '#FFFFFF')).toBeGreaterThanOrEqual(3);
    expect(contrastRatio('#9B4500', '#FFF2E5')).toBeGreaterThanOrEqual(3);

    // Dark active borders against dark card surface #0A1529 (>= 3:1)
    expect(contrastRatio('#2EC4F1', '#0A1529')).toBeGreaterThanOrEqual(3);
    expect(contrastRatio('#FBBF24', '#0A1529')).toBeGreaterThanOrEqual(3);

    // StatusBadge semantic light-mode inks on soft surfaces (>= 4.5:1)
    expect(contrastRatio('#004D30', '#E6F7EF')).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio('#80072B', '#FFECEF')).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio('#662C00', '#FFF2E5')).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio('#2B4268', '#EEF6FF')).toBeGreaterThanOrEqual(4.5);
  });
});
