#!/usr/bin/env tsx
/**
 * GitHub Actions direct sync runner.
 *
 * Executes the same daily pipeline the Worker used to expose via
 * POST /api/jobs/* (src/worker/services/sync/pipeline.ts), but on the Actions
 * runner: provider keys come from GitHub Secrets and D1/KV writes go straight
 * to Cloudflare storage through scripts/cf-rest.ts — no Worker HTTP hop, no
 * SYNC_ADMIN_TOKEN, no secrets stored on the Worker.
 *
 * Usage:
 *   tsx scripts/run-sync-direct.ts [--stages fx_ecb,quotes] [--max-quote-credits 7]
 *        [--max-reports-refresh 3] [--holdings-dir DIR] [--update-existing-only true|false]
 *
 * Required env: CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID.
 * Optional batch secrets (only non-empty values are forwarded):
 *   GEMINI_API_KEY, TWELVE_DATA_API_KEY, MARKETAUX_API_KEY, EDINET_API_KEY,
 *   SEC_EDGAR_USER_AGENT, OPENFIGI_API_KEY, EODHD_API_KEY.
 */
import { readdir, readFile } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runDailyUniverseSync, ALL_SYNC_STAGES, type SyncPipelineEnv } from '../src/worker/services/sync/pipeline';
import { invalidateHttpCaches } from '../src/worker/middleware/cache';
import { createCacheStore, InMemoryCacheStore } from '../src/worker/lib/cache';
import { createSyncBatchCacheStore } from './sync-batch-cache';
import type { SyncStage } from '../src/shared/types';
import { createD1RestAdapter, createKvRestAdapter } from './cf-rest';

// Non-secret resource IDs from cloudflare.config.ts; overridable via env for forks.
const DEFAULT_DATABASE_ID = '3c791fe8-3189-4a54-a9d4-99eceea1c9ef';
const DEFAULT_KV_NAMESPACE_ID = 'c6d0c48cad6e41a7a4893cd3ec47b767';

const BATCH_SECRET_KEYS = [
  'GEMINI_ENABLED',
  'GEMINI_API_KEY',
  'TWELVE_DATA_API_KEY',
  'TWELVE_DATA_DAILY_CAP',
  'TWELVE_DATA_MINUTE_CAP',
  'EODHD_API_KEY',
  'ALLOW_EODHD_ENTERPRISE',
  'MARKETAUX_API_KEY',
  'OPENFIGI_API_KEY',
  'SEC_EDGAR_USER_AGENT',
  'EDINET_API_KEY',
  'ENABLE_LIVE_ETF_CSV',
] as const;

export interface SyncDirectArgs {
  stages?: SyncStage[];
  maxQuoteCredits: number;
  maxReportsRefresh: number;
  holdingsDir?: string;
  updateExistingOnly: boolean;
}

export function parseSyncArgs(argv: string[]): SyncDirectArgs {
  const out: SyncDirectArgs = { maxQuoteCredits: 7, maxReportsRefresh: 3, updateExistingOnly: true };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = argv[i + 1];
    const takeValue = (flag: string): string => {
      if (next === undefined || next.startsWith('--')) throw new Error(`${flag} requires a value`);
      i += 1;
      return next;
    };
    if (arg === '--stages') {
      const stages = takeValue(arg)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean) as SyncStage[];
      const invalid = stages.filter((s) => !ALL_SYNC_STAGES.includes(s));
      if (stages.length === 0 || invalid.length > 0) {
        throw new Error(`Invalid --stages value (unknown: ${invalid.join(', ') || 'empty'}); allowed: ${ALL_SYNC_STAGES.join(',')}`);
      }
      out.stages = stages;
    } else if (arg === '--max-quote-credits') {
      out.maxQuoteCredits = Number.parseInt(takeValue(arg), 10);
    } else if (arg === '--max-reports-refresh') {
      out.maxReportsRefresh = Number.parseInt(takeValue(arg), 10);
    } else if (arg === '--holdings-dir') {
      out.holdingsDir = takeValue(arg);
    } else if (arg === '--update-existing-only') {
      out.updateExistingOnly = takeValue(arg) !== 'false';
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  if (!Number.isFinite(out.maxQuoteCredits) || out.maxQuoteCredits < 1 || out.maxQuoteCredits > 20) {
    throw new Error('--max-quote-credits must be an integer between 1 and 20');
  }
  if (!Number.isFinite(out.maxReportsRefresh) || out.maxReportsRefresh < 1 || out.maxReportsRefresh > 10) {
    throw new Error('--max-reports-refresh must be an integer between 1 and 10');
  }
  return out;
}

