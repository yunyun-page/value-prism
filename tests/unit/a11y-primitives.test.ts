import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { AccessibleChartFrame } from '@/client/components/charts/AccessibleChartFrame';
import { FilterChipGroup } from '@/client/components/ui/FilterChipGroup';
import { SortableColumnHeader } from '@/client/components/ui/SortableColumnHeader';
import { StatusAnnouncer } from '@/client/components/ui/StatusAnnouncer';
import { Tabs, resolveNextTabIndex } from '@/client/components/ui/Tabs';
import { SearchCombobox, resolveNextComboboxIndex } from '@/client/components/ui/SearchCombobox';
import { ScreenerCompareBar } from '@/client/features/screener/components/ScreenerCompareBar';
import { ScreenerFilterBar } from '@/client/features/screener/components/ScreenerFilterBar';
import { ScreenerTable } from '@/client/features/screener/components/ScreenerTable';
import { ScreenerToolbar } from '@/client/features/screener/components/ScreenerToolbar';
import { StockHeader } from '@/client/features/stock-workbench/components/StockHeader';
import { OverlapMatrix } from '@/client/features/etfs/components/OverlapMatrix';
import { EtfSwitcherHeader } from '@/client/features/etf-detail/components/EtfSwitcherHeader';
import { I18nProvider } from '@/client/lib/i18n';
import type { ScreenerFilterControls } from '@/client/features/screener/useScreenerFilters';
import type { ScreenerRow } from '@/worker/db/repository';
import type { OverlapResponse } from '@/client/features/etfs/etf.types';
import { SEED_ANCHOR_ETFS, SEED_LISTINGS, SEED_SECURITIES } from '@/worker/db/seedData';

function createMockControls(overrides: Partial<ScreenerFilterControls> = {}): ScreenerFilterControls {
  const noop = () => {};
  const defaultValues = {
    countries: [],
    regions: [],
    sectors: [],
    etfs: [],
    styles: [],
    minFScore: 0,
    minOverlap: 0,
    maxFwdPe: '',
    maxPb: '',
    minFcfYield: '',
    minShareholderYield: '',
    thesisStatus: '',
    currency: 'NATIVE' as const,
    sortBy: 'marketCapUsdBillions',
    sortDir: 'desc' as const,
    q: '',
  };
  return {
    values: defaultValues,
    queryValues: defaultValues,
    watchlistOnly: false,
    setWatchlistOnly: noop,
    page: 0,
    setPage: noop,
    selectedCountries: ['US'],
    setSelectedCountries: noop,
    selectedRegions: ['North America'],
    setSelectedRegions: noop,
    selectedSectors: ['Energy'],
    setSelectedSectors: noop,
    selectedEtfs: ['IWVL'],
    setSelectedEtfs: noop,
    selectedStyles: ['deep_absolute_value'],
    setSelectedStyles: noop,
    minFScore: 7,
    setMinFScore: noop,
    minOverlap: 3,
    setMinOverlap: noop,
    maxFwdPe: '',
    setMaxFwdPe: noop,
    maxPb: '',
    setMaxPb: noop,
    minFcfYield: '',
    setMinFcfYield: noop,
    minShareholderYield: '',
    setMinShareholderYield: noop,
    thesisStatus: '',
    setThesisStatus: noop,
    currency: 'NATIVE',
    setCurrency: noop,
    sortBy: 'fwdPe',
    sortDir: 'asc',
    q: '',
    setQ: noop,
    toggleItem: noop,
    handleSort: noop,
    resetAll: noop,
    applyPreset: noop,
    applySavedScreen: noop,
    ...overrides,
  };
}

