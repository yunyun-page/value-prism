import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { Star } from 'lucide-react';
import { describe, expect, it } from 'vitest';
import { StatusBadge, type StatusBadgeTone } from '@/client/components/ui/StatusBadge';
import { ToggleChip } from '@/client/components/ui/ToggleChip';
import { CatalystWire } from '@/client/features/pulse/components/CatalystWire';
import { ValueScorecards } from '@/client/features/stock-workbench/components/ValueScorecards';
import { I18nProvider, type Locale } from '@/client/lib/i18n';
import type { AiProvenance, FundamentalImpact, NewsEventCluster, Security } from '@/shared/types';

function renderWithProviders(node: ReactNode, locale: Locale = 'en'): string {
  return renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(I18nProvider, { initialLocale: locale, children: node }),
    ),
  );
}

const SAMPLE_PROVENANCE: AiProvenance = {
  aiGenerated: true,
  modelId: 'gemini-3.5-flash-lite',
  generatedAt: '2026-12-20T06:00:00Z',
  sourceUrls: ['https://example.com/catalyst'],
  regulation: 'EU_AI_ACT_ART_50',
  disclosureLabel: 'AI-generated summary',
};

function makeCluster(id: string, impact: FundamentalImpact, catalystType: NewsEventCluster['catalystType'] = 'buyback'): NewsEventCluster {
  return {
    id,
    primarySecurityId: `sec-${id}`,
    shareClassFigi: 'BBG001S5V8V9',
    primaryTicker: 'SHEL',
    securityName: 'Shell plc',
    countryCode: 'GB',
    catalystType,
    sentimentScore: impact === 'negative' ? -0.5 : 0.6,
    fundamentalImpact: impact,
    valueFactorAffected: 'shareholder_yield',
    englishHeadline: `${impact} catalyst headline`,
    aiSummaryBullets: ['Summary bullet 1'],
    sources: [
      {
        id: `src-${id}`,
        clusterId: id,
        title: 'Source headline',
        shortSnippet: 'Snippet',
        canonicalUrl: 'https://example.com/news',
        sourceDomain: 'example.com',
        language: 'en',
        publishedAt: '2026-12-20T06:00:00Z',
      },
    ],
    aiProvenance: SAMPLE_PROVENANCE,
    firstSeenAt: '2026-12-20T05:00:00Z',
    lastUpdatedAt: '2026-12-20T06:00:00Z',
  };
}

function makeSecurity(overrides: Partial<Security> = {}): Security {
  return {
    id: 'sec-1',
    shareClassFigi: 'BBG001S5T7X2',
    isin: 'US5951121038',
    name: 'Micron Technology',
    countryCode: 'US',
    region: 'North America',
    gicsSector: 'Information Technology',
    gicsIndustry: 'Semiconductors',
    etfOverlapCount: 4,
    valueStyleTags: ['sector_relative_value'],
    piotroskiFScore: 7,
    piotroskiSignals: {
      roaPositive: true,
      cfoPositive: true,
      roaImproving: true,
      accrualQuality: true,
      leverageDecreasing: false,
      liquidityImproving: true,
      noDilution: true,
      grossMarginImproving: true,
      assetTurnoverImproving: false,
    },
    fwdPe: 9.0,
    pbRatio: 1.8,
    evToCfo: 6.0,
    fcfYieldPct: 4.5,
    dividendYieldPct: 0.5,
    buybackYieldPct: 1.0,
    shareholderYieldPct: 1.5,
    marketCapUsdBillions: 110,
    dayChangePct: 1.4,
    updatedAt: '2026-12-20T00:00:00Z',
    ...overrides,
  };
}

describe('StatusBadge accessibility primitive', () => {
  it.each<[StatusBadgeTone, string, string]>([
    ['positive', 'var(--positive-soft)', 'var(--positive-ink)'],
    ['negative', 'var(--negative-soft)', 'var(--negative-ink)'],
    ['mixed', 'var(--warning-soft)', 'var(--warning-ink)'],
    ['neutral', 'var(--bg-surface-subtle)', 'var(--ink-secondary)'],
  ])('renders %s tone with aria-hidden icon, themed tokens, visible label, and sr-only context', (tone, bgToken, inkToken) => {
    const html = renderToStaticMarkup(
      createElement(StatusBadge, {
        tone,
        label: 'BUYBACK',
        srLabel: `${tone} impact`,
      }),
    );

    expect(html).toContain(`data-status-tone="${tone}"`);
    expect(html).toContain(`background:${bgToken}`);
    expect(html).toContain(`color:${inkToken}`);
    expect(html).toMatch(/<svg[^>]*aria-hidden="true"/);
    expect(html).toContain('<span>BUYBACK</span>');
    expect(html).toContain(`<span class="sr-only"> (${tone} impact)</span>`);
  });

  it('supports custom Star icon override and compact xs size', () => {
    const html = renderToStaticMarkup(
      createElement(StatusBadge, {
        tone: 'positive',
        size: 'xs',
        icon: Star,
        iconClassName: 'w-2.5 h-2.5 fill-current shrink-0',
        label: 'Beat',
        srLabel: 'beats sector median for Forward P/E',
      }),
    );

    expect(html).toContain('lucide-star');
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain('<span>Beat</span>');
    expect(html).toContain('<span class="sr-only"> (beats sector median for Forward P/E)</span>');
  });
});