async function loadHoldingsCsvByEtf(dir: string): Promise<Record<string, string>> {
  const byEtf: Record<string, string> = {};
  let entries: string[];
  try {
    entries = await readdir(dir);
  } catch {
    return byEtf;
  }
  for (const entry of entries.sort()) {
    if (extname(entry).toLowerCase() !== '.csv') continue;
    const ticker = basename(entry, extname(entry)).toUpperCase();
    const csv = await readFile(join(dir, entry), 'utf8');
    const head = csv.trimStart().slice(0, 64).toLowerCase();
    if (head.startsWith('<!doctype html') || head.startsWith('<html')) {
      console.warn(`[sync-direct] Skipping ${ticker}: payload is HTML, not CSV`);
      continue;
    }
    byEtf[ticker] = csv;
  }
  return byEtf;
}

export async function main(argv: string[] = process.argv.slice(2)): Promise<number> {
  const args = parseSyncArgs(argv);

  const accountId = (process.env.CLOUDFLARE_ACCOUNT_ID || '').trim();
  const apiToken = (process.env.CLOUDFLARE_API_TOKEN || '').trim();
  if (!accountId || !apiToken) {
    console.error('[sync-direct] CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN must be configured.');
    return 1;
  }
  const cf = {
    accountId,
    apiToken,
    databaseId: (process.env.CLOUDFLARE_D1_DATABASE_ID || '').trim() || DEFAULT_DATABASE_ID,
    kvNamespaceId: (process.env.CLOUDFLARE_KV_NAMESPACE_ID || '').trim() || DEFAULT_KV_NAMESPACE_ID,
  };

  // Forward only non-empty batch configuration: an empty string would parse
  // as a numeric 0 cap / disabled flag inside the pipeline.
  const batchEnv: Record<string, string> = { ENVIRONMENT: 'production' };
  for (const key of BATCH_SECRET_KEYS) {
    const value = (process.env[key] || '').trim();
    if (value) batchEnv[key] = value;
  }
  if (!batchEnv.GEMINI_ENABLED) batchEnv.GEMINI_ENABLED = 'true';

  const kvRest = createKvRestAdapter(cf);
  const env: SyncPipelineEnv = {
    ...(batchEnv as Partial<SyncPipelineEnv>),
    DB: createD1RestAdapter(cf),
    VALUE_PRISM_KV: kvRest,
  };

  const holdingsCsvByEtf = args.holdingsDir ? await loadHoldingsCsvByEtf(args.holdingsDir) : undefined;
  if (args.holdingsDir && Object.keys(holdingsCsvByEtf ?? {}).length === 0) {
    console.warn(`[sync-direct] No valid holdings CSVs in ${args.holdingsDir}; nothing to ingest.`);
    return 0;
  }

  const runStartMs = Date.now();
  const batchCache = createSyncBatchCacheStore(createCacheStore(kvRest), {
    putBulk: (entries) => kvRest.putBulk(entries),
  });
  let result: Awaited<ReturnType<typeof runDailyUniverseSync>>;
  try {
    result = await runDailyUniverseSync({
      env,
      triggerSource: 'github_actions',
      stages: args.stages,
      maxReportsRefresh: args.maxReportsRefresh,
      maxQuoteCredits: args.maxQuoteCredits,
      updateExistingOnly: args.updateExistingOnly,
      syntheticHoldingsCsvByEtf: holdingsCsvByEtf,
      enableLiveEtfCsvFetch: holdingsCsvByEtf ? false : undefined,
      cacheOverride: batchCache,
    });
  } finally {
    await batchCache.flush();
  }
  const kvStats = batchCache.stats();
  console.log(
    `[sync-direct] kv-overlay cacheHits=${kvStats.cacheHits} innerGets=${kvStats.innerGets} flushedEntries=${kvStats.flushedEntries} writeRequests=${kvStats.writeRequests}`,
  );

  // The Worker is no longer in the write path, so purge its KV HTTP-cache
  // tier here (same keys the cache middleware serves) after a completed run.
  await invalidateHttpCaches(new InMemoryCacheStore(), env.VALUE_PRISM_KV);

  console.log(`[sync-direct] status=${result.status} durationMs=${Date.now() - runStartMs} fx=${result.fxUpdated} quotes=${result.quotesUpdated} newsClusters=${result.newsClustersUpserted} filings=${result.filingsUpserted} reports=${result.reportsRefreshed} briefings=${result.briefingsUpdated}`);
  for (const step of result.stepSummary) {
    console.log(`[sync-direct] stage=${step.stage} status=${step.status} count=${step.count} durationMs=${step.durationMs} — ${step.detail}`);
  }

  const hasStageError = result.stepSummary.some((step) => step.status === 'error');
  return result.status === 'failed' || result.status === 'partial' || hasStageError ? 1 : 0;
}

const isMain = process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  main().then(
    (code) => {
      process.exitCode = code;
    },
    (error: unknown) => {
      console.error('[sync-direct] Fatal error:', error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    },
  );
}