function createMockRow(figi: string, name: string): ScreenerRow {
  return {
    id: figi,
    shareClassFigi: figi,
    isin: 'GB00BP6MXD84',
    name,
    countryCode: 'GB',
    region: 'Western Europe',
    gicsSector: 'Energy',
    marketCapUsdBillions: 210,
    peRatio: 9.2,
    fwdPe: 8.5,
    pbRatio: 1.15,
    evEbitda: 4.5,
    fcfYieldPct: 9.8,
    dividendYieldPct: 4.1,
    buybackYieldPct: 4.2,
    shareholderYieldPct: 8.3,
    piotroskiFScore: 8,
    thesisStatus: 'strengthening',
    valueStyles: ['deep_value'],
    dayChangePct: 1.25,
    displayPrice: 28.4,
    displayCurrency: 'GBP',
    normalizedGbpPrice: 28.4,
    primaryListing: {
      id: `${figi}-l`,
      securityId: figi,
      mic: 'XLON',
      localTicker: 'SHEL',
      currency: 'GBX',
      isPrimary: true,
    },
    etfMemberships: [
      { etfTicker: 'IWVL', weightPct: 1.8 },
      { etfTicker: 'EFV', weightPct: 2.1 },
    ],
  } as unknown as ScreenerRow;
}

describe('Shared accessibility UI primitives', () => {
  it('FilterChipGroup renders role="group" with aria-labelledby, zero <label>, and aria-pressed in single mode', () => {
    const html = renderToStaticMarkup(
      createElement(FilterChipGroup<number>, {
        label: 'F-Score Guard',
        mode: 'single',
        variant: 'segmented',
        options: [
          { value: 0, label: 'All' },
          { value: 7, label: '≥ 7' },
        ],
        value: 7,
        onChange: () => {},
      }),
    );

    const groupMatch = html.match(/role="group"[^>]*aria-labelledby="([^"]+)"/);
    expect(groupMatch).toBeTruthy();
    const labelId = groupMatch![1];
    expect(html).toContain(`id="${labelId}"`);
    expect(html).not.toContain('<label');
    expect(html).toMatch(/aria-pressed="false"[^>]*>All<\/button>/);
    expect(html).toMatch(/aria-pressed="true"[^>]*>≥ 7<\/button>/);
  });

  it('FilterChipGroup supports multi-select mode with multiple pressed chips', () => {
    const html = renderToStaticMarkup(
      createElement(FilterChipGroup<string>, {
        label: 'Regions',
        mode: 'multiple',
        tone: 'positive',
        options: [
          { value: 'North America', label: 'North America' },
          { value: 'Western Europe', label: 'Western Europe' },
          { value: 'Asia-Pacific', label: 'Asia-Pacific' },
        ],
        value: ['North America', 'Asia-Pacific'],
        onChange: () => {},
      }),
    );

    expect(html).toMatch(/aria-pressed="true"[^>]*>North America<\/button>/);
    expect(html).toMatch(/aria-pressed="false"[^>]*>Western Europe<\/button>/);
    expect(html).toMatch(/aria-pressed="true"[^>]*>Asia-Pacific<\/button>/);
  });

  it('SortableColumnHeader sets scope="col", aria-sort on <th>, and aria-hidden on the icon', () => {
    const ascHtml = renderToStaticMarkup(
      createElement(
        'table',
        null,
        createElement(
          'thead',
          null,
          createElement(
            'tr',
            null,
            createElement(SortableColumnHeader, {
              column: 'fwdPe',
              label: 'Fwd P/E',
              activeSortBy: 'fwdPe',
              activeSortDir: 'asc',
              onSort: () => {},
              align: 'right',
            }),
            createElement(SortableColumnHeader, {
              column: 'pbRatio',
              label: 'P/B',
              activeSortBy: 'fwdPe',
              activeSortDir: 'asc',
              onSort: () => {},
              align: 'right',
            }),
          ),
        ),
      ),
    );

    expect(ascHtml).toContain('<th scope="col" aria-sort="ascending"');
    expect(ascHtml).toContain('<th scope="col" aria-sort="none"');
    expect(ascHtml).toContain('aria-hidden="true"');

    const descHtml = renderToStaticMarkup(
      createElement(
        'table',
        null,
        createElement(
          'thead',
          null,
          createElement(
            'tr',
            null,
            createElement(SortableColumnHeader, {
              column: 'fwdPe',
              label: 'Fwd P/E',
              activeSortBy: 'fwdPe',
              activeSortDir: 'desc',
              onSort: () => {},
            }),
          ),
        ),
      ),
    );
    expect(descHtml).toContain('<th scope="col" aria-sort="descending"');
  });

  it('StatusAnnouncer stays mounted when empty and supports visible and sr-only modes', () => {
    const emptyHidden = renderToStaticMarkup(createElement(StatusAnnouncer, { visuallyHidden: true, message: '' }));
    expect(emptyHidden).toBe('<div role="status" aria-live="polite" aria-atomic="true" class="sr-only"></div>');

    const visibleSpan = renderToStaticMarkup(
      createElement(StatusAnnouncer, { as: 'span', message: 'Showing 10 of 48' }),
    );
    expect(visibleSpan).toBe('<span role="status" aria-live="polite" aria-atomic="true">Showing 10 of 48</span>');
  });
});

