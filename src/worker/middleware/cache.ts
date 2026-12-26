import type { Context, ExecutionContext, MiddlewareHandler } from 'hono';
import type { Env } from '../env';
import { createCacheStore, InMemoryCacheStore, KvCacheStore } from '../lib/cache';
import {
  BarsParamsSchema,
  CompareParamsSchema,
  ScreenerParamsSchema,
  SearchParamsSchema,
  WireParamsSchema,
} from '../schemas';

export const HTTP_CACHE_TTL_SECONDS = 300;
export const L1_HTTP_CACHE_TTL_SECONDS = 60;
export const PUBLIC_CACHE_CONTROL = 'public, max-age=60, stale-while-revalidate=300';
export const HTTP_CACHE_KEY_PREFIX = 'http-cache:';

const ETF_DETAIL_PATH_RE = /^\/api\/etfs\/[^/]+$/;
const STOCK_DETAIL_PATH_RE = /^\/api\/stocks\/[^/]+$/;
const STOCK_BARS_PATH_RE = /^\/api\/stocks\/[^/]+\/bars$/;

const ALLOWED_QUERY_PARAMS_BY_ROUTE: Readonly<Record<string, readonly string[]>> = {
  '/api/screener': Object.keys(ScreenerParamsSchema.shape).sort(),
  '/api/wire': Object.keys(WireParamsSchema.shape).sort(),
  '/api/search': Object.keys(SearchParamsSchema.shape).sort(),
  '/api/compare': Object.keys(CompareParamsSchema.shape).sort(),
};

const BARS_ALLOWED_QUERY_PARAMS: readonly string[] = Object.keys(BarsParamsSchema.shape).sort();

const PARAMETERLESS_L2_EXACT_PATHS = new Set([
  '/api/pulse',
  '/api/anchor-etfs',
  '/api/etfs',
  '/api/etfs/overlap',
]);

type BoundedEnumParamAllowlist = Readonly<Record<string, ReadonlySet<string>>>;

const L2_ALLOWED_ENUM_PARAMS_BY_ROUTE: Readonly<Record<string, BoundedEnumParamAllowlist>> = {
  '/api/screener': {
    currency: new Set(['NATIVE', 'USD']),
    sortBy: new Set([
      'marketCapUsdBillions',
      'fwdPe',
      'pbRatio',
      'evToCfo',
      'fcfYieldPct',
      'shareholderYieldPct',
      'piotroskiFScore',
      'etfOverlapCount',
      'dayChangePct',
    ]),
    sortDir: new Set(['asc', 'desc']),
  },
  '/api/wire': {
    regime: new Set(['SEC_EDGAR', 'JP_EDINET', 'UK_RNS', 'EU_ESAP']),
    sentiment: new Set(['positive', 'negative', 'mixed', 'neutral']),
  },
  '/api/search': {},
};

const BARS_L2_ALLOWED_ENUM_PARAMS: BoundedEnumParamAllowlist = {
  range: new Set(['1M', '3M', '6M', '1Y']),
};

function getAllowedQueryParamsForPath(path: string): readonly string[] {
  const exact = ALLOWED_QUERY_PARAMS_BY_ROUTE[path];
  if (exact) return exact;
  if (STOCK_BARS_PATH_RE.test(path)) return BARS_ALLOWED_QUERY_PARAMS;
  return [];
}

function normalizeCachePath(path: string): string {
  if (path !== '/api/etfs/overlap' && ETF_DETAIL_PATH_RE.test(path)) {
    const segment = path.slice('/api/etfs/'.length);
    try {
      const normalized = decodeURIComponent(segment).trim().toUpperCase();
      if (normalized.length > 0) {
        return `/api/etfs/${encodeURIComponent(normalized)}`;
      }
    } catch {
      // Malformed percent-encoding falls back to raw uppercasing.
    }
    return `/api/etfs/${segment.toUpperCase()}`;
  }
  return path;
}

/**
 * Builds a canonical cache key for an eligible public read path by normalizing
 * case-insensitive path parameters and keeping only schema-defined query
 * parameters for that route, sorted alphabetically and trimmed.
 * Routes that accept no query parameters drop the entire query string.
 */
export function buildCanonicalCacheKey(path: string, url: URL): string {
  const normalizedPath = normalizeCachePath(path);
  const allowedParams = getAllowedQueryParamsForPath(normalizedPath);
  if (allowedParams.length === 0) {
    return `${HTTP_CACHE_KEY_PREFIX}${normalizedPath}`;
  }

  const canonical = new URLSearchParams();
  for (const key of allowedParams) {
    if (!url.searchParams.has(key)) continue;
    const trimmed = (url.searchParams.get(key) ?? '').trim();
    if (trimmed.length > 0) {
      canonical.set(key, trimmed);
    }
  }
  const query = canonical.toString();
  return query ? `${HTTP_CACHE_KEY_PREFIX}${normalizedPath}?${query}` : `${HTTP_CACHE_KEY_PREFIX}${normalizedPath}`;
}

/**
 * Explicit L2 Cloudflare KV allowlist: only parameterless public routes and
 * query routes whose present schema parameters belong to small finite enum sets
 * may read/write L2 KV. All other routes and high-cardinality/free-form queries
 * bypass L2 (served via bounded isolate-local L1 LRU only) to protect KV write quota.
 */
