import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { CheckCircle2, XCircle } from 'lucide-react';
import { describe, expect, it, vi } from 'vitest';
import {
  DataTable,
  DataTableBody,
  DataTableCell,
  DataTableColumnHeader,
  DataTableHead,
  DataTableRow,
  DataTableRowHeader,
  hasHorizontalOverflow,
  observeHorizontalOverflow,
  type OverflowResizeObserverLike,
} from '@/client/components/DataTable';
import { ExternalSourceLink, formatNewsSourceContext } from '@/client/components/ExternalSourceLink';
import { ProgressMeter } from '@/client/components/ProgressMeter';
import { StatusIcon } from '@/client/components/StatusIcon';
import { I18nProvider, type Locale, type TranslationKey } from '@/client/lib/i18n';
import en from '@/client/lib/locales/en';
import ko from '@/client/lib/locales/ko';

const DICTIONARY: Record<Locale, Record<TranslationKey, string>> = { en, ko };
import { PeersTable } from '@/client/features/stock-workbench/components/PeersTable';
import { StockDetailTabs } from '@/client/features/stock-workbench/components/StockDetailTabs';
import { ValueScorecards } from '@/client/features/stock-workbench/components/ValueScorecards';
import { ValuationMatrix } from '@/client/features/compare/components/ValuationMatrix';
import { SignalAndEtfMatrices } from '@/client/features/compare/components/SignalAndEtfMatrices';
import { AnchorEtfTable } from '@/client/features/etfs/components/AnchorEtfTable';
import { OverlapMatrix } from '@/client/features/etfs/components/OverlapMatrix';
import { HoldingsTable } from '@/client/features/etf-detail/components/HoldingsTable';
import { SyncRunHistory } from '@/client/features/sync/components/SyncRunHistory';
import { SyncQuotaPanel } from '@/client/features/sync/components/SyncQuotaPanel';
import { CatalystWire } from '@/client/features/pulse/components/CatalystWire';
import { RecentFilings } from '@/client/features/pulse/components/RecentFilings';
import { WireFilingsList } from '@/client/features/wire/components/WireFilingsList';
import { WireFilters } from '@/client/features/wire/components/WireFilters';
import { WireNewsList } from '@/client/features/wire/components/WireNewsList';
import type {
  AiProvenance,
  CompareSecurityItem,
  ExchangeListing,
  NewsEventCluster,
  RegulatoryFiling,
  Security,
  SyncHealthReport,
} from '@/shared/types';
import type { StockDetailResponse } from '@/client/features/stock-workbench/stock.types';
import type { EtfsResponse, OverlapResponse } from '@/client/features/etfs/etf.types';
import type { EtfDetailResponse } from '@/client/features/etf-detail/etfDetail.types';
import type { WireResponse } from '@/client/features/wire/wire.types';

function renderWithProviders(node: ReactNode, initialLocale: Locale = 'en'): string {
  return renderToStaticMarkup(
    createElement(MemoryRouter, null, createElement(I18nProvider, { initialLocale, children: node })),
  );
}

const SAMPLE_PROVENANCE: AiProvenance = {
  aiGenerated: true,
  modelId: 'gemini-3.5-flash-lite',
  generatedAt: '2026-12-19T12:05:00Z',
  sourceUrls: ['https://www.sec.gov/example'],
  regulation: 'EU_AI_ACT_ART_50',
  disclosureLabel: 'AI-generated summary',
};

function makeSecurity(overrides: Partial<Security> = {}): Security {
  return {
    id: 'sec-1',
    shareClassFigi: 'BBG001TEST01',
    isin: 'US0000000001',
    name: 'Alpha Value Corp',
    countryCode: 'US',
    region: 'North America',
    gicsSector: 'Energy',
    gicsIndustry: 'Integrated Oil & Gas',
    etfOverlapCount: 4,
    valueStyleTags: ['deep_absolute_value'],
    piotroskiFScore: 8,
    piotroskiSignals: {
      roaPositive: true,
      cfoPositive: true,
      roaImproving: true,
      accrualQuality: true,
      leverageDecreasing: false,
      liquidityImproving: true,
      noDilution: true,
      grossMarginImproving: true,
      assetTurnoverImproving: true,
    },
    fwdPe: 9.2,
    pbRatio: 1.1,
    evToCfo: 5.4,
    fcfYieldPct: 9.8,
    dividendYieldPct: 3.5,
    buybackYieldPct: 2.5,
    shareholderYieldPct: 6.0,
    marketCapUsdBillions: 45,
    dayChangePct: 1.2,
    updatedAt: '2026-12-20T00:00:00Z',
    ...overrides,
  };
}