describe('Screener accessibility wiring', () => {
  it('ScreenerFilterBar renders 7 labeled groups, 56 pressed-state chips, and zero orphaned <label> elements', () => {
    const html = renderToStaticMarkup(
      createElement(ScreenerFilterBar, {
        controls: createMockControls(),
        error: null,
      }),
    );

    const groups = [...html.matchAll(/role="group"[^>]*aria-labelledby="([^"]+)"/g)];
    expect(groups.length).toBe(7);
    for (const match of groups) {
      expect(html).toContain(`id="${match[1]}"`);
    }

    // Every <label> must have a for="..." attribute (no orphaned labels).
    const labels = [...html.matchAll(/<label\b([^>]*)>/g)];
    expect(labels.length).toBe(6);
    for (const [, attrs] of labels) {
      expect(attrs).toMatch(/\bfor="[^"]+"/);
    }

    // 4 (F-Score) + 4 (Overlap) + 3 (Regions) + 10 (Sectors) + 23 (Countries) + 7 (ETFs) + 5 (Styles) = 56
    const pressedButtons = [...html.matchAll(/aria-pressed="(true|false)"/g)];
    expect(pressedButtons.length).toBe(56);
  });

  it('ScreenerTable renders sr-only caption, 10 scope="col" headers, scope="row" security headers, aria-sort, aria-pressed, and polite live regions', () => {
    const rows = [
      createMockRow('BBG001S5V8V9', 'Shell plc'),
      createMockRow('BBG000B9XRY4', 'Toyota Motor'),
    ];
    const html = renderToStaticMarkup(
      createElement(I18nProvider, {
        initialLocale: 'en',
        children: createElement(
          MemoryRouter,
          null,
          createElement(ScreenerTable, {
            rows,
            totalCount: 2,
            page: 0,
            onPageChange: () => {},
            currency: 'NATIVE',
            loading: false,
            error: null,
            sortBy: 'fwdPe',
            sortDir: 'asc',
            onSort: () => {},
            watchlistFigis: new Set(['BBG001S5V8V9']),
            onToggleWatchlist: () => {},
            compareFigis: [],
            onToggleCompareFigi: () => {},
          }),
        ),
      }),
    );

    expect(html).toMatch(/<caption id="[^"]+" class="sr-only">Multi-Exchange Developed Value Screener<\/caption>/);
    expect(html).toContain('class="overflow-x-auto focus-visible:-outline-offset-2"');

    const thTags = [...html.matchAll(/<th\b([^>]*)>/g)];
    const colHeaders = thTags.filter(([, attrs]) => attrs.includes('scope="col"'));
    const rowHeaders = thTags.filter(([, attrs]) => attrs.includes('scope="row"'));
    expect(colHeaders).toHaveLength(10);
    expect(rowHeaders).toHaveLength(2);
    expect(thTags).toHaveLength(12);
    for (const [, attrs] of rowHeaders) {
      expect(attrs).toContain('font-normal');
      expect(attrs).toContain('text-left');
    }

    const sortAttrs = [...html.matchAll(/aria-sort="(ascending|descending|none)"/g)].map((m) => m[1]);
    expect(sortAttrs.length).toBe(6);
    expect(sortAttrs.filter((v) => v === 'ascending')).toHaveLength(1);
    expect(sortAttrs.filter((v) => v === 'none')).toHaveLength(5);

    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('aria-pressed="false"');
    expect(html).toContain('role="status" aria-live="polite" aria-atomic="true"');

    // Every <svg> inside ScreenerTable is decorative and hidden from assistive tech.
    const svgs = [...html.matchAll(/<svg\b([^>]*)>/g)];
    expect(svgs.length).toBeGreaterThan(0);
    for (const [, attrs] of svgs) {
      expect(attrs).toContain('aria-hidden="true"');
    }
  });

  it('ScreenerCompareBar keeps a mounted polite live region even when compareFigis is empty', () => {
    const emptyHtml = renderToStaticMarkup(
      createElement(
        I18nProvider,
        {
          initialLocale: 'en',
          children: createElement(
            MemoryRouter,
            null,
            createElement(ScreenerCompareBar, { compareFigis: [], onClear: () => {} }),
          ),
        },
      ),
    );
    expect(emptyHtml).toBe('<div role="status" aria-live="polite" aria-atomic="true" class="sr-only"></div>');

    const populatedHtml = renderToStaticMarkup(
      createElement(
        I18nProvider,
        {
          initialLocale: 'en',
          children: createElement(
            MemoryRouter,
            null,
            createElement(ScreenerCompareBar, {
              compareFigis: ['BBG001S5V8V9', 'BBG000B9XRY4'],
              onClear: () => {},
            }),
          ),
        },
      ),
    );
    expect(populatedHtml).toContain(
      '<div role="status" aria-live="polite" aria-atomic="true" class="sr-only">2 / 4 selected for Side-by-Side Comparison</div>',
    );
  });

  it('ScreenerTable and ScreenerCompareBar emit Korean checkbox labels, live announcements, and clear button under ko locale', () => {
    const rows = [
      createMockRow('BBG001S5V8V9', 'Shell plc'),
      createMockRow('BBG000B9XRY4', 'Toyota Motor'),
    ];
    const tableHtml = renderToStaticMarkup(
      createElement(I18nProvider, {
        initialLocale: 'ko',
        children: createElement(
          MemoryRouter,
          null,
          createElement(ScreenerTable, {
            rows,
            totalCount: 2,
            page: 0,
            onPageChange: () => {},
            currency: 'NATIVE',
            loading: false,
            error: null,
            sortBy: 'fwdPe',
            sortDir: 'asc',
            onSort: () => {},
            watchlistFigis: new Set(['BBG001S5V8V9']),
            onToggleWatchlist: () => {},
            compareFigis: ['BBG001S5V8V9'],
            onToggleCompareFigi: () => {},
          }),
        ),
      }),
    );

    expect(tableHtml).toContain('aria-label="비교 대상으로 Shell plc 선택"');
    expect(tableHtml).toContain('aria-label="비교 대상으로 Toyota Motor 선택"');
    expect(tableHtml).toContain('aria-label="관심 목록: Shell plc"');
    expect(tableHtml).not.toContain('Select Shell plc for comparison');

    const compareOneHtml = renderToStaticMarkup(
      createElement(I18nProvider, {
        initialLocale: 'ko',
        children: createElement(
          MemoryRouter,
          null,
          createElement(ScreenerCompareBar, {
            compareFigis: ['BBG001S5V8V9'],
            onClear: () => {},
          }),
        ),
      }),
    );
    expect(compareOneHtml).toContain(
      '<div role="status" aria-live="polite" aria-atomic="true" class="sr-only">종목 비교 1 / 4 선택됨 (최소 2개 선택)</div>',
    );
    expect(compareOneHtml).toContain('>선택 해제</button>');

    const compareTwoHtml = renderToStaticMarkup(
      createElement(I18nProvider, {
        initialLocale: 'ko',
        children: createElement(
          MemoryRouter,
          null,
          createElement(ScreenerCompareBar, {
            compareFigis: ['BBG001S5V8V9', 'BBG000B9XRY4'],
            onClear: () => {},
          }),
        ),
      }),
    );
    expect(compareTwoHtml).toContain(
      '<div role="status" aria-live="polite" aria-atomic="true" class="sr-only">종목 비교 2 / 4 선택됨</div>',
    );
    expect(compareTwoHtml).toContain('선택 종목 비교 (2)');
    expect(compareTwoHtml).not.toContain('selected for Side-by-Side Comparison');
  });

  it('ScreenerToolbar wraps currency toggle in role="group", hides decorative icons, and mounts copy-link StatusAnnouncer', () => {
    const html = renderToStaticMarkup(
      createElement(ScreenerToolbar, {
        currency: 'NATIVE',
        onCurrencyChange: () => {},
        watchlistOnly: false,
        onWatchlistOnlyChange: () => {},
        watchlistCount: 3,
        onReset: () => {},
        onExport: () => {},
      }),
    );

    expect(html).toContain('role="group" aria-label="screener.currencyGroupLabel"');
    expect(html).toContain('<div role="status" aria-live="polite" aria-atomic="true" class="sr-only"></div>');

    const svgs = [...html.matchAll(/<svg\b([^>]*)>/g)];
    expect(svgs.length).toBeGreaterThan(0);
    for (const [, attrs] of svgs) {
      expect(attrs).toContain('aria-hidden="true"');
    }
  });
});

