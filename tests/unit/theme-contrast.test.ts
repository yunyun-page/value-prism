import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  COMPARE_SERIES_COLORS,
  COMPARE_SERIES_COLORS_DARK,
  getCompareSeriesColors,
} from '@/client/components/charts/CompareReturnChart';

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
    expect(light).toEqual(['#1D4ED8', '#15803D', '#9333EA', '#D97706']);

    expect(dark).toEqual(COMPARE_SERIES_COLORS_DARK);
    expect(dark).toEqual(['#60A5FA', '#4ADE80', '#C084FC', '#FBBF24']);

    for (const color of light) {
      expect(contrastRatio(color, '#FFFFFF')).toBeGreaterThanOrEqual(3);
    }

    for (const color of dark) {
      expect(contrastRatio(color, '#111114')).toBeGreaterThanOrEqual(3);
    }
  });

  it('defines semantic solid accent button tokens and .vp-btn-primary in index.css', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/client/index.css'), 'utf8');

    expect(css).toContain('--accent-blue-solid: #1D4ED8;');
    expect(css).toContain('--accent-blue-solid-hover: #1E40AF;');
    expect(css).toContain('--accent-blue-solid: #2563EB;');
    expect(css).toContain('--accent-blue-solid-hover: #1D4ED8;');
    expect(css).toContain('--on-accent-blue: #FFFFFF;');
    expect(css).toMatch(/\.vp-btn-primary\s*\{[^}]*background:\s*var\(--accent-blue-solid\);[^}]*color:\s*var\(--on-accent-blue\);/s);
    expect(css).toMatch(/\.vp-btn-primary\s*\{[^}]*border:\s*1px solid transparent;/s);

    // Light primary button: #FFFFFF on #1D4ED8 (>= 4.5:1 text)
    expect(contrastRatio('#FFFFFF', '#1D4ED8')).toBeGreaterThanOrEqual(4.5);
    // Dark primary button: #FFFFFF on #2563EB (>= 4.5:1 text) and >= 3:1 against dark surfaces
    expect(contrastRatio('#FFFFFF', '#2563EB')).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio('#2563EB', '#111114')).toBeGreaterThanOrEqual(3);
    expect(contrastRatio('#2563EB', '#09090B')).toBeGreaterThanOrEqual(3);
  });
});
