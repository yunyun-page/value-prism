import { describe, expect, it } from 'vitest';
import { buildSyncHealthReport, type SyncHealthConfig } from '@/worker/services/sync/health';
import type {
  SyncHealthReport,
  SyncRunRecord,
  SyncStage,
  SyncStageResult,
  SyncStoreEvidence,
} from '@/shared/types';

const NOW = new Date('2026-12-10T12:00:00.000Z');
const ALL_STAGES: SyncStage[] = [
  'etf_holdings',
  'fx_ecb',
  'quotes',
  'filings',
  'news_gemini',
  'value_trap_refresh',
  'daily_briefing',
];

function evidence(overrides: Partial<SyncStoreEvidence> = {}): SyncStoreEvidence {
  return {
    fxAsOfDate: '2026-12-09',
    latestFilingAtByRegime: { SEC_EDGAR: '2026-12-08T00:00:00.000Z', JP_EDINET: '2026-12-07T00:00:00.000Z' },
    filingCountByRegime: { SEC_EDGAR: 7, JP_EDINET: 3 },
    latestNewsAt: '2026-12-10T08:00:00.000Z',
    latestHoldingAsOf: '2026-12-09',
    latestEtfSyncedAt: '2026-12-10T06:00:00.000Z',
    latestSecurityUpdatedAt: '2026-12-10T06:00:00.000Z',
    latestBriefingAsOf: '2026-12-10',
    latestValueTrapAt: '2026-12-10T06:05:00.000Z',
    counts: { securities: 45, listings: 60, holdings: 120, filings: 10, newsClusters: 9, fxRates: 14, valueTrapReports: 12 },
    ...overrides,
  };
}

function config(overrides: Partial<SyncHealthConfig> = {}): SyncHealthConfig {
  return {
    hasDb: true,
    hasKv: true,
    marketDataProvider: 'twelve-data',
    etfHoldingsProvider: 'sec-nport-live + actions-csv-ingest',
    secEdgarProvider: 'configured',
    japanEdinetProvider: 'edinet-v2-live',
    newsProvider: 'marketaux-live',
    geminiMode: 'live-api',
    hasSecEdgar: true,
    hasEdinet: true,
    hasMarketaux: true,
    hasOpenFigi: true,
    hasHoldingsIngest: false,
    marketDataQuota: { dailyUsed: 10, dailyCap: 700, minuteUsed: 1, minuteCap: 7, restrictedExchanges: [] },
    ...overrides,
  };
}

function stageResult(stage: SyncStage, status: SyncStageResult['status'], count = 5): SyncStageResult {
  return { stage, status, count, detail: `${stage} done`, durationMs: 42 };
}

function run(
  completedAt: string,
  stages: SyncStageResult[],
  status: SyncRunRecord['status'] = 'completed',
): SyncRunRecord {
  return {
    id: `sync-${completedAt}`,
    triggerSource: 'cron',
    status,
    startedAt: completedAt,
    completedAt,
    fxUpdated: 13,
    quotesUpdated: 20,
    newsIngested: 4,
    newsGatedOut: 1,
    newsClustersUpserted: 3,
    filingsUpserted: 2,
    briefingsUpdated: 1,
    reportsRefreshed: 3,
    allowlistRejected: 0,
    stepSummary: stages,
  };
}

function allOkRun(completedAt: string): SyncRunRecord {
  return run(completedAt, ALL_STAGES.map((s) => stageResult(s, 'ok')));
}

function build(overrides: {
  runs?: SyncRunRecord[];
  evidence?: SyncStoreEvidence;
  config?: SyncHealthConfig;
} = {}): SyncHealthReport {
  return buildSyncHealthReport({
    now: NOW,
    recentRuns: overrides.runs ?? [],
    evidence: overrides.evidence ?? evidence(),
    cronSchedule: '0 6 * * 1-5',
    environment: 'production',
    config: overrides.config ?? config(),
  });
}

function source(report: SyncHealthReport, id: string) {
  const found = report.sources.find((s) => s.id === id);
  expect(found, `source ${id} missing`).toBeTruthy();
  return found!;
}