describe('Tabs primitive keyboard navigation and ARIA semantics', () => {
  it('resolves ArrowRight, ArrowLeft, Home, End with wrap-around and disabled skipping', () => {
    expect(resolveNextTabIndex(0, 'ArrowRight', [false, false, false])).toBe(1);
    expect(resolveNextTabIndex(2, 'ArrowRight', [false, false, false])).toBe(0);
    expect(resolveNextTabIndex(0, 'ArrowLeft', [false, false, false])).toBe(2);
    expect(resolveNextTabIndex(2, 'Home', [false, false, false])).toBe(0);
    expect(resolveNextTabIndex(0, 'End', [false, false, false])).toBe(2);
    expect(resolveNextTabIndex(0, 'ArrowRight', [false, true, false])).toBe(2);
    expect(resolveNextTabIndex(1, 'Tab', [false, false, false])).toBeNull();
    expect(resolveNextTabIndex(0, 'ArrowRight', [])).toBeNull();
  });

  it('renders tablist, tabs with roving tabIndex, aria-selected, aria-controls, and linked tabpanels with unique IDs', () => {
    const items = [
      { id: 'news', label: 'News', content: createElement('p', null, 'News body') },
      { id: 'filings', label: 'Filings', content: createElement('p', null, 'Filings body') },
      { id: 'etfs', label: 'ETFs', content: createElement('p', null, 'ETFs body') },
    ] as const;

    const html = renderToStaticMarkup(
      createElement(
        'div',
        null,
        createElement(Tabs, { items, activeId: 'filings', onChange: () => {}, ariaLabel: 'Primary detail tabs' }),
        createElement(Tabs, { items, activeId: 'news', onChange: () => {}, ariaLabel: 'Secondary detail tabs' }),
      ),
    );

    expect(html).toContain('role="tablist"');
    expect(html).toContain('aria-label="Primary detail tabs"');
    expect(html).toContain('role="tab"');
    expect(html).toContain('role="tabpanel"');
    expect(html).toContain('Filings body');
    expect(html).not.toContain('ETFs body');

    // Every tab aria-controls must match an existing tabpanel id, and IDs across the two Tabs instances must be distinct.
    const tabIds = Array.from(html.matchAll(/id="([^"]*-tab-[^"]*)"/g), (m) => m[1]);
    const panelIds = Array.from(html.matchAll(/id="([^"]*-panel-[^"]*)"/g), (m) => m[1]);
    const controlsIds = Array.from(html.matchAll(/aria-controls="([^"]+)"/g), (m) => m[1]);
    const labelledByIds = Array.from(html.matchAll(/aria-labelledby="([^"]+)"/g), (m) => m[1]);

    expect(new Set(tabIds).size).toBe(6);
    expect(new Set(panelIds).size).toBe(6);
    expect(controlsIds).toEqual(panelIds);
    expect(labelledByIds).toEqual(tabIds);

    // Roving tabIndex: 2 active tabs (tabindex="0") and 4 inactive tabs (tabindex="-1").
    const tabMatches = html.match(/role="tab"[^>]*>/g) ?? [];
    expect(tabMatches.length).toBe(6);
    expect(tabMatches.filter((m) => m.includes('aria-selected="true"') && m.includes('tabindex="0"')).length).toBe(2);
    expect(tabMatches.filter((m) => m.includes('aria-selected="false"') && m.includes('tabindex="-1"')).length).toBe(4);
  });
});

