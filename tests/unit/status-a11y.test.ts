import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { Star } from 'lucide-react';
import { describe, expect, it } from 'vitest';
import { PageSkeleton } from '@/client/components/AsyncState';
import { StatusBadge, type StatusBadgeTone } from '@/client/components/ui/StatusBadge';
import { ToggleChip } from '@/client/components/ui/ToggleChip';
import { ComparePage } from '@/client/features/compare/ComparePage';
import { CompareHeader } from '@/client/features/compare/components/CompareHeader';
import { PortfolioXRayCard } from '@/client/features/etfs/components/PortfolioXRayCard';
import { CatalystWire } from '@/client/features/pulse/components/CatalystWire';
import { ValueScorecards } from '@/client/features/stock-workbench/components/ValueScorecards';
import { PipelineStatusStrip } from '@/client/features/wire/components/PipelineStatusStrip';
import { SyncRunHistory } from '@/client/features/sync/components/SyncRunHistory';
import { I18nProvider, type Locale, type TranslationKey } from '@/client/lib/i18n';
import en from '@/client/lib/locales/en';
import ko from '@/client/lib/locales/ko';
import type { AnchorEtf } from '@/shared/types';
import type { AiProvenance, FundamentalImpact, NewsEventCluster, Security } from '@/shared/types';
import type { SyncStatusResponse } from '@/client/features/wire/wire.types';
import type { SyncHealthReport, SyncStageResult } from '@/shared/types';

const DICTIONARY: Record<Locale, Record<TranslationKey, string>> = { en, ko };
function renderWithLocale(locale: Locale, element: ReturnType<typeof createElement>): string {
  return renderToStaticMarkup(
    createElement(I18nProvider, {
      initialLocale: locale,
      children: createElement(MemoryRouter, null, element),
    }),
  );
}

const SAMPLE_ETFS: AnchorEtf[] = [
  {
    id: 'etf-iwvl',
    ticker: 'IWVL',
    name: 'iShares Edge MSCI World Value Factor UCITS ETF',
    issuer: 'iShares',
    indexName: 'MSCI World Enhanced Value Index',
    regionScope: 'Developed Markets',
    terPct: 0.3,
    rebalanceFreq: 'Semi-Annual',
    strategyType: 'sector_relative_value',
    aumBillionsUsd: 5.1,
    holdingsCount: 400,
    weightedPe: 11.2,
    weightedPb: 1.4,
    priceUsd: 42.5,
    dayChangePct: 0.45,
    lastSyncedAt: '2026-12-24T00:00:00Z',
  },
  {
    id: 'etf-avdv',
    ticker: 'AVDV',
    name: 'Avantis International Small Cap Value ETF',
    issuer: 'Avantis',
    indexName: 'MSCI World ex USA Small Cap Value',
    regionScope: 'Developed ex-US',
    terPct: 0.36,
    rebalanceFreq: 'Continuous',
    strategyType: 'small_cap_value',
    aumBillionsUsd: 6.2,
    holdingsCount: 1200,
    weightedPe: 9.8,
    weightedPb: 1.1,
    priceUsd: 68.1,
    dayChangePct: -0.15,
    lastSyncedAt: '2026-12-24T00:00:00Z',
  },
];

describe('PageSkeleton status announcements', () => {
  it('exposes role="status", aria-busy="true", localized sr-only text, and aria-hidden only on decorative blocks (en & ko)', () => {
    for (const locale of ['en', 'ko'] as const) {
      const html = renderWithLocale(locale, createElement(PageSkeleton, { blocks: 3 }));

      expect(html).toContain('role="status"');
      expect(html).toContain('aria-busy="true"');
      expect(html).not.toMatch(/<div[^>]*role="status"[^>]*aria-hidden="true"/);
      expect(html).toContain(`<span class="sr-only">${DICTIONARY[locale]['common.loadingView']}</span>`);

      const hiddenBlocks = [...html.matchAll(/<div aria-hidden="true" class="h-(?:16|80|64) rounded-2xl"/g)];
      expect(hiddenBlocks).toHaveLength(3);
    }
  });

  it('supports an optional custom label prop', () => {
    const html = renderWithLocale(
      'ko',
      createElement(PageSkeleton, { blocks: 2, label: DICTIONARY.ko['compare.loading'] }),
    );
    expect(html).toContain(`<span class="sr-only">${DICTIONARY.ko['compare.loading']}</span>`);
  });
});

