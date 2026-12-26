import type {
  SyncHealthReport,
  SyncHealthSummary,
  SyncRunRecord,
  SyncSourceHealth,
  SyncSourceStatus,
  SyncStage,
  SyncStageResult,
  SyncStoreEvidence,
} from '@/shared/types';

/**
 * Pure derivation of per-source sync health from recorded pipeline runs plus
 * stored-data evidence. Deliberately performs no live outbound pings: probing
 * Twelve Data / Gemini on a status page would burn metered credits, so the
 * status reflects the last batch-sync outcome and the newest stored record.
 */

export interface SyncHealthConfig {
  hasDb: boolean;
  hasKv: boolean;
  /** Generic storage failure marker (never raw error text) when evidence queries fail. */
  storageError?: string;
  marketDataProvider: string;
  etfHoldingsProvider: string;
  secEdgarProvider: string;
  japanEdinetProvider: string;
  newsProvider: string;
  geminiMode: 'disabled' | 'live-api' | 'deterministic-fallback';
  hasSecEdgar: boolean;
  hasEdinet: boolean;
  hasMarketaux: boolean;
  hasOpenFigi: boolean;
  /** True once a GitHub Actions holdings-ingest run has been recorded. */
  hasHoldingsIngest: boolean;
  marketDataQuota: SyncHealthReport['marketDataQuota'];
}

interface StageAttempt {
  run: SyncRunRecord;
  result: SyncStageResult;
}

const HOUR_MS = 3_600_000;

function parseTime(value: string | null): number | null {
  if (!value) return null;
  const ms = Date.parse(value.length === 10 ? `${value}T00:00:00.000Z` : value);
  return Number.isFinite(ms) ? ms : null;
}

function stageAttempts(runsDesc: SyncRunRecord[], stage: SyncStage): { attempt: StageAttempt | null; success: StageAttempt | null } {
  let attempt: StageAttempt | null = null;
  let success: StageAttempt | null = null;
  for (const run of runsDesc) {
    const result = run.stepSummary.find((s) => s.stage === stage);
    if (!result) continue;
    if (!attempt) attempt = { run, result };
    if (!success && (result.status === 'ok' || result.status === 'fallback')) {
      success = { run, result };
    }
    if (attempt && success) break;
  }
  return { attempt, success };
}

interface StageSourceDef {
  id: string;
  name: string;
  group: string;
  provider: string;
  stage: SyncStage;
  configured: boolean;
  notConfiguredDetail: string;
  staleAfterHours: number;
  evidenceAt: string | null;
  evidenceCount: number | null;
  treatSkippedAsOk?: boolean;
}

function buildStageSource(def: StageSourceDef, runsDesc: SyncRunRecord[], nowMs: number): SyncSourceHealth {
  const { attempt, success } = stageAttempts(runsDesc, def.stage);
  const lastSyncAt = success?.run.completedAt ?? null;
  const lastSyncMs = parseTime(lastSyncAt);
  const ageMs = lastSyncMs === null ? null : Math.max(0, nowMs - lastSyncMs);
  const staleAfterMs = def.staleAfterHours * HOUR_MS;

  let status: SyncSourceStatus;
  let detail: string;
  if (!def.configured) {
    status = 'not_configured';
    detail = def.notConfiguredDetail;
  } else if (!attempt) {
    status = 'unknown';
    detail = 'No recorded sync run includes this stage yet.';
  } else if (attempt.result.status === 'error') {
    status = 'error';
    detail = `Latest sync attempt failed: ${attempt.result.detail}`;
  } else if (attempt.result.status === 'fallback') {
    status = 'fallback';
    detail = `Latest attempt completed with fallback data: ${attempt.result.detail}`;
  } else if (attempt.result.status === 'skipped' && !def.treatSkippedAsOk) {
    status = 'skipped';
    detail = attempt.result.detail;
  } else if (ageMs !== null && ageMs > staleAfterMs) {
    status = 'stale';
    detail = `Last successful sync is older than ${def.staleAfterHours}h.`;
  } else {
    status = 'operational';
    detail = attempt.result.detail;
  }

  return {
    id: def.id,
    name: def.name,
    group: def.group,
    provider: def.provider,
    stage: def.stage,
    configured: def.configured,
    status,
    lastSyncAt,
    lastAttemptAt: attempt?.run.completedAt ?? null,
    lastStageStatus: attempt?.result.status ?? null,
    lastCount: attempt?.result.count ?? null,
    lastDetail: attempt?.result.detail ?? null,
    lastDurationMs: attempt?.result.durationMs ?? null,
    evidenceAt: def.evidenceAt,
    evidenceCount: def.evidenceCount,
    ageMs,
    staleAfterMs,
    detail,
  };
}