describe('SearchCombobox primitive keyboard navigation and ARIA semantics', () => {
  it('resolves ArrowDown and ArrowUp with wrap-around and empty-list guards', () => {
    expect(resolveNextComboboxIndex(-1, 'ArrowDown', 3)).toBe(0);
    expect(resolveNextComboboxIndex(0, 'ArrowDown', 3)).toBe(1);
    expect(resolveNextComboboxIndex(2, 'ArrowDown', 3)).toBe(0);
    expect(resolveNextComboboxIndex(-1, 'ArrowUp', 3)).toBe(2);
    expect(resolveNextComboboxIndex(0, 'ArrowUp', 3)).toBe(2);
    expect(resolveNextComboboxIndex(2, 'ArrowUp', 3)).toBe(1);
    expect(resolveNextComboboxIndex(0, 'Enter', 3)).toBeNull();
    expect(resolveNextComboboxIndex(0, 'ArrowDown', 0)).toBeNull();
  });

  it('renders a persistent label linked by htmlFor, combobox attributes, and listbox options', () => {
    const hits = [
      { id: '1', label: '7203 Toyota Motor' },
      { id: '2', label: 'SHEL Shell plc' },
    ];
    const html = renderToStaticMarkup(
      createElement(SearchCombobox<{ id: string; label: string }>, {
        label: 'Add equity to compare',
        placeholder: 'Search…',
        value: 'to',
        onChange: () => {},
        items: hits,
        getItemKey: (h) => h.id,
        onSelect: () => {},
        renderOption: (h) => createElement('span', null, h.label),
      }),
    );

    const labelFor = html.match(/<label[^>]*for="([^"]+)"/)?.[1];
    const inputId = html.match(/<input[^>]*id="([^"]+)"/)?.[1];
    const controlsId = html.match(/aria-controls="([^"]+)"/)?.[1];
    const listboxId = html.match(/id="([^"]+)"[^>]*role="listbox"/)?.[1];

    expect(labelFor).toBeTruthy();
    expect(labelFor).toBe(inputId);
    expect(controlsId).toBeTruthy();
    expect(controlsId).toBe(listboxId);
    expect(html).toContain('role="combobox"');
    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain('aria-autocomplete="list"');
    expect(html).toContain('role="option"');
    expect(html).toContain('aria-selected="false"');
  });
});