describe('ComparePage and CompareHeader status announcements', () => {
  it('ComparePage renders PageSkeleton with localized compare.loading text while initial items load (en & ko)', () => {
    for (const locale of ['en', 'ko'] as const) {
      const html = renderWithLocale(locale, createElement(ComparePage));

      expect(html).toContain('role="status"');
      expect(html).toContain('aria-busy="true"');
      expect(html).toContain(`<span class="sr-only">${DICTIONARY[locale]['compare.loading']}</span>`);
    }
  });

  it('CompareHeader keeps StatusAnnouncer mounted when idle and announces localized copy confirmation when copied (en & ko)', () => {
    for (const locale of ['en', 'ko'] as const) {
      const idleHtml = renderWithLocale(
        locale,
        createElement(CompareHeader, { copied: false, onCopyShareUrl: () => {} }),
      );
      expect(idleHtml).toContain(
        '<div role="status" aria-live="polite" aria-atomic="true" class="sr-only"></div>',
      );
      const idleSvgs = [...idleHtml.matchAll(/<svg\b([^>]*)>/g)];
      expect(idleSvgs.length).toBeGreaterThan(0);
      for (const [, attrs] of idleSvgs) {
        expect(attrs).toContain('aria-hidden="true"');
      }

      const copiedHtml = renderWithLocale(
        locale,
        createElement(CompareHeader, { copied: true, onCopyShareUrl: () => {} }),
      );
      expect(copiedHtml).toContain(
        `<div role="status" aria-live="polite" aria-atomic="true" class="sr-only">${DICTIONARY[locale]['compare.copied']}</div>`,
      );
      const copiedSvgs = [...copiedHtml.matchAll(/<svg\b([^>]*)>/g)];
      expect(copiedSvgs.length).toBeGreaterThan(0);
      for (const [, attrs] of copiedSvgs) {
        expect(attrs).toContain('aria-hidden="true"');
      }
    }
  });
});

describe('PortfolioXRayCard status announcer', () => {
  it('mounts a persistent visually hidden StatusAnnouncer that stays silent on initial render (en & ko)', () => {
    for (const locale of ['en', 'ko'] as const) {
      const html = renderWithLocale(locale, createElement(PortfolioXRayCard, { etfs: SAMPLE_ETFS }));

      expect(html).toContain(
        '<div role="status" aria-live="polite" aria-atomic="true" class="sr-only"></div>',
      );
      expect(html).not.toContain(DICTIONARY[locale]['etfs.xrayUpdated']);
    }
  });
});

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
    expect(koHtml).toContain('<span class="sr-only"> (선행 P/E 섹터 중앙값 상회)</span>');
  });
});

function renderWithI18n(node: ReactNode, locale: Locale = 'en'): string {
  return renderToStaticMarkup(createElement(I18nProvider, { initialLocale: locale, children: node }));
}

function makeSyncStatus(restrictedExchanges: string[]): SyncStatusResponse {
  return {
    cronSchedule: '0 6 * * 1-5',
    adapters: {
      marketData: 'twelve-data',
      fx: 'frankfurter-v2',
    },
    marketDataQuota: {
      dailyUsed: 120,
      dailyCap: 800,
      minuteUsed: 3,
      minuteCap: 8,
      restrictedExchanges,
    },
    latestRun: {
      id: 'run-1',
      startedAt: '2026-12-20T06:00:00Z',
      completedAt: '2026-12-20T06:01:30Z',
      triggerSource: 'cron',
      status: 'completed',
      fxUpdated: 14,
      quotesUpdated: 42,
      newsIngested: 10,
      newsGatedOut: 2,
      newsClustersUpserted: 5,
      filingsUpserted: 4,
      briefingsUpdated: 1,
      reportsRefreshed: 3,
      allowlistRejected: 0,
      stepSummary: [
        { stage: 'fx_ecb', status: 'ok', count: 14, detail: 'Updated 14 rates', durationMs: 210 },
      ],
    },
    recentRuns: [],
  };
}

