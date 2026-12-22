import { enforceEuDsmSnippet, type SanitizedEuDsmArticle } from '@/shared/compliance';
import type { CacheStore } from '@/worker/lib/cache';

export interface MarketauxRawItem {
  uuid: string;
  title: string;
  description?: string;
  snippet?: string;
  url: string;
  source: string;
  language?: string;
  published_at: string;
  entities?: Array<{ symbol: string; exchange?: string; sentiment_score?: number }>;
}

export interface MarketauxSanitizedItem extends SanitizedEuDsmArticle {
  externalId: string;
  symbols: string[];
}

/** Free-plan limits (marketaux.com/pricing): 25 requests/day, 3 articles/request. */
export const MARKETAUX_DAILY_REQUEST_CAP = 25;
export const MARKETAUX_ARTICLES_PER_REQUEST = 3;
/** Symbols batched into one request; the plan caps returned articles, not symbols. */
export const MARKETAUX_SYMBOLS_PER_REQUEST = 3;
/**
 * Per-run request budget so one batch cannot burn the whole daily allowance.
 * Kept at 5 (not the full 20) because live model calls take ~30s each on this
 * tier: a larger sweep would exceed the sync stage's HTTP timeout before the
 * gate/triage calls for the fetched articles could finish.
 */
export const MARKETAUX_RUN_REQUEST_BUDGET = 5;
/** Spacing between chunk requests so bursts do not trip upstream rate limits. */
export const MARKETAUX_INTER_REQUEST_DELAY_MS = 1500;
/** Wait before retrying a chunk once after an upstream 429. */
export const MARKETAUX_RATE_LIMIT_RETRY_DELAY_MS = 6000;

const DAILY_COUNTER_TTL_SECONDS = 86400 * 2;
const CURSOR_TTL_SECONDS = 86400 * 7;

export function marketauxDailyCounterKey(date: Date = new Date()): string {
  return `marketaux:requests:${date.toISOString().slice(0, 10)}`;
}

const CURSOR_KEY = 'marketaux:symbol-cursor';
const FETCH_WINDOW_HOURS = 48;

export interface MarketauxFetchOptions {
  cache?: CacheStore | null;
  /** Max Marketaux requests this run may make (default 20, hard-capped by the daily 25). */
  maxRequests?: number;
  /** Window for `published_after`; defaults to the last 48h (matches cluster window). */
  publishedAfter?: Date;
  /** Injectable sleeper for inter-request spacing / 429 backoff (tests pass a no-op). */
  sleep?: (ms: number) => Promise<void>;
}

export async function readMarketauxDailyUsage(cache?: CacheStore | null): Promise<number> {
  if (!cache) return 0;
  try {
    return Number.parseInt((await cache.get(marketauxDailyCounterKey())) ?? '0', 10) || 0;
  } catch {
    return 0;
  }
}

function sanitizeItem(item: MarketauxRawItem): MarketauxSanitizedItem {
  const sanitized = enforceEuDsmSnippet({
    title: item.title,
    shortSnippet: item.snippet ?? item.description ?? '',
    canonicalUrl: item.url,
    sourceDomain: item.source,
    language: item.language ?? 'en',
    publishedAt: item.published_at,
  });
  return {
    ...sanitized,
    externalId: item.uuid,
    symbols: (item.entities ?? []).map((e) => e.symbol),
  };
}

/**
 * Polls Marketaux /v1/news/all under the free-plan budget and strictly
 * enforces EU DSM Art. 15: ONLY title, <=240 char snippet, canonical outbound
 * link, domain, language, and publishedAt are persisted.
 *
 * Budget rules: at most 3 articles per request (`limit`), at most 25 requests
 * per UTC day (KV counter incremented before each attempt), and at most
 * `options.maxRequests` in a single run. Symbols are covered in chunks via a
 * KV rotation cursor so repeated runs sweep the whole universe instead of
 * always asking for the same first symbols. A 429 stops further requests and
 * returns whatever was already collected; if nothing was collected, a
 * persistent 429 or an exhausted daily budget throws instead, so the sync
 * stage surfaces the real failure rather than a false "no news" success.
 * When every symbol chunk comes back empty, one unfiltered fallback request
 * (latest before `published_after`) still runs within the daily cap — the
 * pipeline's entity matching then keeps only universe symbols.
 */
