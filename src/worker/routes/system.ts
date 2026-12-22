import { getAllExchangeSessionStatuses } from '@/shared/timezone';
import { PUBLISHER_EXCLUSION_DISCLAIMER, UNIVERSE_ATTRIBUTION_NOTICE } from '@/shared/compliance';
import { ALLOWED_GEMINI_MODELS } from '@/shared/model-policy';
import { fetchEcbFxRates } from '../services/fx/frankfurter';
import { DEFAULT_TWELVE_DATA_DAILY_CAP, DEFAULT_TWELVE_DATA_MINUTE_CAP, readMarketDataQuota } from '../services/market-data';
import { isGeminiEnabled, readModelUsageSummary } from '../services/gemini/client';
import {
  MARKETAUX_DAILY_REQUEST_CAP,
  readMarketauxDailyUsage,
} from '../services/news/marketauxAdapter';
import { cacheOf, repoOf, type ApiApp } from './helpers';

export function registerSystemRoutes(app: ApiApp): void {
  app.get('/api/health', async (c) => {
    const repo = repoOf(c);
    const cache = cacheOf(c);
    const audit = await repo.auditAllowlistCompliance();
    // Provider keys live in GitHub Actions now; this endpoint only reports the
    // shared KV quota counters the batch maintains, at the default caps.
    const [geminiUsage, marketDataQuota, marketauxRequestsUsedToday] = await Promise.all([
      readModelUsageSummary(cache, [...ALLOWED_GEMINI_MODELS]),
      readMarketDataQuota(cache, DEFAULT_TWELVE_DATA_DAILY_CAP, DEFAULT_TWELVE_DATA_MINUTE_CAP),
      readMarketauxDailyUsage(cache),
    ]);
    const geminiEnabled = isGeminiEnabled(c.env);
    const geminiMode = !geminiEnabled
      ? 'disabled'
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
    const repo = repoOf(c);
    const cache = cacheOf(c);
    const [etfs, rows, briefing, news, filings, fx] = await Promise.all([
      repo.getAnchorEtfs(),
      repo.getScreenerRows({ currency: 'USD', sortBy: 'marketCapUsdBillions', sortDir: 'desc' }),
      repo.getGlobalBriefing(),
      repo.getNewsClusters({ limit: 24 }),
      repo.getFilings(undefined, 6),
      fetchEcbFxRates(cache),
    ]);

    return c.json({
      etfs,
      exchangeSessions: getAllExchangeSessionStatuses(),
      briefing,
      treemapSecurities: rows,
      catalystWire: news,
      recentFilings: filings,
      fx,
      compliance: {
        disclaimer: PUBLISHER_EXCLUSION_DISCLAIMER,
        universeNotice: UNIVERSE_ATTRIBUTION_NOTICE,
      },
    });
  });
}