export function shouldBypassL2Cache(path: string, url: URL): boolean {
  if (
    PARAMETERLESS_L2_EXACT_PATHS.has(path) ||
    ETF_DETAIL_PATH_RE.test(path) ||
    STOCK_DETAIL_PATH_RE.test(path)
  ) {
    return false;
  }

  const l2EnumParams = STOCK_BARS_PATH_RE.test(path)
    ? BARS_L2_ALLOWED_ENUM_PARAMS
    : L2_ALLOWED_ENUM_PARAMS_BY_ROUTE[path];
  if (!l2EnumParams) {
    return true;
  }

  const schemaParams = getAllowedQueryParamsForPath(path);
  for (const key of schemaParams) {
    if (!url.searchParams.has(key)) continue;
    const values = url.searchParams
      .getAll(key)
      .map((value) => value.trim())
      .filter((value) => value.length > 0);
    if (values.length === 0) continue;

    const allowedValues = l2EnumParams[key];
    if (!allowedValues || values.length > 1 || !allowedValues.has(values[0])) {
      return true;
    }
  }

  return false;
}

/**
 * Purges both HTTP-cache tiers after a batch mutation. Batches now run in
 * GitHub Actions (scripts/run-sync-direct.ts calls this against KV directly);
 * clearing only the isolate-local L1 left KV-tier (`http-cache:*`) responses
 * serving stale data for up to their 300s TTL; unrelated KV keys are preserved.
 */
export async function invalidateHttpCaches(
  l1HttpCache: InMemoryCacheStore,
  kv?: KVNamespace,
): Promise<void> {
  l1HttpCache.clear();
  if (!kv) return;
  try {
    await new KvCacheStore(kv).deleteByPrefix(HTTP_CACHE_KEY_PREFIX);
  } catch {
    // Best-effort: the KV entries expire on their own TTL if deletion fails.
  }
}

/**
 * Public, user-independent read paths eligible for multi-tier HTTP response caching.
 * Deliberately excludes: /api/health (live audit), /api/screener?watchlistOnly=true (per-user),
 * /api/auth/* and /api/watchlist* (per-user), /api/sync/*, and all mutations.
 */
export function isCacheableReadPath(path: string, url: URL): boolean {
  if (
    path === '/api/pulse' ||
    path === '/api/anchor-etfs' ||
    path === '/api/etfs' ||
    path === '/api/wire' ||
    path === '/api/search' ||
    path === '/api/compare'
  ) {
    return true;
  }
  if (path === '/api/screener') {
    // Fail-closed: any watchlistOnly presence (true/false/1/0/garbage, any casing) bypasses the
    // shared cache, so a personalized response can never be stored under a key another user hits.
    return !url.searchParams.has('watchlistOnly');
  }
  if (path.startsWith('/api/etfs/')) return true;
  if (path.startsWith('/api/stocks/')) return true;
  return false;
}

function getExecutionContext(c: Context<{ Bindings: Env }>): ExecutionContext | null {
  try {
    const ctx = c.executionCtx;
    return typeof ctx?.waitUntil === 'function' ? ctx : null;
  } catch {
    // Hono throws Error("This context has no ExecutionContext") when called without one (e.g. unit/integration tests).
    return null;
  }
}

/**
 * Multi-tier cache for public read endpoints:
 * L1 isolate-local memory (60s, bounded LRU) -> L2 Cloudflare KV (300s when bound) + browser/edge Cache-Control.
 * Only successful JSON GET responses are stored; errors, personalized/mutating routes, and
 * high-cardinality free-text queries (L2) are excluded.
 */
export function createHttpCacheMiddleware(l1HttpCache: InMemoryCacheStore): MiddlewareHandler<{ Bindings: Env }> {
  return async (c, next) => {
    const url = new URL(c.req.url);
    if (c.req.method !== 'GET' || !isCacheableReadPath(c.req.path, url) || c.req.header('authorization')) {
      await next();
      return;
    }
    const cacheKey = buildCanonicalCacheKey(url.pathname, url);
    const bypassL2 = shouldBypassL2Cache(url.pathname, url);

    let cached = await l1HttpCache.get(cacheKey);
    if (cached === null && !bypassL2 && c.env?.VALUE_PRISM_KV) {
      const kvCache = createCacheStore(c.env.VALUE_PRISM_KV);
      cached = await kvCache.get(cacheKey);
      if (cached !== null) {
        await l1HttpCache.put(cacheKey, cached, L1_HTTP_CACHE_TTL_SECONDS);
      }
    }

    if (cached !== null) {
      return c.body(cached, 200, {
        'Content-Type': 'application/json',
        'X-Cache': 'HIT',
        'Cache-Control': PUBLIC_CACHE_CONTROL,
      });
    }

    await next();
    if (c.res.status === 200 && (c.res.headers.get('content-type') ?? '').includes('application/json')) {
      c.res.headers.set('X-Cache', 'MISS');
      c.res.headers.set('Cache-Control', PUBLIC_CACHE_CONTROL);

      let body: string | null = null;
      try {
        body = await c.res.clone().text();
      } catch {
        // Best-effort: if cloning/reading the body fails, leave the 200 response and headers intact.
      }

      if (body !== null) {
        try {
          await l1HttpCache.put(cacheKey, body, L1_HTTP_CACHE_TTL_SECONDS);
        } catch {
          // Cache writes are best-effort; a failed L1 put must never fail the response.
        }

        if (!bypassL2 && c.env?.VALUE_PRISM_KV) {
          const kvCache = createCacheStore(c.env.VALUE_PRISM_KV);
          const executionCtx = getExecutionContext(c);
          if (executionCtx) {
            try {
              executionCtx.waitUntil(
                kvCache.put(cacheKey, body, HTTP_CACHE_TTL_SECONDS).catch(() => {
                  // Best-effort: swallow background KV write failures to avoid unhandled rejections.
                }),
              );
            } catch {
              // Best-effort: a waitUntil scheduling error must never fail the response.
            }
          } else {
            try {
              await kvCache.put(cacheKey, body, HTTP_CACHE_TTL_SECONDS);
            } catch {
              // Cache writes are best-effort; a failed KV put must never fail the response.
            }
          }
        }
      }
    }
  };
}