describe('Accessible switchers and navigation bars', () => {
  it('renders StockHeader exchange listings inside a labeled group with aria-pressed', () => {
    const security = SEED_SECURITIES[0]!;
    const listings = SEED_LISTINGS.filter((l) => l.securityId === security.id);
    expect(listings.length).toBeGreaterThanOrEqual(1);

    const html = renderToStaticMarkup(
      createElement(
        MemoryRouter,
        null,
        createElement(StockHeader, {
          security,
          listings,
          etfHoldings: [],
          activeListing: listings[0]!,
          range52w: null,
          watchlisted: false,
          onToggleWatchlist: () => {},
          onSelectListing: () => {},
        }),
      ),
    );

    const groupLabelledBy = html.match(/role="group"[^>]*aria-labelledby="([^"]+)"/)?.[1];
    expect(groupLabelledBy).toBeTruthy();
    expect(html).toContain(`id="${groupLabelledBy}"`);
    expect(html).toContain('aria-pressed="true"');
  });

  it('renders OverlapMatrix pair buttons with aria-pressed and descriptive ticker aria-label', () => {
    const overlap: OverlapResponse = {
      etfTickers: ['IWVL', 'XDEV'],
      matrix: {
        IWVL: {
          IWVL: { etfA: 'IWVL', etfB: 'IWVL', sharedCount: 10, countOverlapPct: 100, weightOverlapPct: 100, sharedHoldings: [] },
          XDEV: { etfA: 'IWVL', etfB: 'XDEV', sharedCount: 5, countOverlapPct: 50, weightOverlapPct: 42.5, sharedHoldings: [] },
        },
        XDEV: {
          IWVL: { etfA: 'XDEV', etfB: 'IWVL', sharedCount: 5, countOverlapPct: 50, weightOverlapPct: 42.5, sharedHoldings: [] },
          XDEV: { etfA: 'XDEV', etfB: 'XDEV', sharedCount: 10, countOverlapPct: 100, weightOverlapPct: 100, sharedHoldings: [] },
        },
      },
    };

    const html = renderToStaticMarkup(
      createElement(
        I18nProvider,
        null,
        createElement(
          MemoryRouter,
          null,
          createElement(OverlapMatrix, {
            overlap,
            overlapMode: 'weight',
            onOverlapModeChange: () => {},
            selectedPair: { a: 'IWVL', b: 'XDEV' },
            onSelectedPairChange: () => {},
          }),
        ),
      ),
    );

    expect(html).toContain('aria-label="IWVL and XDEV, Weight Overlap: 42.5%"');
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('aria-pressed="false"');
  });

  it('renders EtfSwitcherHeader inside a labeled nav landmark with aria-current="page" on active ticker', () => {
    const html = renderToStaticMarkup(
      createElement(
        I18nProvider,
        null,
        createElement(
          MemoryRouter,
          null,
          createElement(EtfSwitcherHeader, {
            activeTicker: 'IWVL',
            peerEtfs: SEED_ANCHOR_ETFS.slice(0, 3),
          }),
        ),
      ),
    );

    expect(html).toContain('<nav aria-label="Anchor ETF switcher"');
    expect(html).toContain('aria-current="page"');
    const currentMatches = html.match(/aria-current="page"/g) ?? [];
    expect(currentMatches.length).toBe(1);
  });
});

