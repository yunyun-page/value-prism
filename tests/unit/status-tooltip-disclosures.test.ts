import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PipelineStatusStrip } from '@/client/features/wire/components/PipelineStatusStrip';
import { SyncRunHistory } from '@/client/features/sync/components/SyncRunHistory';
import { I18nProvider, type Locale } from '@/client/lib/i18n';
import type { SyncStatusResponse } from '@/client/features/wire/wire.types';
import type { SyncHealthReport, SyncStageResult } from '@/shared/types';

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
    it('omits title and renders StageChip as a native disclosure button with min-h-[24px] when stage.detail is non-empty', () => {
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
        expect(attrs).toContain('min-h-[24px]');
      }

      const svgs = [...html.matchAll(/<svg\b([^>]*)>/g)];
      expect(svgs).toHaveLength(2);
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