function makeListing(securityId: string, localTicker: string): ExchangeListing {
  return {
    id: `lst-${securityId}`,
    securityId,
    mic: 'XNYS',
    exchangeName: 'NYSE',
    localTicker,
    currency: 'USD',
    ianaTimezone: 'America/New_York',
    isPrimary: true,
    delayType: 'EOD',
    lastPrice: 100,
    dayChangePct: 1.2,
  };
}

function makeCompareItem(id: string, ticker: string, fwdPe: number, fScore: number): CompareSecurityItem {
  const security = makeSecurity({
    id,
    shareClassFigi: `BBG001${ticker}`,
    name: `${ticker} Corp`,
    fwdPe,
    piotroskiFScore: fScore,
  });
  return {
    security,
    primaryListing: makeListing(id, ticker),
    etfHoldings: [
      {
        id: `hld-${id}`,
        etfTicker: 'IWVL',
        securityId: id,
        weightPct: 2.34,
        asOfDate: '2026-12-20',
        marketValueUsdMillions: 120,
        sharesHeld: 1_200_000,
      },
    ],
    valueTrapReport: null,
    normalizedSeries: [
      { timestampSec: 1700000000, pctReturn: 0, close: 100 },
      { timestampSec: 1700086400, pctReturn: 5, close: 105 },
    ],
    periodReturnPct: 5,
    rangeHigh: 120,
    rangeLow: 80,
  };
}

