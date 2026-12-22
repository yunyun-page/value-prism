import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { I18nProvider } from '@/client/lib/i18n';
import { Tabs, resolveNextTabIndex } from '@/client/components/ui/Tabs';
import { SearchCombobox, resolveNextComboboxIndex } from '@/client/components/ui/SearchCombobox';
import { StockHeader } from '@/client/features/stock-workbench/components/StockHeader';
import { OverlapMatrix } from '@/client/features/etfs/components/OverlapMatrix';
import { EtfSwitcherHeader } from '@/client/features/etf-detail/components/EtfSwitcherHeader';
import { SEED_ANCHOR_ETFS, SEED_LISTINGS, SEED_SECURITIES } from '@/worker/db/seedData';
import type { OverlapResponse } from '@/client/features/etfs/etf.types';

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
