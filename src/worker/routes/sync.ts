import type { SyncRunRecord, SyncStage, SyncStageResult } from '@/shared/types';
import { logStructured } from '../lib/logger';
import { DEFAULT_TWELVE_DATA_DAILY_CAP, DEFAULT_TWELVE_DATA_MINUTE_CAP, readMarketDataQuota } from '../services/market-data/quota';
import { getGeminiMode, isGeminiEnabled } from '../services/gemini/runtime';
import { ALL_SYNC_STAGES } from '../services/sync/stages';
import { buildSyncHealthReport } from '../services/sync/health';
import { cacheOf, portsOf, type ApiApp } from './helpers';

/**
 * Read-only sync status for the /sync page and Wire strip.
 *
 * The batch pipeline itself no longer runs on this Worker: GitHub Actions
 * (sync-daily.yml / sync-ishares-csv.yml) executes it on a runner and writes
 * D1/KV directly, and there is no HTTP trigger endpoint to protect. Provider
 * configuration is therefore derived from recorded runs + stored-data
 * evidence instead of Worker env keys, which no longer exist here.
 */
function latestStageResult(runs: SyncRunRecord[], stage: SyncStage): SyncStageResult | undefined {
  for (const run of runs) {
    const result = run.stepSummary.find((s) => s.stage === stage);
    if (result) return result;
  }
  return undefined;
}

function stageAttempted(runs: SyncRunRecord[], stage: SyncStage): boolean {
  return latestStageResult(runs, stage) !== undefined;
}

/** Gemini mode as exercised by the most recent recorded AI stages. */
function derivedGeminiMode(env: { GEMINI_ENABLED?: string } | undefined, runs: SyncRunRecord[]) {
  if (!isGeminiEnabled(env)) return 'disabled' as const;
  const trap = latestStageResult(runs, 'value_trap_refresh');
  const briefing = latestStageResult(runs, 'daily_briefing');
  if (trap?.status === 'ok' || briefing?.status === 'ok') return 'live-api' as const;
  if (trap || briefing) return 'deterministic-fallback' as const;
  return getGeminiMode(env);
}

/** Quotes stage detail embeds the provider name ("Provider: X · …"). */
function derivedMarketDataProvider(runs: SyncRunRecord[]): string {
  const detail = latestStageResult(runs, 'quotes')?.detail ?? '';
  const match = /^Provider:\s*([^·]+?)(?:\s*·|$)/.exec(detail);
  return match?.[1]?.trim() || 'github-actions-batch';
}

