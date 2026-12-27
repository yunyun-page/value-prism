import { getAllExchangeSessionStatuses } from '@/shared/timezone';
import { PUBLISHER_EXCLUSION_DISCLAIMER, UNIVERSE_ATTRIBUTION_NOTICE } from '@/shared/compliance';
import { ALLOWED_GEMINI_MODELS } from '@/shared/model-policy';
import { fetchEcbFxRates } from '../services/fx/frankfurter';
import { DEFAULT_TWELVE_DATA_DAILY_CAP, DEFAULT_TWELVE_DATA_MINUTE_CAP, readMarketDataQuota } from '../services/market-data/quota';
import { isGeminiEnabled, readModelUsageSummary } from '../services/gemini/runtime';
import {
  MARKETAUX_DAILY_REQUEST_CAP,
  readMarketauxDailyUsage,
} from '../services/news/marketauxAdapter';
import { cacheOf, portsOf, type ApiApp } from './helpers';
import type { CacheStore } from '@/worker/lib/cache';
import type { ModelUsageSummaryRow } from '../services/gemini/runtime';

const MODEL_USAGE_CACHE_TTL_MS = 15_000;
let lastInMemoryUsageCache: { expiresAt: number; value: Promise<ModelUsageSummaryRow[]> } | null = null;
const kvUsageCache = new WeakMap<object, { expiresAt: number; value: Promise<ModelUsageSummaryRow[]> }>();

function readCachedModelUsageSummary(cache: CacheStore, kvBinding?: KVNamespace): Promise<ModelUsageSummaryRow[]> {
  const now = Date.now();
  if (kvBinding) {
    const hit = kvUsageCache.get(kvBinding);
    if (hit && hit.expiresAt > now) return hit.value;
    const value = readModelUsageSummary(cache, [...ALLOWED_GEMINI_MODELS]);
    kvUsageCache.set(kvBinding, { expiresAt: now + MODEL_USAGE_CACHE_TTL_MS, value });
    return value;
  }
  if (lastInMemoryUsageCache && lastInMemoryUsageCache.expiresAt > now) return lastInMemoryUsageCache.value;
  const value = readModelUsageSummary(cache, [...ALLOWED_GEMINI_MODELS]);
  lastInMemoryUsageCache = { expiresAt: now + MODEL_USAGE_CACHE_TTL_MS, value };
  return value;
}

export function registerSystemRoutes(app: ApiApp): void {
  app.get('/api/health', async (c) => {
    const { securities, sync } = portsOf(c);
    const cache = cacheOf(c);
    // Provider keys live in GitHub Actions now; this endpoint only reports the
    // shared KV quota counters the batch maintains, at the default caps.
    const [audit, geminiUsage, marketDataQuota, marketauxRequestsUsedToday, recentRuns] = await Promise.all([
      securities.auditAllowlistCompliance(),
      readCachedModelUsageSummary(cache, c.env?.VALUE_PRISM_KV),
      readMarketDataQuota(cache, DEFAULT_TWELVE_DATA_DAILY_CAP, DEFAULT_TWELVE_DATA_MINUTE_CAP),
      readMarketauxDailyUsage(cache),
      sync.getRecentSyncRuns(1).catch(() => []),
    ]);
    const geminiEnabled = isGeminiEnabled(c.env);
    // Track C7: the batch's recorded AI stages are the source of truth for whether live
    // Gemini ran today; KV usage counters alone can read zero on a fresh isolate.
    const latestTrap = recentRuns[0]?.stepSummary.find((s) => s.stage === 'value_trap_refresh');
    const latestBriefing = recentRuns[0]?.stepSummary.find((s) => s.stage === 'daily_briefing');
    const geminiMode = !geminiEnabled
      ? 'disabled'
      : latestTrap?.status === 'ok' || latestBriefing?.status === 'ok'
        ? 'live-api'
        : latestTrap || latestBriefing
          ? 'deterministic-fallback'
          : geminiUsage.some((row) => row.usedToday > 0)
            ? 'live-api'
            : 'deterministic-fallback';

    return c.json({
      service: 'value-prism',
      status: audit.nonAllowlistedCount === 0 ? 'ok' : 'degraded',
      runtime: 'cloudflare-workers',
      // Deployed edges must set ENVIRONMENT=production (wrangler vars) so Secure cookie flags
      // and fail-closed secret guards activate; surfaced here to make a forgotten var visible.
      environment: c.env?.ENVIRONMENT ?? 'development',
      storage: c.env?.DB ? 'cloudflare-d1' : 'in-memory-seed',
      cache: c.env?.VALUE_PRISM_KV ? 'cloudflare-kv' : 'in-memory',
      marketDataProvider: 'github-actions-batch',
      marketDataQuota,
      geminiEnabled,
      geminiMode,
      geminiUsage,
      marketauxUsage: {
        requestsUsedToday: marketauxRequestsUsedToday,
        dailyCap: MARKETAUX_DAILY_REQUEST_CAP,
      },
      universeAudit: audit,
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/pulse', async (c) => {
    const { securities, research, news, filings } = portsOf(c);
    const cache = cacheOf(c);
    const [etfs, rows, briefing, newsRows, filingRows, fx] = await Promise.all([
      securities.getAnchorEtfs(),
      research.getPulseTreemapSecurities(),
      research.getGlobalBriefing(),
      news.getNewsClusters({ limit: 24 }),
      filings.getFilings(undefined, 6),
      fetchEcbFxRates(cache),
    ]);

    return c.json({
      etfs,
      exchangeSessions: getAllExchangeSessionStatuses(),
      briefing,
      treemapSecurities: rows,
      catalystWire: newsRows,
      recentFilings: filingRows,
      fx,
      compliance: {
        disclaimer: PUBLISHER_EXCLUSION_DISCLAIMER,
        universeNotice: UNIVERSE_ATTRIBUTION_NOTICE,
      },
    });
  });
}