describe('buildSyncHealthReport', () => {
  it('reports operational with last-sync timestamps when every stage completed recently', () => {
    const completedAt = '2026-12-10T06:00:00.000Z';
    const report = build({ runs: [allOkRun(completedAt)] });

    expect(report.overallStatus).toBe('operational');
    expect(report.checkedAt).toBe(NOW.toISOString());
    const fx = source(report, 'fx_ecb');
    expect(fx.status).toBe('operational');
    expect(fx.lastSyncAt).toBe(completedAt);
    expect(fx.lastAttemptAt).toBe(completedAt);
    expect(fx.ageMs).toBe(NOW.getTime() - Date.parse(completedAt));
    expect(fx.evidenceAt).toBe('2026-12-09');
    const sec = source(report, 'sec_edgar');
    expect(sec.evidenceCount).toBe(7);
    expect(sec.evidenceAt).toBe('2026-12-08T00:00:00.000Z');
    const gemini = source(report, 'gemini');
    expect(gemini.status).toBe('operational');
    expect(gemini.lastSyncAt).toBe(completedAt);
  });

  it('reports unknown/not_configured (never a fake sync time) when no run is recorded', () => {
    const report = build({
      runs: [],
      config: config({
        marketDataProvider: 'deterministic-mock',
        geminiMode: 'disabled',
        hasMarketaux: false,
        hasOpenFigi: false,
        newsProvider: 'seeded-fallback',
      }),
    });

    expect(report.overallStatus).toBe('degraded');
    const fx = source(report, 'fx_ecb');
    expect(fx.status).toBe('unknown');
    expect(fx.lastSyncAt).toBeNull();
    expect(fx.ageMs).toBeNull();
    expect(source(report, 'quotes').status).toBe('not_configured');
    expect(source(report, 'gemini').status).toBe('not_configured');
    expect(source(report, 'marketaux_news').status).toBe('not_configured');
    expect(source(report, 'openfigi').status).toBe('not_applicable');
  });

  it('flags a long-completed stage as stale once it exceeds its threshold', () => {
    const report = build({ runs: [allOkRun('2026-11-30T06:00:00.000Z')] });
    const fx = source(report, 'fx_ecb');
    expect(fx.status).toBe('stale');
    expect(fx.lastSyncAt).toBe('2026-11-30T06:00:00.000Z');
    expect(report.overallStatus).toBe('degraded');
  });

  it('keeps the last successful sync time when the latest attempt errors', () => {
    const successAt = '2026-12-09T06:00:00.000Z';
    const failedAt = '2026-12-10T06:00:00.000Z';
    const latest = run(
      failedAt,
      ALL_STAGES.map((s) => stageResult(s, s === 'fx_ecb' ? 'error' : 'ok', s === 'fx_ecb' ? 0 : 5)),
      'partial',
    );
    const report = build({ runs: [latest, allOkRun(successAt)] });

    const fx = source(report, 'fx_ecb');
    expect(fx.status).toBe('error');
    expect(fx.lastStageStatus).toBe('error');
    expect(fx.lastSyncAt).toBe(successAt);
    expect(fx.lastAttemptAt).toBe(failedAt);
    expect(report.overallStatus).toBe('degraded');
  });

  it('escalates to outage only when multiple sources are in error (stage-by-stage runs)', () => {
    // GitHub Actions sync-daily.yml runs one stage per direct-invocation, so a single
    // failed stage yields a single-stage 'failed' run — that alone must degrade, not outage.
    const single = build({
      runs: [run('2026-12-10T06:00:00.000Z', [stageResult('fx_ecb', 'error', 0)], 'failed')],
    });
    expect(single.overallStatus).toBe('degraded');
    expect(source(single, 'fx_ecb').status).toBe('error');

    const multiple = build({
      runs: [
        run('2026-12-10T06:00:00.000Z', [stageResult('fx_ecb', 'error', 0)], 'failed'),
        run('2026-12-10T05:59:00.000Z', [stageResult('quotes', 'error', 0)], 'failed'),
      ],
    });
    expect(multiple.overallStatus).toBe('outage');
    expect(source(multiple, 'quotes').status).toBe('error');
  });

  it('surfaces fallback stages distinctly from operational ones', () => {
    const withFallback = run(
      '2026-12-10T06:00:00.000Z',
      ALL_STAGES.map((s) => stageResult(s, s === 'quotes' ? 'fallback' : 'ok', s === 'quotes' ? 0 : 5)),
    );
    const report = build({ runs: [withFallback] });
    expect(source(report, 'quotes').status).toBe('fallback');
    expect(source(report, 'quotes').lastSyncAt).toBe('2026-12-10T06:00:00.000Z');
    expect(report.overallStatus).toBe('degraded');
  });

  it('splits the shared filings stage per regime and honors per-source configuration', () => {
    const skippedFilings = run(
      '2026-12-10T06:00:00.000Z',
      ALL_STAGES.map((s) => stageResult(s, s === 'filings' ? 'skipped' : 'ok', s === 'filings' ? 0 : 5)),
    );
    const report = build({
      runs: [skippedFilings],
      config: config({ hasEdinet: false, japanEdinetProvider: 'seeded-fallback' }),
    });

    // SEC queried successfully but found no new filings today: still operational.
    expect(source(report, 'sec_edgar').status).toBe('operational');
    const edinet = source(report, 'japan_edinet');
    expect(edinet.status).toBe('not_configured');
    expect(edinet.evidenceCount).toBe(3);
  });

  it('treats deterministic Gemini fallback and missing storage as degraded evidence, not operational', () => {
    const report = build({
      runs: [allOkRun('2026-12-10T06:00:00.000Z')],
      config: config({ geminiMode: 'deterministic-fallback', hasDb: false, hasKv: false, storageError: 'storage-evidence-unavailable' }),
    });
    expect(source(report, 'gemini').status).toBe('fallback');
    expect(source(report, 'storage_d1').status).toBe('error');
    expect(source(report, 'storage_kv').status).toBe('fallback');
    expect(report.storage.database).toBe('in-memory-seed');
  });
});
