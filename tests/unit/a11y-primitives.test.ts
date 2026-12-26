import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { FilterChipGroup } from '@/client/components/ui/FilterChipGroup';
import { SortableColumnHeader } from '@/client/components/ui/SortableColumnHeader';
import { StatusAnnouncer } from '@/client/components/ui/StatusAnnouncer';
import { ScreenerCompareBar } from '@/client/features/screener/components/ScreenerCompareBar';
import { ScreenerFilterBar } from '@/client/features/screener/components/ScreenerFilterBar';
import { ScreenerTable } from '@/client/features/screener/components/ScreenerTable';
import { ScreenerToolbar } from '@/client/features/screener/components/ScreenerToolbar';
import { I18nProvider } from '@/client/lib/i18n';
import type { ScreenerFilterControls } from '@/client/features/screener/useScreenerFilters';
import type { ScreenerRow } from '@/worker/db/repository';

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