describe('AccessibleChartFrame', () => {
  const baseProps = {
    ariaLabel: 'Price and volume chart (USD), 3M',
    summary: '3M range · 2 trading days · $10.00 → $11.00 (+10.00%)',
    tableCaption: 'Daily price, volume, return, and event markers table',
    range: '3M' as const,
    onRangeChange: () => {},
    headerLeft: createElement('span', null, 'Price & Volume (USD)'),
    columns: [
      { key: 'date', header: 'Date', align: 'left' as const },
      { key: 'close', header: 'Close', align: 'right' as const },
    ],
    rows: [
      { key: '2026-12-18', cells: { date: '2026-12-18', close: '$11.00' } },
      { key: '2026-12-17', cells: { date: '2026-12-17', close: '$10.00' } },
    ],
  };

  it('renders a figure region landmark, figcaption summary, aria-pressed range controls, and collapsed table by default', () => {
    const html = renderToStaticMarkup(
      createElement(AccessibleChartFrame, {
        ...baseProps,
        children: createElement(
          'div',
          { 'data-testid': 'canvas-host' },
          createElement('a', { id: 'tv-attr-logo', href: 'https://www.tradingview.com/' }, 'TradingView'),
        ),
      }),
    );

    expect(html).toContain('<figure role="region" aria-label="Price and volume chart (USD), 3M"');
    expect(html).not.toContain('role="img"');
    expect(html).toContain('<figcaption');
    expect(html).toContain('3M range · 2 trading days · $10.00 → $11.00 (+10.00%)');
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('aria-pressed="false"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('aria-controls=');
    // Table is closed by default to keep visual chart density compact.
    expect(html).not.toContain('<table');
  });

  it('renders a semantic table with caption, thead, th[scope="col"], and formatted rows when expanded', () => {
    const html = renderToStaticMarkup(
      createElement(AccessibleChartFrame, {
        ...baseProps,
        defaultExpanded: true,
        children: createElement('div', { 'data-testid': 'canvas-host' }),
      }),
    );

    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain('<table');
    expect(html).toContain('<caption class="sr-only">Daily price, volume, return, and event markers table</caption>');
    expect(html).toContain('<thead');
    expect(html).toContain('<th scope="col"');
    expect(html).toContain('2026-12-18');
    expect(html).toContain('$11.00');
  });

  it('wraps both ValuePrismChart and CompareReturnChart without role="img" while keeping attributionLogo: true', () => {
    const chartsDir = path.resolve(process.cwd(), 'src/client/components/charts');
    for (const file of ['ValuePrismChart.tsx', 'CompareReturnChart.tsx']) {
      const content = fs.readFileSync(path.join(chartsDir, file), 'utf8');
      expect(content, `${file} must use AccessibleChartFrame`).toContain('AccessibleChartFrame');
      expect(content, `${file} must preserve attributionLogo: true`).toContain('attributionLogo: true');
      expect(content, `${file} must not place role="img" on chart container`).not.toContain('role="img"');
    }
  });
});
