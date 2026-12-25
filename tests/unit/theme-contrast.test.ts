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