describe('Shared accessibility primitives', () => {
  it('DataTable renders sr-only caption, overflow-x-auto wrapper, scope="col", and scope="row"', () => {
    const html = renderToStaticMarkup(
      createElement(
        DataTable,
        { caption: 'Sample Financial Table', className: 'w-full' },
        createElement(
          DataTableHead,
          null,
          createElement(
            DataTableRow,
            null,
            createElement(DataTableColumnHeader, null, 'Ticker'),
            createElement(DataTableColumnHeader, null, 'P/E'),
          ),
        ),
        createElement(
          DataTableBody,
          null,
          createElement(
            DataTableRow,
            null,
            createElement(DataTableRowHeader, null, 'ALPH'),
            createElement(DataTableCell, null, '9.2x'),
          ),
        ),
      ),
    );

    expect(html).toContain('class="overflow-x-auto focus-visible:-outline-offset-2"');
    expect(html).toMatch(/<caption id="[^"]+" class="sr-only">Sample Financial Table<\/caption>/);
    expect(html).not.toContain('tabindex="0"');
    expect(html).not.toContain('role="region"');
    expect(html).toContain('<th scope="col">Ticker</th>');
    expect(html).toContain('<th scope="col">P/E</th>');
    expect(html).toContain('<th scope="row">ALPH</th>');
    expect(html).toContain('<td>9.2x</td>');
  });

  it('DataTable supports aria-labelledby without rendering an empty caption', () => {
    const html = renderToStaticMarkup(
      createElement(
        DataTable,
        { 'aria-labelledby': 'tbl-heading' },
        createElement(DataTableBody, null),
      ),
    );

    expect(html).toContain('aria-labelledby="tbl-heading"');
    expect(html).not.toContain('<caption');
    expect(html).not.toContain('tabindex="0"');
    expect(html).not.toContain('role="region"');
  });

  it('hasHorizontalOverflow applies a 1px tolerance and handles null containers', () => {
    expect(hasHorizontalOverflow(null)).toBe(false);
    expect(hasHorizontalOverflow({ scrollWidth: 680, clientWidth: 680 })).toBe(false);
    expect(hasHorizontalOverflow({ scrollWidth: 681, clientWidth: 680 })).toBe(false);
    expect(hasHorizontalOverflow({ scrollWidth: 682, clientWidth: 680 })).toBe(true);
  });

  it('observeHorizontalOverflow observes both wrapper and table, toggles on width changes, and cleans up', () => {
    let wrapperWidth = { scrollWidth: 840, clientWidth: 1024 };
    const wrapper = {
      get scrollWidth() {
        return wrapperWidth.scrollWidth;
      },
      get clientWidth() {
        return wrapperWidth.clientWidth;
      },
    } as unknown as HTMLElement;
    const table = {} as Element;

    let observerCallback: (() => void) | null = null;
    const observeSpy = vi.fn();
    const disconnectSpy = vi.fn();

    class FakeResizeObserver implements OverflowResizeObserverLike {
      constructor(cb: () => void) {
        observerCallback = cb;
      }
      observe(target: Element) {
        observeSpy(target);
      }
      disconnect() {
        disconnectSpy();
      }
    }

    let resizeListener: (() => void) | null = null;
    const removeResizeSpy = vi.fn();
    const states: boolean[] = [];

    const cleanup = observeHorizontalOverflow(
      wrapper,
      table,
      (next) => states.push(next),
      {
        ResizeObserverCtor: FakeResizeObserver,
        addResizeListener: (listener) => {
          resizeListener = listener;
          return removeResizeSpy;
        },
      },
    );

    expect(observeSpy).toHaveBeenCalledTimes(2);
    expect(observeSpy).toHaveBeenNthCalledWith(1, wrapper);
    expect(observeSpy).toHaveBeenNthCalledWith(2, table);
    expect(states).toEqual([false]);

    // Container shrinks below table width -> overflowing becomes true
    wrapperWidth = { scrollWidth: 840, clientWidth: 480 };
    observerCallback!();
    expect(states).toEqual([false, true]);

    // Redundant measurement with no state change does not emit duplicate notification
    observerCallback!();
    expect(states).toEqual([false, true]);

    // Window resize widens container again -> overflowing returns to false
    wrapperWidth = { scrollWidth: 840, clientWidth: 900 };
    resizeListener!();
    expect(states).toEqual([false, true, false]);

    cleanup();
    expect(disconnectSpy).toHaveBeenCalledTimes(1);
    expect(removeResizeSpy).toHaveBeenCalledTimes(1);
  });

  it('observeHorizontalOverflow degrades safely when ResizeObserver is unavailable or wrapper is null', () => {
    const nullStates: boolean[] = [];
    const nullCleanup = observeHorizontalOverflow(null, null, (next) => nullStates.push(next));
    expect(nullStates).toEqual([false]);
    nullCleanup();

    const fallbackStates: boolean[] = [];
    const wrapper = { scrollWidth: 600, clientWidth: 600 } as unknown as HTMLElement;
    const fallbackCleanup = observeHorizontalOverflow(wrapper, null, (next) => fallbackStates.push(next));
    expect(fallbackStates).toEqual([false]);
    fallbackCleanup();
  });

  it('StatusIcon exposes role="img" and aria-label without aria-hidden="true"', () => {
    const passHtml = renderToStaticMarkup(createElement(StatusIcon, { icon: CheckCircle2, label: 'Pass' }));
    const failHtml = renderToStaticMarkup(createElement(StatusIcon, { icon: XCircle, label: 'Fail' }));

    expect(passHtml).toContain('role="img"');
    expect(passHtml).toContain('aria-label="Pass"');
    expect(passHtml).not.toContain('aria-hidden="true"');

    expect(failHtml).toContain('role="img"');
    expect(failHtml).toContain('aria-label="Fail"');
    expect(failHtml).not.toContain('aria-hidden="true"');
  });

  it('ProgressMeter exposes full ARIA progressbar semantics and clamps out-of-range values', () => {
    const normalHtml = renderToStaticMarkup(
      createElement(ProgressMeter, { label: 'Daily quota', value: 250, max: 800 }),
    );
    expect(normalHtml).toContain('role="progressbar"');
    expect(normalHtml).toContain('aria-label="Daily quota"');
    expect(normalHtml).toContain('aria-valuemin="0"');
    expect(normalHtml).toContain('aria-valuemax="800"');
    expect(normalHtml).toContain('aria-valuenow="250"');
    expect(normalHtml).toContain('aria-valuetext="250 of 800 (31%)"');
    expect(normalHtml).not.toContain('aria-hidden');

    const overflowHtml = renderToStaticMarkup(
      createElement(ProgressMeter, { label: 'Over cap', value: 950, max: 800 }),
    );
    expect(overflowHtml).toContain('aria-valuenow="800"');
    expect(overflowHtml).toContain('width:100%');

    const zeroMaxHtml = renderToStaticMarkup(
      createElement(ProgressMeter, { label: 'Zero cap', value: 10, max: 0 }),
    );
    expect(zeroMaxHtml).toContain('aria-valuemax="0"');
    expect(zeroMaxHtml).toContain('aria-valuenow="0"');
    expect(zeroMaxHtml).toContain('width:0%');
  });

  it('ExternalSourceLink preserves visible label and appends sr-only issuer, regime, docCode, and localized new-tab notice', () => {
    const html = renderWithProviders(
      createElement(ExternalSourceLink, {
        href: 'https://www.sec.gov/example',
        label: 'Official Source',
        ticker: 'XOM',
        regime: 'SEC_EDGAR',
        docCode: '10-K',
      }),
    );

    expect(html).toContain('href="https://www.sec.gov/example"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain('<span>Official Source</span>');
    expect(html).toContain('<span class="sr-only"> — XOM (SEC EDGAR 10-K)</span>');
    expect(html).toContain('<span class="sr-only"> (opens in a new tab)</span>');
    expect(html.indexOf('<span>Official Source</span>')).toBeLessThan(
      html.indexOf('<span class="sr-only"> — XOM (SEC EDGAR 10-K)</span>'),
    );
  });

  it('ExternalSourceLink supports general news context, headline trimming, Korean localization, and non-blank targets', () => {
    const longHeadline =
      'Exxon Mobil expands global share repurchase authorization and raises quarterly dividend guidance across developed markets';
    const formatted = formatNewsSourceContext('XOM', longHeadline, 60);
    expect(formatted.startsWith('XOM: ')).toBe(true);
    expect(formatted.endsWith('…')).toBe(true);
    expect(formatted.length).toBeLessThanOrEqual('XOM: '.length + 60);

    const enNewsHtml = renderWithProviders(
      createElement(ExternalSourceLink, {
        href: 'https://www.reuters.com/markets/xom',
        label: 'reuters.com (EN)',
        context: formatNewsSourceContext('XOM', 'Exxon expands buyback'),
      }),
      'en',
    );
    expect(enNewsHtml).toContain(
      '<span>reuters.com (EN)</span><span class="sr-only"> — XOM: Exxon expands buyback</span><span class="sr-only"> (opens in a new tab)</span>',
    );

    const koFilingHtml = renderWithProviders(
      createElement(ExternalSourceLink, {
        href: 'https://www.sec.gov/example',
        label: '공식 출처',
        ticker: 'XOM',
        regime: '미국 SEC EDGAR',
        docCode: '10-K',
      }),
      'ko',
    );
    expect(koFilingHtml).toContain(
      '<span>공식 출처</span><span class="sr-only"> — XOM (미국 SEC EDGAR 10-K)</span><span class="sr-only"> (새 탭에서 열림)</span>',
    );

    const sameTabHtml = renderWithProviders(
      createElement(ExternalSourceLink, {
        href: 'https://www.tradingview.com/',
        label: 'Charts powered by TradingView',
        target: '_self',
        iconPosition: 'end',
      }),
      'en',
    );
    expect(sameTabHtml).toContain('<span>Charts powered by TradingView</span>');
    expect(sameTabHtml).not.toContain('opens in a new tab');
  });
});

describe('Migrated tables and widgets accessibility semantics', () => {
  it('PeersTable uses DataTable semantics and marks the active peer with a non-color Current badge', () => {
    const current = makeSecurity({ id: 'sec-1', name: 'Alpha Value Corp' });
    const peer = makeSecurity({ id: 'sec-2', shareClassFigi: 'BBG001TEST02', name: 'Beta Energy' });
    const peers: StockDetailResponse['peers'] = [
      { ...current, primaryTicker: 'ALPH', primaryMic: 'XNYS', thesisStatus: 'strengthening' },
      { ...peer, primaryTicker: 'BETA', primaryMic: 'XNYS', thesisStatus: 'intact' },
    ];
    const html = renderWithProviders(
      createElement(PeersTable, {
        security: current,
        peers,
      }),
    );

    expect(html).toMatch(/<h2 id="[^"]+"[^>]*>Global Developed Sector Peers/);
    expect(html).toMatch(/<table[^>]*aria-labelledby="[^"]+"/);
    expect(html).toContain('<th scope="col"');
    expect(html).toContain('<th scope="row"');
    expect(html).toContain('aria-current="true"');
    expect(html).toContain('>Current</span>');
  });

  it('ValuationMatrix uses DataTable semantics and marks best metric cells with non-color Best badge and sr-only text', () => {
    const items = [makeCompareItem('1', 'ALPH', 8.5, 8), makeCompareItem('2', 'BETA', 12.4, 6)];
    const html = renderWithProviders(createElement(ValuationMatrix, { items, range: '1Y' }));

    expect(html).toMatch(/<h2 id="[^"]+"[^>]*>Valuation &amp; Shareholder Return Matrix/);
    expect(html).toMatch(/<table[^>]*aria-labelledby="[^"]+"/);
    expect(html).toContain('<th scope="col"');
    expect(html).toContain('<th scope="row"');
    expect(html).toContain('>Best</span>');
    expect(html).toContain('<span class="sr-only"> (best value for ');
  });

  it('SignalAndEtfMatrices uses DataTable for both matrices and StatusIcon for Piotroski pass/fail', () => {
    const items = [makeCompareItem('1', 'ALPH', 8.5, 8), makeCompareItem('2', 'BETA', 12.4, 6)];
    const html = renderWithProviders(createElement(SignalAndEtfMatrices, { items }));

    const labelledTables = html.match(/<table[^>]*aria-labelledby="[^"]+"/g) ?? [];
    expect(labelledTables).toHaveLength(2);
    expect(html).toContain('<th scope="col"');
    expect(html).toContain('<th scope="row"');
    expect(html).toContain('role="img"');
    expect(html).toContain('aria-label="Pass"');
    expect(html).toContain('aria-label="Fail"');
  });

  it('AnchorEtfTable uses DataTable with sr-only caption, scope="col", and scope="row"', () => {
    const etfs: EtfsResponse['etfs'] = [
      {
        id: 'etf-iwvl',
        ticker: 'IWVL',
        name: 'iShares Edge MSCI World Value Factor UCITS ETF',
        issuer: 'BlackRock',
        indexName: 'MSCI World Enhanced Value',
        strategyType: 'sector_relative_value',
        regionScope: 'Global Developed',
        terPct: 0.3,
        rebalanceFreq: 'May / Nov',
        aumBillionsUsd: 4.5,
        holdingsCount: 400,
        indexedHoldingsCount: 12,
        weightedPe: 11.2,
        weightedPb: 1.4,
        priceUsd: 42.5,
        dayChangePct: 0.45,
        lastSyncedAt: '2026-12-20T06:00:00Z',
      },
    ];
    const html = renderWithProviders(createElement(AnchorEtfTable, { etfs }));

    expect(html).toMatch(/<caption id="[^"]+" class="sr-only">/);
    expect(html).toContain('<th scope="col"');
    expect(html).toContain('<th scope="row"');
  });

  it('OverlapMatrix uses DataTable with aria-labelledby, scope="col", and scope="row"', () => {
    const overlap: OverlapResponse = {
      etfTickers: ['IWVL', 'DFIV'],
      matrix: {
        IWVL: {
          IWVL: { etfA: 'IWVL', etfB: 'IWVL', sharedCount: 10, weightOverlapPct: 100, countOverlapPct: 100, sharedHoldings: [] },
          DFIV: { etfA: 'IWVL', etfB: 'DFIV', sharedCount: 3, weightOverlapPct: 24.5, countOverlapPct: 30, sharedHoldings: [] },
        },
        DFIV: {
          IWVL: { etfA: 'DFIV', etfB: 'IWVL', sharedCount: 3, weightOverlapPct: 24.5, countOverlapPct: 30, sharedHoldings: [] },
          DFIV: { etfA: 'DFIV', etfB: 'DFIV', sharedCount: 10, weightOverlapPct: 100, countOverlapPct: 100, sharedHoldings: [] },
        },
      },
    };
    const html = renderWithProviders(
      createElement(OverlapMatrix, {
        overlap,
        overlapMode: 'weight',
        onOverlapModeChange: () => {},
        selectedPair: { a: 'IWVL', b: 'DFIV' },
        onSelectedPairChange: () => {},
      }),
    );

    expect(html).toMatch(/<table[^>]*aria-labelledby="[^"]+"/);
    expect(html).toContain('<th scope="col"');
    expect(html).toContain('<th scope="row"');
  });

  it('HoldingsTable uses DataTable with aria-labelledby, scope="col", and scope="row"', () => {
    const holdings: EtfDetailResponse['holdings'] = [
      {
        ...makeSecurity(),
        weightPct: 3.12,
        asOfDate: '2026-12-20',
        marketValueUsdMillions: 140,
        sharesHeld: 1_400_000,
        thesisStatus: 'strengthening',
        primaryListing: makeListing('sec-1', 'ALPH'),
      },
    ];
    const html = renderWithProviders(createElement(HoldingsTable, { ticker: 'IWVL', holdings }));

    expect(html).toMatch(/<table[^>]*aria-labelledby="[^"]+"/);
    expect(html).toContain('<th scope="col"');
    expect(html).toContain('<th scope="row"');
  });

  it('SyncRunHistory uses DataTable with aria-labelledby, scope="col", and scope="row"', () => {
    const report: SyncHealthReport = {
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
          stepSummary: [{ stage: 'fx_ecb', status: 'ok', count: 14, detail: 'Updated', durationMs: 250 }],
        },
      ],
      summary: { total: 1, operational: 1, fallback: 0, stale: 0, error: 0, skipped: 0, notConfigured: 0, notApplicable: 0, unknown: 0 },
    };
    const html = renderWithProviders(createElement(SyncRunHistory, { data: report, nowTick: Date.parse('2026-12-20T12:00:00Z') }));

    expect(html).toMatch(/<table[^>]*aria-labelledby="[^"]+"/);
    expect(html).toContain('<th scope="col"');
    expect(html).toContain('<th scope="row"');
  });

  it('ValueScorecards uses StatusIcon with role="img" and Pass/Fail aria-label', () => {
    const html = renderWithProviders(
      createElement(ValueScorecards, {
        security: makeSecurity(),
        sectorMedians: { fwdPe: 11, pbRatio: 1.5, evToCfo: 6.5, fcfYieldPct: 7.0, shareholderYieldPct: 4.5 },
      }),
    );

    expect(html).toContain('role="img"');
    expect(html).toContain('aria-label="Pass"');
    expect(html).toContain('aria-label="Fail"');
  });

  it('SyncQuotaPanel renders daily quota through ProgressMeter without aria-hidden', () => {
    const report: SyncHealthReport = {
      checkedAt: '2026-12-20T12:00:00Z',
      overallStatus: 'operational',
      cronSchedule: '0 6 * * 1-5',
      environment: 'development',
      storage: { database: 'd1', cache: 'kv' },
      sources: [],
      latestRun: null,
      recentRuns: [],
      summary: { total: 1, operational: 1, fallback: 0, stale: 0, error: 0, skipped: 0, notConfigured: 0, notApplicable: 0, unknown: 0 },
      marketDataQuota: {
        dailyUsed: 320,
        dailyCap: 800,
        minuteUsed: 2,
        minuteCap: 8,
        restrictedExchanges: [],
      },
    };
    const html = renderWithProviders(createElement(SyncQuotaPanel, { data: report }));

    expect(html).toContain('role="progressbar"');
    expect(html).toContain('aria-valuemin="0"');
    expect(html).toContain('aria-valuemax="800"');
    expect(html).toContain('aria-valuenow="320"');
    expect(html).toContain('aria-label="Twelve Data credits (day)"');
    expect(html).toContain('aria-valuetext="320 of 800 per day (40%)"');
    expect(html).not.toContain('aria-hidden="true"');
  });

  it('RecentFilings and WireFilingsList render distinct accessible names on Official Source links', () => {
    const filings: RegulatoryFiling[] = [
      {
        id: 'fil-1',
        securityId: 'sec-1',
        shareClassFigi: 'BBG001TEST01',
        primaryTicker: 'XOM',
        securityName: 'Exxon Mobil',
        countryCode: 'US',
        regime: 'SEC_EDGAR',
        docCode: '10-K',
        title: 'Annual Report',
        sourceUrl: 'https://www.sec.gov/xom-10k',
        filedAt: '2026-12-19T12:00:00Z',
        catalystTag: 'buyback',
        aiSummary: 'Summary 1',
        aiProvenance: SAMPLE_PROVENANCE,
      },
      {
        id: 'fil-2',
        securityId: 'sec-2',
        shareClassFigi: 'BBG001TEST02',
        primaryTicker: '7203.T',
        securityName: 'Toyota Motor',
        countryCode: 'JP',
        regime: 'JP_EDINET',
        docCode: 'S100TEST',
        title: 'Securities Report',
        sourceUrl: 'https://disclosure2.edinet-fsa.go.jp/toyota',
        filedAt: '2026-12-18T12:00:00Z',
        catalystTag: 'dividend',
        aiSummary: 'Summary 2',
        aiProvenance: SAMPLE_PROVENANCE,
      },
    ];

    const pulseHtml = renderWithProviders(createElement(RecentFilings, { filings }));
    expect(pulseHtml).toContain('View all<span class="sr-only"> Primary Filings Feed</span>');
    expect(pulseHtml).toContain('<span>Official Source</span><span class="sr-only"> — XOM (SEC EDGAR 10-K)</span>');
    expect(pulseHtml).toContain('<span>Official Source</span><span class="sr-only"> — 7203.T (JP EDINET S100TEST)</span>');
    expect(pulseHtml).toContain('<span class="sr-only"> (opens in a new tab)</span>');

    const pulseKoHtml = renderWithProviders(createElement(RecentFilings, { filings }), 'ko');
    expect(pulseKoHtml).toContain('전체 보기<span class="sr-only"> 주요 규제 공시</span>');
    expect(pulseKoHtml).toContain('<span class="sr-only"> (새 탭에서 열림)</span>');

    const wireData: WireResponse = {
      news: [],
      filings,
      filingsTotal: filings.length,
    };
    const wireHtml = renderWithProviders(createElement(WireFilingsList, { data: wireData }));
    expect(wireHtml).toContain('<span>Official Source</span><span class="sr-only"> — XOM (US SEC EDGAR 10-K)</span>');
    expect(wireHtml).toContain('<span>Official Source</span><span class="sr-only"> — 7203.T (JP EDINET S100TEST)</span>');
  });

  it('WireFilters pairs all three controls with visible localized labels and omits redundant aria-label', () => {
    const locales: Locale[] = ['en', 'ko'];

    for (const locale of locales) {
      const html = renderToStaticMarkup(
        createElement(I18nProvider, {
          initialLocale: locale,
          children: createElement(WireFilters, {
            q: '',
            onQChange: () => {},
            catalystType: '',
            onCatalystTypeChange: () => {},
            regime: '',
            onRegimeChange: () => {},
          }),
        }),
      );

      const labelMatches = Array.from(html.matchAll(/<label\s+for="([^"]+)"([^>]*)>([^<]+)<\/label>/g));
      expect(labelMatches).toHaveLength(3);

      const expectedLabels = [
        DICTIONARY[locale]['wire.filterLabel'],
        DICTIONARY[locale]['wire.catalystLabel'],
        DICTIONARY[locale]['wire.regimeLabel'],
      ];
      expect(labelMatches.map((m) => m[3])).toEqual(expectedLabels);

      for (const match of labelMatches) {
        expect(match[2]).not.toContain('sr-only');
      }

      const [queryId, catalystId, regimeId] = labelMatches.map((m) => m[1]);
      expect(new Set([queryId, catalystId, regimeId]).size).toBe(3);
      expect(queryId).toMatch(/-query$/);
      expect(catalystId).toMatch(/-catalyst$/);
      expect(regimeId).toMatch(/-regime$/);

      expect(html).toContain(`<input id="${queryId}"`);
      expect(html).toContain(`<select id="${catalystId}"`);
      expect(html).toContain(`<select id="${regimeId}"`);
      expect(html).not.toContain('aria-label=');
    }
  });

  it('StockDetailTabs, CatalystWire, and WireNewsList render disambiguated outbound links with localized new-tab notices', () => {
    const news: NewsEventCluster[] = [
      {
        id: 'news-1',
        primarySecurityId: 'sec-1',
        shareClassFigi: 'BBG001TEST01',
        primaryTicker: 'XOM',
        securityName: 'Exxon Mobil',
        countryCode: 'US',
        catalystType: 'buyback',
        sentimentScore: 0.8,
        fundamentalImpact: 'positive',
        valueFactorAffected: 'shareholder_yield',
        englishHeadline: 'Exxon Mobil expands share buyback',
        aiSummaryBullets: ['Authorized additional buyback'],
        aiProvenance: SAMPLE_PROVENANCE,
        sources: [
          {
            id: 'src-1',
            clusterId: 'news-1',
            title: 'Exxon Mobil expands share buyback',
            shortSnippet: 'Authorized additional buyback',
            canonicalUrl: 'https://www.reuters.com/markets/xom',
            sourceDomain: 'reuters.com',
            language: 'en',
            publishedAt: '2026-12-19T10:00:00Z',
          },
        ],
        firstSeenAt: '2026-12-19T10:00:00Z',
        lastUpdatedAt: '2026-12-19T12:00:00Z',
      },
    ];

    const filings: RegulatoryFiling[] = [
      {
        id: 'fil-1',
        securityId: 'sec-1',
        shareClassFigi: 'BBG001TEST01',
        primaryTicker: 'XOM',
        securityName: 'Exxon Mobil',
        countryCode: 'US',
        regime: 'SEC_EDGAR',
        docCode: '10-K',
        title: 'Annual Report',
        sourceUrl: 'https://www.sec.gov/xom-10k',
        filedAt: '2026-12-19T12:00:00Z',
        catalystTag: 'buyback',
        aiSummary: 'Summary 1',
        aiProvenance: SAMPLE_PROVENANCE,
      },
    ];

    const stockNewsHtml = renderWithProviders(
      createElement(StockDetailTabs, {
        news,
        filings,
        etfHoldings: [],
        activeTab: 'news',
        onTabChange: () => {},
      }),
    );
    expect(stockNewsHtml).toContain(
      '<span>reuters.com</span><span class="sr-only"> — XOM: Exxon Mobil expands share buyback</span><span class="sr-only"> (opens in a new tab)</span>',
    );

    const stockFilingsHtml = renderWithProviders(
      createElement(StockDetailTabs, {
        news,
        filings,
        etfHoldings: [],
        activeTab: 'filings',
        onTabChange: () => {},
      }),
      'ko',
    );
    expect(stockFilingsHtml).toContain(
      '<span>공식 규제 공시 열기</span><span class="sr-only"> — XOM (미국 SEC EDGAR 10-K)</span><span class="sr-only"> (새 탭에서 열림)</span>',
    );

    const catalystHtml = renderWithProviders(
      createElement(CatalystWire, {
        filteredWire: news,
        catalystFilter: 'all',
        onCatalystFilterChange: () => {},
      }),
    );
    expect(catalystHtml).toContain(
      '<span>reuters.com (EN)</span><span class="sr-only"> — XOM: Exxon Mobil expands share buyback</span><span class="sr-only"> (opens in a new tab)</span>',
    );

    const wireNewsHtml = renderWithProviders(
      createElement(WireNewsList, {
        data: { news, filings: [], newsTotal: news.length },
      }),
    );
    expect(wireNewsHtml).toContain(
      '<span>reuters.com (EN)</span><span class="sr-only"> — XOM: Exxon Mobil expands share buyback</span><span class="sr-only"> (opens in a new tab)</span>',
    );
  });
});