describe('ToggleChip accessibility primitive', () => {
  it('renders pressed state with aria-pressed="true", Check icon, border-2, and active tone tokens', () => {
    const blueHtml = renderToStaticMarkup(
      createElement(ToggleChip, {
        pressed: true,
        onToggle: () => {},
        tone: 'blue',
        children: 'SMA 20',
      }),
    );

    expect(blueHtml).toContain('type="button"');
    expect(blueHtml).toContain('aria-pressed="true"');
    expect(blueHtml).toContain('border-2');
    expect(blueHtml).toContain('lucide-check');
    expect(blueHtml).toMatch(/<svg[^>]*aria-hidden="true"/);
    expect(blueHtml).toContain('background:var(--accent-blue-active-soft)');
    expect(blueHtml).toContain('border-color:var(--accent-blue-active-border)');
    expect(blueHtml).toContain('color:var(--accent-blue-ink)');
    expect(blueHtml).toContain('<span>SMA 20</span>');

    const warningHtml = renderToStaticMarkup(
      createElement(ToggleChip, {
        pressed: true,
        onToggle: () => {},
        tone: 'warning',
        children: 'SMA 50',
      }),
    );
    expect(warningHtml).toContain('aria-pressed="true"');
    expect(warningHtml).toContain('border-2');
    expect(warningHtml).toContain('lucide-check');
    expect(warningHtml).toContain('background:var(--warning-soft)');
    expect(warningHtml).toContain('border-color:var(--warning)');
    expect(warningHtml).toContain('color:var(--warning-ink)');
  });

  it('renders unpressed state with aria-pressed="false", no Check icon, 1px border, and neutral surface', () => {
    const html = renderToStaticMarkup(
      createElement(ToggleChip, {
        pressed: false,
        onToggle: () => {},
        tone: 'blue',
        children: 'SMA 20',
      }),
    );

    expect(html).toContain('type="button"');
    expect(html).toContain('aria-pressed="false"');
    expect(html).not.toContain('border-2');
    expect(html).not.toContain('<svg');
    expect(html).toContain('background:var(--bg-surface-subtle)');
    expect(html).toContain('border-color:var(--border-default)');
    expect(html).toContain('color:var(--ink-muted)');
  });
});

describe('Migrated non-color status cues in CatalystWire and ValueScorecards', () => {
  it('CatalystWire renders StatusBadge icons and localized sr-only sentiment text for all four FundamentalImpact values', () => {
    const clusters: NewsEventCluster[] = [
      makeCluster('1', 'positive', 'buyback'),
      makeCluster('2', 'negative', 'earnings_guidance'),
      makeCluster('3', 'mixed', 'mna_spinoff'),
      makeCluster('4', 'neutral', 'macro_fx'),
    ];

    const enHtml = renderWithProviders(
      createElement(CatalystWire, {
        filteredWire: clusters,
        catalystFilter: 'all',
        onCatalystFilterChange: () => {},
      }),
      'en',
    );

    expect(enHtml).toContain('data-status-tone="positive"');
    expect(enHtml).toContain('data-status-tone="negative"');
    expect(enHtml).toContain('data-status-tone="mixed"');
    expect(enHtml).toContain('data-status-tone="neutral"');
    expect(enHtml).toContain('<span class="sr-only"> (Positive impact)</span>');
    expect(enHtml).toContain('<span class="sr-only"> (Negative impact)</span>');
    expect(enHtml).toContain('<span class="sr-only"> (Mixed impact)</span>');
    expect(enHtml).toContain('<span class="sr-only"> (Neutral impact)</span>');
    expect(enHtml).toContain('lucide-trending-up');
    expect(enHtml).toContain('lucide-trending-down');
    expect(enHtml).toContain('lucide-circle-alert');
    expect(enHtml).toContain('lucide-minus');

    const koHtml = renderWithProviders(
      createElement(CatalystWire, {
        filteredWire: clusters,
        catalystFilter: 'all',
        onCatalystFilterChange: () => {},
      }),
      'ko',
    );
    expect(koHtml).toContain('<span class="sr-only"> (긍정적 영향)</span>');
    expect(koHtml).toContain('<span class="sr-only"> (부정적 영향)</span>');
    expect(koHtml).toContain('<span class="sr-only"> (혼합 영향)</span>');
    expect(koHtml).toContain('<span class="sr-only"> (중립 영향)</span>');
  });

  it('ValueScorecards renders Star Beat StatusBadge and sr-only context only for outperforming metrics (en & ko)', () => {
    // 3 better metrics (fwdPe 9 <= 12, evToCfo 6 <= 8, fcfYieldPct 4.5 >= 3.0)
    // 2 worse metrics (pbRatio 1.8 > 1.5, shareholderYieldPct 1.5 < 2.5)
    const security = makeSecurity();
    const sectorMedians = {
      fwdPe: 12.0,
      pbRatio: 1.5,
      evToCfo: 8.0,
      fcfYieldPct: 3.0,
      shareholderYieldPct: 2.5,
    };

    const enHtml = renderWithProviders(
      createElement(ValueScorecards, { security, sectorMedians }),
      'en',
    );

    const beatBadges = enHtml.match(/data-status-tone="positive"/g) ?? [];
    expect(beatBadges).toHaveLength(3);
    expect(enHtml).toContain('lucide-star');
    expect(enHtml).toContain('<span>Beat</span>');
    expect(enHtml).toContain('<span class="sr-only"> (beats sector median for Forward P/E)</span>');
    expect(enHtml).toContain('<span class="sr-only"> (beats sector median for EV / Operating Cash Flow)</span>');
    expect(enHtml).toContain('<span class="sr-only"> (beats sector median for Free Cash Flow Yield)</span>');
    expect(enHtml).not.toContain('beats sector median for Price / Book (P/B)');
    expect(enHtml).not.toContain('beats sector median for Total Shareholder Yield');

    const koHtml = renderWithProviders(
      createElement(ValueScorecards, { security, sectorMedians }),
      'ko',
    );
    expect(koHtml).toContain('<span>우위</span>');
    expect(koHtml).toContain('<span class="sr-only"> (Forward P/E 섹터 중앙값 상회)</span>');
  });
});