export function registerSyncRoutes(app: ApiApp): void {
  app.get('/api/sync/status', async (c) => {
    const { sync } = portsOf(c);
    const cache = cacheOf(c);
    const [recentRuns, latestCachedRaw, marketDataQuota] = await Promise.all([
      sync.getRecentSyncRuns(8),
      cache.get('sync:latest'),
      readMarketDataQuota(cache, DEFAULT_TWELVE_DATA_DAILY_CAP, DEFAULT_TWELVE_DATA_MINUTE_CAP),
    ]);
    // A corrupt/legacy KV entry must degrade to "no cached run" (mirrors the
    // /api/sync/health handler), never throw a 500 for a status page.
    let latestCached: unknown = null;
    if (latestCachedRaw) {
      try {
        latestCached = JSON.parse(latestCachedRaw);
      } catch {
        latestCached = null;
      }
    }
    const cachedRun =
      latestCached && typeof latestCached === 'object' && Array.isArray((latestCached as SyncRunRecord).stepSummary)
        ? [latestCached as SyncRunRecord]
        : [];
    const runs = recentRuns.length > 0 ? recentRuns : cachedRun;
    const geminiMode = derivedGeminiMode(c.env, runs);
    const holdingsDetail = latestStageResult(runs, 'etf_holdings')?.detail ?? '';
    const hasNewsSuccess = latestStageResult(runs, 'news_gemini')?.status === 'ok';

    return c.json({
      cronSchedule: '0 6 * * 1-5',
      stages: ALL_SYNC_STAGES,
      geminiEnabled: isGeminiEnabled(c.env),
      marketDataQuota,
      adapters: {
        etfHoldings: holdingsDetail.includes('SEC N-PORT')
          ? 'sec-nport-live + actions-csv-ingest'
          : 'actions-csv-ingest',
        fx: 'frankfurter-ecb-live',
        marketData: derivedMarketDataProvider(runs),
        news: hasNewsSuccess ? 'marketaux-live' : 'seeded-fallback',
        secEdgar: stageAttempted(runs, 'filings') ? 'configured' : 'seeded-fallback',
        japanEdinet: stageAttempted(runs, 'filings') ? 'edinet-v2-live' : 'seeded-fallback',
        gemini: geminiMode,
      },
      latestRun: recentRuns[0] ?? latestCached,
      recentRuns,
    });
  });

  // Per-source sync health for the /sync status page. Derived from recorded sync runs (sync_runs
  // / KV sync:latest) plus latest stored-data evidence; performs no live outbound API pings so
  // metered providers (Twelve Data, Gemini) are never drained by a status check.
  app.get('/api/sync/health', async (c) => {
    const { sync } = portsOf(c);
    const cache = cacheOf(c);

    const emptyEvidence = (): Awaited<ReturnType<typeof sync.getSyncEvidence>> => ({
      fxAsOfDate: null,
      latestFilingAtByRegime: {},
      filingCountByRegime: {},
      latestNewsAt: null,
      latestHoldingAsOf: null,
      latestEtfSyncedAt: null,
      latestSecurityUpdatedAt: null,
      latestBriefingAsOf: null,
      latestValueTrapAt: null,
      counts: { securities: 0, listings: 0, holdings: 0, filings: 0, newsClusters: 0, fxRates: 0, valueTrapReports: 0 },
    });

    const loadD1State = async () => {
      try {
        const [runs, ev] = await Promise.all([sync.getRecentSyncRuns(10), sync.getSyncEvidence()]);
        return { recentRuns: runs, evidence: ev, storageError: undefined as string | undefined };
      } catch {
        // A broken store must surface as a degraded source on this page, not a bare 500.
        logStructured('error', 'sync_health_evidence_failed', { hasDb: Boolean(c.env?.DB) });
        return {
          recentRuns: [] as Awaited<ReturnType<typeof sync.getRecentSyncRuns>>,
          evidence: emptyEvidence(),
          storageError: 'storage-evidence-unavailable' as string | undefined,
        };
      }
    };

    const [d1State, marketDataQuota] = await Promise.all([
      loadD1State(),
      readMarketDataQuota(cache, DEFAULT_TWELVE_DATA_DAILY_CAP, DEFAULT_TWELVE_DATA_MINUTE_CAP),
    ]);
    let recentRuns = d1State.recentRuns;
    const { evidence, storageError } = d1State;

    if (!storageError && recentRuns.length === 0) {
      const latestCachedRaw = await cache.get('sync:latest').catch(() => null);
      if (latestCachedRaw) {
        try {
          recentRuns = [JSON.parse(latestCachedRaw)];
        } catch {
          // Ignore malformed cache entry; the page simply reports no recorded runs.
        }
      }
    }
    const filingsAttempted = stageAttempted(recentRuns, 'filings');
    const hasSecEdgar = filingsAttempted && (evidence.filingCountByRegime['SEC_EDGAR'] ?? 0) > 0;
    const hasEdinet = filingsAttempted && (evidence.filingCountByRegime['JP_EDINET'] ?? 0) > 0;
    const hasMarketaux = latestStageResult(recentRuns, 'news_gemini')?.status === 'ok';
    const holdingsDetail = latestStageResult(recentRuns, 'etf_holdings')?.detail ?? '';
    const geminiMode = derivedGeminiMode(c.env, recentRuns);

    const report = buildSyncHealthReport({
      now: new Date(),
      recentRuns,
      evidence,
      // GitHub Actions schedules (sync-daily.yml 06:00 stage-by-stage, sync-ishares-csv.yml 06:30)
      // and writes D1/KV directly from the runner — there is no Worker cron or trigger endpoint.
      cronSchedule: '0 6 * * 1-5 · 30 6 * * 1-5',
      environment: c.env?.ENVIRONMENT ?? 'development',
      config: {
        hasDb: Boolean(c.env?.DB),
        hasKv: Boolean(c.env?.VALUE_PRISM_KV),
        storageError,
        marketDataProvider: derivedMarketDataProvider(recentRuns),
        etfHoldingsProvider: holdingsDetail.includes('SEC N-PORT')
          ? 'sec-nport-live + actions-csv-ingest'
          : 'actions-csv-ingest',
        secEdgarProvider: hasSecEdgar ? 'configured' : 'seeded-fallback',
        japanEdinetProvider: hasEdinet ? 'edinet-v2-live' : 'seeded-fallback',
        newsProvider: hasMarketaux ? 'marketaux-live' : 'seeded-fallback',
        geminiMode,
        hasSecEdgar,
        hasEdinet,
        hasMarketaux,
        hasOpenFigi: false,
        hasHoldingsIngest: stageAttempted(recentRuns, 'etf_holdings'),
        marketDataQuota,
      },
    });

    c.header('Cache-Control', 'no-store');
    return c.json(report);
  });
}