export async function fetchMarketauxNews(
  apiKey: string,
  symbols: string[],
  fetchImpl: typeof fetch = fetch,
  options: MarketauxFetchOptions = {},
): Promise<MarketauxSanitizedItem[]> {
  const cache = options.cache ?? null;
  const maxRequests = Math.min(
    options.maxRequests ?? MARKETAUX_RUN_REQUEST_BUDGET,
    MARKETAUX_DAILY_REQUEST_CAP,
  );
  const publishedAfter = options.publishedAfter ?? new Date(Date.now() - FETCH_WINDOW_HOURS * 3_600_000);
  const publishedAfterParam = publishedAfter.toISOString().slice(0, 19);

  const uniqueSymbols = Array.from(new Set(symbols.map((s) => s.trim()).filter(Boolean)));
  if (uniqueSymbols.length === 0) return [];

  // Rotation cursor: start where the previous run stopped, wrap around once.
  let cursor = 0;
  if (cache) {
    try {
      cursor = Number.parseInt((await cache.get(CURSOR_KEY)) ?? '0', 10) || 0;
    } catch {
      cursor = 0;
    }
  }
  cursor = cursor % uniqueSymbols.length;
  const ordered = [...uniqueSymbols.slice(cursor), ...uniqueSymbols.slice(0, cursor)];
  const chunks: string[][] = [];
  for (let i = 0; i < ordered.length; i += MARKETAUX_SYMBOLS_PER_REQUEST) {
    chunks.push(ordered.slice(i, i + MARKETAUX_SYMBOLS_PER_REQUEST));
  }

  const collected = new Map<string, MarketauxSanitizedItem>();
  const sleep =
    options.sleep ??
    ((ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms)));
  let requestsThisRun = 0;
  let coveredChunks = 0;
  let stopped = false;
  let stopReason: string | null = null;

  for (const [chunkIndex, chunk] of chunks.entries()) {
    if (stopped || requestsThisRun >= maxRequests) break;
    if (chunkIndex > 0) await sleep(MARKETAUX_INTER_REQUEST_DELAY_MS);

    const url =
      `https://api.marketaux.com/v1/news/all?must_have_entities=true&filter_entities=true` +
      `&symbols=${encodeURIComponent(chunk.join(','))}` +
      `&limit=${MARKETAUX_ARTICLES_PER_REQUEST}&page=1` +
      `&published_after=${encodeURIComponent(publishedAfterParam)}` +
      `&api_token=${encodeURIComponent(apiKey)}`;

    let chunkDone = false;
    for (let attempt = 0; attempt < 2 && !chunkDone && !stopped; attempt += 1) {
      if (requestsThisRun >= maxRequests) {
        stopped = true;
        break;
      }
      if (cache) {
        const usedToday = await readMarketauxDailyUsage(cache);
        if (usedToday >= MARKETAUX_DAILY_REQUEST_CAP) {
          stopped = true;
          stopReason = 'daily request budget exhausted (25/day)';
          break;
        }
        try {
          await cache.increment(marketauxDailyCounterKey(), DAILY_COUNTER_TTL_SECONDS);
        } catch {
          // Counter is best-effort under KV failures; the run budget still applies.
        }
      }
      requestsThisRun += 1;

      const res = await fetchImpl(url);
      if (res.status === 429) {
        if (attempt === 0) {
          // Transient burst limit: wait, then retry this chunk once.
          await sleep(MARKETAUX_RATE_LIMIT_RETRY_DELAY_MS);
          continue;
        }
        // Persistent rate limit: keep what we have, stop asking this run.
        stopped = true;
        stopReason = 'rate limited (HTTP 429)';
        break;
      }
      if (!res.ok) {
        if (collected.size > 0) {
          stopped = true;
          break;
        }
        throw new Error(`Marketaux API failed with HTTP ${res.status}`);
      }
      const payload = (await res.json()) as { data?: MarketauxRawItem[] };
      for (const item of payload.data ?? []) {
        if (!item?.uuid || collected.has(item.uuid)) continue;
        collected.set(item.uuid, sanitizeItem(item));
      }
      chunkDone = true;
    }
    if (chunkDone) coveredChunks += 1;
  }

  if (cache && coveredChunks > 0) {
    try {
      const nextCursor = (cursor + coveredChunks * MARKETAUX_SYMBOLS_PER_REQUEST) % uniqueSymbols.length;
      await cache.put(CURSOR_KEY, String(nextCursor), CURSOR_TTL_SECONDS);
    } catch {
      // Rotation is best-effort; a stale cursor only reshuffles coverage order.
    }
  }

  // Fallback: symbol-filtered chunks returned nothing (e.g. the upstream
  // entity filter matching no universe symbols this window). One unfiltered
  // latest-news request still runs within the daily cap; the pipeline keeps
  // only articles whose entities match the universe.
  if (collected.size === 0 && !stopReason) {
    if (requestsThisRun > 0) await sleep(MARKETAUX_INTER_REQUEST_DELAY_MS);
    let canFallback = true;
    if (cache) {
      const usedToday = await readMarketauxDailyUsage(cache);
      if (usedToday >= MARKETAUX_DAILY_REQUEST_CAP) {
        canFallback = false;
        stopReason = 'daily request budget exhausted (25/day)';
      } else {
        try {
          await cache.increment(marketauxDailyCounterKey(), DAILY_COUNTER_TTL_SECONDS);
        } catch {
          // Counter is best-effort under KV failures.
        }
      }
    }
    if (canFallback) {
      const fallbackUrl =
        `https://api.marketaux.com/v1/news/all?must_have_entities=true` +
        `&limit=${MARKETAUX_ARTICLES_PER_REQUEST}&page=1` +
        `&published_after=${encodeURIComponent(publishedAfterParam)}` +
        `&api_token=${encodeURIComponent(apiKey)}`;
      const res = await fetchImpl(fallbackUrl);
      if (res.status === 429) {
        stopReason = 'rate limited (HTTP 429)';
      } else if (!res.ok) {
        throw new Error(`Marketaux API failed with HTTP ${res.status}`);
      } else {
        const payload = (await res.json()) as { data?: MarketauxRawItem[] };
        for (const item of payload.data ?? []) {
          if (!item?.uuid || collected.has(item.uuid)) continue;
          collected.set(item.uuid, sanitizeItem(item));
        }
      }
    }
  }

  // Surface persistent upstream failures instead of masquerading as "no news".
  if (collected.size === 0 && stopReason) {
    throw new Error(`Marketaux ${stopReason}`);
  }

  return [...collected.values()];
}
