import { SEED_AS_OF_DATE, SEED_ECB_RATE_MAP } from '@/worker/db/fxFallback';
import type { CacheStore } from '@/worker/lib/cache';
import { logStructured } from '@/worker/lib/logger';

export const FRANKFURTER_ECB_QUOTES = [
  'EUR', 'GBP', 'JPY', 'CAD', 'AUD', 'CHF', 'SEK', 'DKK', 'NOK', 'SGD', 'HKD', 'NZD', 'ILS',
] as const;

export function buildFrankfurterEcbUrl(base = 'USD'): string {
  const quotes = FRANKFURTER_ECB_QUOTES.join(',');
  return `https://api.frankfurter.dev/v2/rates?base=${encodeURIComponent(base)}&quotes=${quotes}&providers=ecb`;
}

export interface FxRatesSnapshot {
  baseCurrency: string;
  provider: 'ecb';
  asOfDate: string;
  rates: Record<string, number>;
}

const FX_ISOLATE_TTL_MS = 5 * 60 * 1000;
let memoizedFx: { expiresAt: number; value: FxRatesSnapshot } | null = null;

/**
 * Fetches official ECB daily reference rates via Frankfurter API v2 (?providers=ecb pinned).
 * Caches in isolate memory (5m) + Cloudflare KV (6h) and gracefully falls back to seeded ECB rates offline.
 */
export async function fetchEcbFxRates(
  cache?: CacheStore,
  fetchImpl: typeof fetch = fetch,
): Promise<FxRatesSnapshot> {
  const useDefaultFetch = fetchImpl === fetch;
  if (useDefaultFetch && memoizedFx && Date.now() < memoizedFx.expiresAt) {
    return memoizedFx.value;
  }

  const cacheKey = 'fx:ecb:USD:latest';
  if (cache) {
    const cached = await cache.get(cacheKey);
    if (cached) {
      const parsed = JSON.parse(cached) as FxRatesSnapshot;
      if (useDefaultFetch) {
        memoizedFx = { expiresAt: Date.now() + FX_ISOLATE_TTL_MS, value: parsed };
      }
      return parsed;
    }
  }

  try {
    const init: RequestInit | undefined =
      useDefaultFetch && typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
        ? { signal: AbortSignal.timeout(3000) }
        : undefined;
    const res = await fetchImpl(buildFrankfurterEcbUrl('USD'), init);
    if (!res.ok) {
      throw new Error(`Frankfurter ECB HTTP ${res.status}`);
    }
    const raw = (await res.json()) as
      | Array<{ base: string; quote: string; rate: number; date: string }>
      | { base?: string; date?: string; rates?: Record<string, number> };

    const rates: Record<string, number> = { USD: 1.0 };
    let asOfDate = SEED_AS_OF_DATE;

    if (Array.isArray(raw)) {
      for (const row of raw) {
        if (row.quote && typeof row.rate === 'number') {
          rates[row.quote.toUpperCase()] = row.rate;
          if (row.date) asOfDate = row.date;
        }
      }
    } else if (raw && raw.rates) {
      Object.assign(rates, raw.rates);
      if (raw.date) asOfDate = raw.date;
    }

    const snapshot: FxRatesSnapshot = {
      baseCurrency: 'USD',
      provider: 'ecb',
      asOfDate,
      rates: { ...SEED_ECB_RATE_MAP, ...rates },
    };

    if (cache) {
      await cache.put(cacheKey, JSON.stringify(snapshot), 21600);
    }
    if (useDefaultFetch) {
      memoizedFx = { expiresAt: Date.now() + FX_ISOLATE_TTL_MS, value: snapshot };
    }
    return snapshot;
  } catch (err) {
    logStructured('warn', 'fx.frankfurter.fallback_to_seed', {
      reason: err instanceof Error ? err.message : String(err),
      fallbackAsOfDate: SEED_AS_OF_DATE,
    });
    const fallback: FxRatesSnapshot = {
      baseCurrency: 'USD',
      provider: 'ecb',
      asOfDate: SEED_AS_OF_DATE,
      rates: { ...SEED_ECB_RATE_MAP },
    };
    if (useDefaultFetch) {
      memoizedFx = { expiresAt: Date.now() + 60_000, value: fallback };
    }
    return fallback;
  }
}