function makeSyncHealthReport(stepSummary: SyncStageResult[]): SyncHealthReport {
  return {
    checkedAt: '2026-12-20T12:00:00Z',
    overallStatus: 'operational',
    cronSchedule: '0 6 * * 1-5',
    environment: 'development',
    storage: { database: 'd1', cache: 'kv' },
    sources: [],
    marketDataQuota: null,
    latestRun: null,
    recentRuns: [
      {
        id: 'run-1',
        startedAt: '2026-12-20T06:00:00Z',
        completedAt: '2026-12-20T06:02:00Z',
        triggerSource: 'cron',
        status: 'completed',
        fxUpdated: 14,
        quotesUpdated: 50,
        newsIngested: 0,
        newsGatedOut: 0,
        newsClustersUpserted: 0,
        filingsUpserted: 0,
        briefingsUpdated: 0,
        reportsRefreshed: 0,
        allowlistRejected: 0,
        stepSummary,
      },
    ],
    summary: {
      total: 1,
      operational: 1,
      fallback: 0,
      stale: 0,
      error: 0,
      skipped: 0,
      notConfigured: 0,
      notApplicable: 0,
      unknown: 0,
    },
  };
}

describe('Keyboard status disclosure buttons (WCAG 2.2 SC 2.1.1)', () => {
  describe('PipelineStatusStrip', () => {
    it('omits title and renders a native disclosure button when restrictedExchanges is non-empty', () => {
      const html = renderWithI18n(
        createElement(PipelineStatusStrip, {
          syncStatus: makeSyncStatus(['XTKS', 'XLON']),
        }),
      );

      expect(html).not.toContain('title=');
      expect(html).toContain('<button type="button"');
      expect(html).toContain('aria-expanded="false"');
      expect(html).toMatch(/aria-controls="[^"]+"/);
      expect(html).toContain('120/800');
      expect(html).toContain('3/8');
      expect(html).toContain('2 MICs plan-skipped');
      expect(html).toContain('min-h-[24px]');

      const svgs = [...html.matchAll(/<svg\b([^>]*)>/g)];
      expect(svgs.length).toBeGreaterThan(0);
      for (const [, attrs] of svgs) {
        expect(attrs).toContain('aria-hidden="true"');
      }
    });

    it('omits title and renders a plain non-interactive span when restrictedExchanges is empty', () => {
      const html = renderWithI18n(
        createElement(PipelineStatusStrip, {
          syncStatus: makeSyncStatus([]),
        }),
      );

      expect(html).not.toContain('title=');
      expect(html).not.toContain('<button');
      expect(html).not.toContain('aria-expanded');
      expect(html).not.toContain('aria-controls');
      expect(html).toContain('120/800');
      expect(html).toContain('3/8');
    });
  });

  describe('SyncRunHistory', () => {
    it('omits title and renders StageChip as a native disclosure button with min-h-[44px] sm:min-h-7 when stage.detail is non-empty', () => {
      const report = makeSyncHealthReport([
        { stage: 'fx_ecb', status: 'ok', count: 14, detail: 'Updated 14 ECB reference rates', durationMs: 250 },
        { stage: 'quotes', status: 'error', count: 0, detail: 'Rate limit exceeded on XTKS', durationMs: 410 },
      ]);
      const html = renderWithI18n(
        createElement(SyncRunHistory, {
          data: report,
          nowTick: Date.parse('2026-12-20T12:00:00Z'),
        }),
      );

      expect(html).not.toContain('title=');
      const disclosureButtons = [...html.matchAll(/<button\b([^>]*)>/g)];
      expect(disclosureButtons).toHaveLength(2);
      for (const [, attrs] of disclosureButtons) {
        expect(attrs).toContain('type="button"');
        expect(attrs).toContain('aria-expanded="false"');
        expect(attrs).toMatch(/aria-controls="[^"]+"/);
        expect(attrs).toContain('min-h-[44px]');
        expect(attrs).toContain('sm:min-h-7');
      }

      const svgs = [...html.matchAll(/<svg\b([^>]*)>/g)];
      expect(svgs).toHaveLength(3);
      for (const [, attrs] of svgs) {
        expect(attrs).toContain('aria-hidden="true"');
      }
    });

    it('renders StageChip as a plain non-interactive span without title when stage.detail is empty or whitespace', () => {
      const report = makeSyncHealthReport([
        { stage: 'fx_ecb', status: 'ok', count: 14, detail: '', durationMs: 250 },
        { stage: 'filings', status: 'skipped', count: 0, detail: '   ', durationMs: 10 },
      ]);
      const html = renderWithI18n(
        createElement(SyncRunHistory, {
          data: report,
          nowTick: Date.parse('2026-12-20T12:00:00Z'),
        }),
      );

      expect(html).not.toContain('title=');
      expect(html).not.toContain('<button');
      expect(html).not.toContain('aria-expanded');
      expect(html).not.toContain('aria-controls');
      expect(html).toContain('ECB FX · ok · 14');
      expect(html).toContain('Filings · skipped · 0');
    });
  });
});