function buildGeminiSource(
  config: SyncHealthConfig,
  runsDesc: SyncRunRecord[],
  evidence: SyncStoreEvidence,
): SyncSourceHealth {
  const trap = stageAttempts(runsDesc, 'value_trap_refresh');
  const briefing = stageAttempts(runsDesc, 'daily_briefing');
  const attempts = [trap.attempt, briefing.attempt].filter((a): a is StageAttempt => Boolean(a));
  const successes = [trap.success, briefing.success].filter((a): a is StageAttempt => Boolean(a));
  const latestAttempt = attempts.sort((a, b) => b.run.completedAt.localeCompare(a.run.completedAt))[0] ?? null;
  const latestSuccess = successes.sort((a, b) => b.run.completedAt.localeCompare(a.run.completedAt))[0] ?? null;

  let status: SyncSourceStatus;
  let detail: string;
  if (config.geminiMode === 'disabled') {
    status = 'not_configured';
    detail = 'GEMINI_ENABLED is not "true"; Gemini outbound calls are disabled by the operator kill-switch.';
  } else if (config.geminiMode === 'deterministic-fallback') {
    status = 'fallback';
    detail = 'AI stages ran without a live Gemini key (GitHub Actions secret); deterministic fallback reports/briefings are served.';
  } else if (!latestAttempt) {
    status = 'unknown';
    detail = 'Live Gemini configured, but no AI stage has been recorded in a sync run yet.';
  } else if (latestAttempt.result.status === 'error') {
    status = 'error';
    detail = `Latest AI stage attempt failed: ${latestAttempt.result.detail}`;
  } else {
    status = 'operational';
    detail = 'Live Gemini API configured and the latest AI stages completed without error.';
  }

  return {
    id: 'gemini',
    name: 'Google Gemini',
    group: 'News & AI',
    provider: config.geminiMode,
    stage: null,
    configured: config.geminiMode === 'live-api',
    status,
    lastSyncAt: latestSuccess?.run.completedAt ?? null,
    lastAttemptAt: latestAttempt?.run.completedAt ?? null,
    lastStageStatus: latestAttempt?.result.status ?? null,
    lastCount: latestAttempt?.result.count ?? null,
    lastDetail: latestAttempt?.result.detail ?? null,
    lastDurationMs: latestAttempt?.result.durationMs ?? null,
    evidenceAt: evidence.latestValueTrapAt,
    evidenceCount: evidence.counts.valueTrapReports,
    ageMs: null,
    staleAfterMs: null,
    detail,
  };
}

