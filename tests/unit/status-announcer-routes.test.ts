import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { PageSkeleton } from '@/client/components/AsyncState';
import { ComparePage } from '@/client/features/compare/ComparePage';
import { CompareHeader } from '@/client/features/compare/components/CompareHeader';
import { PortfolioXRayCard } from '@/client/features/etfs/components/PortfolioXRayCard';
import { I18nProvider, type Locale, type TranslationKey } from '@/client/lib/i18n';
import en from '@/client/lib/locales/en';
import ko from '@/client/lib/locales/ko';

const DICTIONARY: Record<Locale, Record<TranslationKey, string>> = { en, ko };
import type { AnchorEtf } from '@/shared/types';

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