export function buildSyncHealthReport(input: {
  now: Date;
  recentRuns: SyncRunRecord[];
  evidence: SyncStoreEvidence;
  config: SyncHealthConfig;
  cronSchedule: string;
  environment: string;
}): SyncHealthReport {
  const { config, evidence } = input;
  const nowMs = input.now.getTime();
  // Repository returns newest first; sort defensively so derivation is order-independent.
  const runsDesc = [...input.recentRuns].sort((a, b) => b.startedAt.localeCompare(a.startedAt));

  const sources: SyncSourceHealth[] = [
    buildStageSource(
      {
        id: 'quotes',
        name: 'Market Quotes & Daily Bars',
        group: 'Market Data',
        provider: config.marketDataProvider,
        stage: 'quotes',
        configured: config.marketDataProvider !== 'deterministic-mock',
        notConfiguredDetail:
          'No live market-data run recorded yet (GitHub Actions quotes stage); deterministic mock quotes are served.',
        staleAfterHours: 96,
        evidenceAt: evidence.latestEtfSyncedAt,
        evidenceCount: evidence.counts.securities,
      },
      runsDesc,
      nowMs,
    ),
    buildStageSource(
      {
        id: 'fx_ecb',
        name: 'ECB FX Reference Rates',
        group: 'Market Data',
        provider: 'frankfurter-ecb-live',
        stage: 'fx_ecb',
        configured: true,
        notConfiguredDetail: 'Frankfurter/ECB feed is not configured.',
        staleAfterHours: 96,
        evidenceAt: evidence.fxAsOfDate,
        evidenceCount: evidence.counts.fxRates,
      },
      runsDesc,
      nowMs,
    ),
    buildStageSource(
      {
        id: 'etf_holdings',
        name: 'Anchor ETF Holdings',
        group: 'Universe',
        provider: config.etfHoldingsProvider,
        stage: 'etf_holdings',
        configured: config.hasSecEdgar || config.hasHoldingsIngest,
        notConfiguredDetail:
          'No holdings-ingest run recorded yet (GitHub Actions SEC N-PORT / iShares CSV); the verified FTS5 universe is retained.',
        staleAfterHours: 168,
        evidenceAt: evidence.latestHoldingAsOf,
        evidenceCount: evidence.counts.holdings,
      },
      runsDesc,
      nowMs,
    ),
    {
      id: 'openfigi',
      name: 'OpenFIGI Resolver',
      group: 'Universe',
      provider: config.hasOpenFigi ? 'openfigi-live' : 'synthetic-figi-fallback',
      stage: null,
      configured: config.hasOpenFigi,
      status: config.hasOpenFigi ? 'unknown' : 'not_applicable',
      lastSyncAt: null,
      lastAttemptAt: null,
      lastStageStatus: null,
      lastCount: null,
      lastDetail: null,
      lastDurationMs: null,
      evidenceAt: null,
      evidenceCount: null,
      ageMs: null,
      staleAfterMs: null,
      detail: config.hasOpenFigi
        ? 'On-demand ISIN→FIGI resolution only; there is no scheduled sync for this source.'
        : 'OpenFIGI resolution runs in the GitHub Actions batch only (no Worker key); synthetic FIGIs cover the gaps.',
    },
    buildStageSource(
      {
        id: 'sec_edgar',
        name: 'US SEC EDGAR Filings',
        group: 'Regulatory Filings',
        provider: config.secEdgarProvider,
        stage: 'filings',
        configured: config.hasSecEdgar,
        notConfiguredDetail: 'No SEC EDGAR filings recorded from a GitHub Actions batch run yet; seeded filings are retained.',
        staleAfterHours: 168,
        evidenceAt: evidence.latestFilingAtByRegime['SEC_EDGAR'] ?? null,
        evidenceCount: evidence.filingCountByRegime['SEC_EDGAR'] ?? 0,
        treatSkippedAsOk: true,
      },
      runsDesc,
      nowMs,
    ),
    buildStageSource(
      {
        id: 'japan_edinet',
        name: 'Japan FSA EDINET v2',
        group: 'Regulatory Filings',
        provider: config.japanEdinetProvider,
        stage: 'filings',
        configured: config.hasEdinet,
        notConfiguredDetail: 'No EDINET filings recorded from a GitHub Actions batch run yet; seeded filings are retained.',
        staleAfterHours: 168,
        evidenceAt: evidence.latestFilingAtByRegime['JP_EDINET'] ?? null,
        evidenceCount: evidence.filingCountByRegime['JP_EDINET'] ?? 0,
        treatSkippedAsOk: true,
      },
      runsDesc,
      nowMs,
    ),
    buildStageSource(
      {
        id: 'marketaux_news',
        name: 'Marketaux News (+ Gemini Triage)',
        group: 'News & AI',
        provider: config.newsProvider,
        stage: 'news_gemini',
        configured: config.hasMarketaux,
        notConfiguredDetail: 'No successful Marketaux news run recorded yet (GitHub Actions); seeded news clusters are retained.',
        staleAfterHours: 96,
        evidenceAt: evidence.latestNewsAt,
        evidenceCount: evidence.counts.newsClusters,
      },
      runsDesc,
      nowMs,
    ),
    buildGeminiSource(config, runsDesc, evidence),
    buildStageSource(
      {
        id: 'value_trap_refresh',
        name: 'Value-Trap Diagnostics (Gemini)',
        group: 'News & AI',
        provider: config.geminiMode,
        stage: 'value_trap_refresh',
        configured: config.geminiMode === 'live-api',
        notConfiguredDetail: 'Gemini live API is not configured; deterministic fallback diagnostics are served.',
        staleAfterHours: 168,
        evidenceAt: evidence.latestValueTrapAt,
        evidenceCount: evidence.counts.valueTrapReports,
      },
      runsDesc,
      nowMs,
    ),
    buildStageSource(
      {
        id: 'daily_briefing',
        name: 'Daily Rotation Briefing (Gemini)',
        group: 'News & AI',
        provider: config.geminiMode,
        stage: 'daily_briefing',
        configured: config.geminiMode === 'live-api',
        notConfiguredDetail: 'Gemini live API is not configured; deterministic fallback briefing is served.',
        staleAfterHours: 96,
        evidenceAt: evidence.latestBriefingAsOf,
        evidenceCount: null,
      },
      runsDesc,
      nowMs,
    ),
    {
      id: 'storage_d1',
      name: 'Cloudflare D1 Database',
      group: 'Infrastructure',
      provider: config.hasDb ? 'cloudflare-d1' : 'in-memory-seed',
      stage: null,
      configured: config.hasDb,
      status: config.storageError ? 'error' : config.hasDb ? 'operational' : 'fallback',
      lastSyncAt: null,
      lastAttemptAt: null,
      lastStageStatus: null,
      lastCount: null,
      lastDetail: null,
      lastDurationMs: null,
      evidenceAt: evidence.latestSecurityUpdatedAt,
      evidenceCount: evidence.counts.securities,
      ageMs: null,
      staleAfterMs: null,
      detail: config.storageError
        ? 'D1 evidence queries failed during this health check.'
        : config.hasDb
          ? `D1 bound; ${evidence.counts.securities} securities stored.`
          : 'No D1 binding; serving the in-memory seed dataset.',
    },
    {
      id: 'storage_kv',
      name: 'Cloudflare KV Cache',
      group: 'Infrastructure',
      provider: config.hasKv ? 'cloudflare-kv' : 'in-memory',
      stage: null,
      configured: config.hasKv,
      status: config.hasKv ? 'operational' : 'fallback',
      lastSyncAt: null,
      lastAttemptAt: null,
      lastStageStatus: null,
      lastCount: null,
      lastDetail: null,
      lastDurationMs: null,
      evidenceAt: null,
      evidenceCount: null,
      ageMs: null,
      staleAfterMs: null,
      detail: config.hasKv
        ? 'KV namespace bound (quotas, FX snapshot, sync cursor, latest run).'
        : 'No KV binding; isolate-local in-memory cache is used.',
    },
  ];

  const summary: SyncHealthSummary = {
    total: sources.length,
    operational: sources.filter((s) => s.status === 'operational').length,
    fallback: sources.filter((s) => s.status === 'fallback').length,
    stale: sources.filter((s) => s.status === 'stale').length,
    error: sources.filter((s) => s.status === 'error').length,
    skipped: sources.filter((s) => s.status === 'skipped').length,
    notConfigured: sources.filter((s) => s.status === 'not_configured').length,
    notApplicable: sources.filter((s) => s.status === 'not_applicable').length,
    unknown: sources.filter((s) => s.status === 'unknown').length,
  };

  const latestRun = runsDesc[0] ?? null;
  let overallStatus: SyncHealthReport['overallStatus'];
  // GitHub Actions runs all requested stages in a single invocation (sync-daily.yml), so a
  // single failed stage produces a 'partial' run record (or 'failed' if only one stage ran).
  // Escalate to outage only when multiple sources are simultaneously in error; one error
  // degrades instead of declaring a full outage.
  if (summary.error >= 2) {
    overallStatus = 'outage';
  } else if (
    summary.error > 0 ||
    summary.stale > 0 ||
    summary.fallback > 0 ||
    summary.skipped > 0 ||
    summary.notConfigured > 0
  ) {
    overallStatus = 'degraded';
  } else if (summary.operational === 0) {
    overallStatus = 'unknown';
  } else {
    overallStatus = 'operational';
  }

  return {
    checkedAt: input.now.toISOString(),
    overallStatus,
    cronSchedule: input.cronSchedule,
    environment: input.environment,
    storage: {
      database: config.hasDb ? 'cloudflare-d1' : 'in-memory-seed',
      cache: config.hasKv ? 'cloudflare-kv' : 'in-memory',
    },
    summary,
    sources,
    marketDataQuota: config.marketDataQuota,
    latestRun,
    recentRuns: runsDesc,
  };
}
