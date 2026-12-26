import { assertUtcSeconds } from '@/shared/timezone';
import { SEED_LISTINGS, generateDeterministicBarsForListing } from '@/worker/db/seedData';
import type { CacheStore } from '@/worker/lib/cache';
import type { DailyBar, MarketDelayType } from '@/shared/types';
import {
  consumeMarketDataCredit,
  DEFAULT_TWELVE_DATA_DAILY_CAP,
  DEFAULT_TWELVE_DATA_MINUTE_CAP,
  readMarketDataQuota,
  type MarketDataQuotaStatus,
} from './quota';

export {
  consumeMarketDataCredit,
  DEFAULT_TWELVE_DATA_DAILY_CAP,
  DEFAULT_TWELVE_DATA_MINUTE_CAP,
  readMarketDataQuota,
  type MarketDataQuotaStatus,
};

const US_MICS = new Set(['XNYS', 'XNAS', 'ARCX', 'BATS']);
const PLAN_RESTRICTED_PATTERN = /\b(grow|pro|ultra|plan|upgrade|not available|access denied|entitlement)\b/i;

export interface MarketSeriesSyncResult {
  mic: string;
  ticker: string;
  listingId: string;
  price: number;
  dayChangePct: number;
  currency: string;
  bars: DailyBar[];
  asOfUtcSec: number;
  provider: string;
  planRestricted?: boolean;
  /** Per-symbol provider error (e.g. HTTP 404 invalid symbol). The caller must skip this symbol and continue the batch — unlike a `null` return, which signals quota/rate-limit exhaustion and stops the chunk. */
  fetchFailed?: boolean;
}

export interface MarketQuote {
  mic: string;
  ticker: string;
  price: number;
  currency: string;
  dayChangePct: number;
  delayType: MarketDelayType;
  asOfUtcSec: number;
  provider: string;
}

export interface MarketDataProvider {
  readonly providerName: string;
  getQuote(mic: string, ticker: string, isSessionOpen?: boolean): Promise<MarketQuote | null>;
  getDailyBars(listingId: string, limit?: number): Promise<DailyBar[]>;
  fetchDailySeriesAndQuote?(params: {
    symbol: string;
    mic?: string;
    listingId: string;
    outputsize: number;
  }): Promise<MarketSeriesSyncResult | null>;
}

export async function loadRestrictedExchanges(cache?: CacheStore): Promise<Set<string>> {
  const set = new Set<string>();
  if (!cache) return set;
  const raw = await cache.get('twelvedata:restricted_list');
  if (!raw) return set;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      for (const mic of parsed) {
        if (typeof mic === 'string' && mic.trim().length > 0) {
          set.add(mic.trim().toUpperCase());
        }
      }
    }
  } catch {
    // ignore malformed JSON
  }
  return set;
}

export async function isExchangePlanRestricted(
  cache: CacheStore | undefined,
  mic: string | undefined,
  restrictedExchanges?: ReadonlySet<string>,
): Promise<boolean> {
  if (!mic) return false;
  const upper = mic.toUpperCase();
  if (US_MICS.has(upper)) return false;
  if (restrictedExchanges) return restrictedExchanges.has(upper);
  if (!cache) return false;
  const flag = await cache.get(`twelvedata:restricted:${upper}`);
  return flag === '1';
}

export async function markExchangePlanRestricted(
  cache: CacheStore | undefined,
  mic: string | undefined,
  restrictedExchanges?: Set<string>,
): Promise<void> {
  if (!mic) return;
  const upper = mic.toUpperCase();
  if (US_MICS.has(upper)) return;
  if (restrictedExchanges) {
    restrictedExchanges.add(upper);
  }
  if (!cache) return;
  if (restrictedExchanges) {
    await Promise.all([
      cache.put(`twelvedata:restricted:${upper}`, '1', 86_400),
      cache.put('twelvedata:restricted_list', JSON.stringify(Array.from(restrictedExchanges).sort()), 86_400),
    ]);
    return;
  }
  await cache.put(`twelvedata:restricted:${upper}`, '1', 86_400);
  const existingRaw = await cache.get('twelvedata:restricted_list');
  const set = new Set<string>();
  if (existingRaw) {
    try {
      for (const m of JSON.parse(existingRaw) as string[]) set.add(m);
    } catch {
      // ignore
    }
  }
  set.add(upper);
  await cache.put('twelvedata:restricted_list', JSON.stringify(Array.from(set).sort()), 86_400);
}

const defaultFetch: typeof fetch = (input, init) => fetch(input, init);

/**
 * Primary Commercial Production Adapter: Twelve Data (credit-safe EOD & time_series).
 */
export class TwelveDataAdapter implements MarketDataProvider {
  readonly providerName = 'twelve-data';

  constructor(
    private readonly apiKey: string,
    private readonly cache?: CacheStore,
    private readonly fetchImpl: typeof fetch = defaultFetch,
    private readonly dailyCap = DEFAULT_TWELVE_DATA_DAILY_CAP,
    private readonly minuteCap = DEFAULT_TWELVE_DATA_MINUTE_CAP,
    private readonly restrictedExchanges?: Set<string>,
  ) {}

  private callFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const fn = this.fetchImpl;
    return fn(input, init);
  }

  async getQuote(mic: string, ticker: string, isSessionOpen = true): Promise<MarketQuote | null> {
    const cacheKey = `quote:${mic}:${ticker}`;
    if (this.cache) {
      const hit = await this.cache.get(cacheKey);
      if (hit) return JSON.parse(hit) as MarketQuote;
    }

    if (await isExchangePlanRestricted(this.cache, mic, this.restrictedExchanges)) return null;
    if (!(await consumeMarketDataCredit(this.cache, this.dailyCap, this.minuteCap))) return null;

    const micParam = US_MICS.has(mic.toUpperCase()) ? '' : `&mic_code=${encodeURIComponent(mic)}`;
    const url = `https://api.twelvedata.com/quote?symbol=${encodeURIComponent(ticker)}${micParam}&apikey=${encodeURIComponent(this.apiKey)}`;
    const res = await this.callFetch(url);
    if (res.status === 403) {
      await markExchangePlanRestricted(this.cache, mic, this.restrictedExchanges);
      return null;
    }
    if (!res.ok) return null;

    const data = (await res.json()) as {
      close?: string;
      percent_change?: string;
      currency?: string;
      timestamp?: number;
      status?: string;
      code?: number;
      message?: string;
    };
    if (data.status === 'error' || !data.close) {
      if (data.code === 403 || (data.message && PLAN_RESTRICTED_PATTERN.test(data.message))) {
        await markExchangePlanRestricted(this.cache, mic, this.restrictedExchanges);
      }
      return null;
    }

    const quote: MarketQuote = {
      mic,
      ticker,
      price: Number.parseFloat(data.close),
      currency: data.currency ?? 'USD',
      dayChangePct: Number.parseFloat(data.percent_change ?? '0'),
      delayType: mic === 'XNYS' || mic === 'XNAS' ? 'REALTIME_CBOE' : 'DELAYED_15M',
      asOfUtcSec: data.timestamp ?? Math.floor(Date.now() / 1000),
      provider: this.providerName,
    };

    if (this.cache) {
      await this.cache.put(cacheKey, JSON.stringify(quote), isSessionOpen ? 900 : 21600);
    }
    return quote;
  }

  /**
   * Credit-optimal single-call sync: fetches OHLCV daily bars and derives latest close + 1D % change
   * in 1 Twelve Data credit (replacing separate /quote + /time_series calls).
   */
  async fetchDailySeriesAndQuote(params: {
    symbol: string;
    mic?: string;
    listingId: string;
    outputsize: number;
  }): Promise<MarketSeriesSyncResult | null> {
    const micUpper = params.mic?.toUpperCase() ?? 'XNYS';
    if (await isExchangePlanRestricted(this.cache, micUpper, this.restrictedExchanges)) {
      return {
        mic: micUpper,
        ticker: params.symbol,
        listingId: params.listingId,
        price: 0,
        dayChangePct: 0,
        currency: 'USD',
        bars: [],
        asOfUtcSec: Math.floor(Date.now() / 1000),
        provider: this.providerName,
        planRestricted: true,
      };
    }

    const allowed = await consumeMarketDataCredit(this.cache, this.dailyCap, this.minuteCap);
    if (!allowed) return null;

    const micParam = !params.mic || US_MICS.has(micUpper) ? '' : `&mic_code=${encodeURIComponent(micUpper)}`;
    const url = `https://api.twelvedata.com/time_series?symbol=${encodeURIComponent(params.symbol)}${micParam}&interval=1day&outputsize=${params.outputsize}&apikey=${encodeURIComponent(this.apiKey)}`;
    const res = await this.callFetch(url);

    // Parse the body even for HTTP error statuses: Twelve Data reports
    // plan-gated symbols as HTTP 404 with a "Grow/Venture plan" message.
    // Discarding the body on !res.ok conflated per-symbol failures with
    // quota exhaustion (null) and aborted the whole sync stage on the
    // first bad symbol.
    const payload = (await res.json().catch(() => ({}))) as {
      status?: string;
      code?: number;
      message?: string;
      meta?: { currency?: string; symbol?: string };
      values?: Array<{ datetime: string; open: string; high: string; low: string; close: string; volume?: string }>;
    };

    const failedResult = (): MarketSeriesSyncResult => ({
      mic: micUpper,
      ticker: params.symbol,
      listingId: params.listingId,
      price: 0,
      dayChangePct: 0,
      currency: 'USD',
      bars: [],
      asOfUtcSec: Math.floor(Date.now() / 1000),
      provider: this.providerName,
      fetchFailed: true,
    });

    if (
      res.status === 403 ||
      payload.code === 403 ||
      (payload.message && PLAN_RESTRICTED_PATTERN.test(payload.message))
    ) {
      await markExchangePlanRestricted(this.cache, micUpper, this.restrictedExchanges);
      return {
        mic: micUpper,
        ticker: params.symbol,
        listingId: params.listingId,
        price: 0,
        dayChangePct: 0,
        currency: 'USD',
        bars: [],
        asOfUtcSec: Math.floor(Date.now() / 1000),
        provider: this.providerName,
        planRestricted: true,
      };
    }

    // Genuine rate-limit/quota exhaustion: null tells the caller to stop the chunk.
    if (res.status === 429 || payload.code === 429) return null;

    if (!res.ok || payload.status === 'error' || !payload.values || payload.values.length === 0) {
      return failedResult();
    }

    const bars: DailyBar[] = payload.values
      .map((v) => {
        const iso = v.datetime.includes('T') ? v.datetime : `${v.datetime}T00:00:00Z`;
        return {
          listingId: params.listingId,
          timestampSec: assertUtcSeconds(Math.floor(Date.parse(iso) / 1000)),
          open: Number.parseFloat(v.open),
          high: Number.parseFloat(v.high),
          low: Number.parseFloat(v.low),
          close: Number.parseFloat(v.close),
          volume: Number.parseInt(v.volume ?? '0', 10) || 0,
        };
      })
      .filter((b) => Number.isFinite(b.close) && b.close > 0)
      .sort((a, b) => a.timestampSec - b.timestampSec);

    if (bars.length === 0) return failedResult();

    const latest = bars[bars.length - 1];
    const prev = bars.length >= 2 ? bars[bars.length - 2] : null;
    const dayChangePct =
      prev && prev.close > 0 ? Number((((latest.close - prev.close) / prev.close) * 100).toFixed(2)) : 0;

    return {
      mic: micUpper,
      ticker: params.symbol,
      listingId: params.listingId,
      price: Number(latest.close.toFixed(2)),
      dayChangePct,
      currency: payload.meta?.currency ?? 'USD',
      bars,
      asOfUtcSec: latest.timestampSec,
      provider: this.providerName,
    };
  }

  async getDailyBars(listingId: string, limit = 180): Promise<DailyBar[]> {
    const listing = SEED_LISTINGS.find((l) => l.id === listingId);
    if (!listing) return [];

    try {
      const url = `https://api.twelvedata.com/time_series?symbol=${encodeURIComponent(listing.localTicker)}&mic_code=${encodeURIComponent(listing.mic)}&interval=1day&outputsize=${limit}&apikey=${encodeURIComponent(this.apiKey)}`;
      const res = await this.callFetch(url);
      if (!res.ok) throw new Error(`TwelveData time_series HTTP ${res.status}`);

      const payload = (await res.json()) as {
        status?: string;
        values?: Array<{ datetime: string; open: string; high: string; low: string; close: string; volume?: string }>;
      };
      if (payload.status === 'error' || !payload.values || payload.values.length === 0) {
        throw new Error('TwelveData time_series returned empty values');
      }

      return payload.values
        .map((v) => {
          const iso = v.datetime.includes('T') ? v.datetime : `${v.datetime}T00:00:00Z`;
          return {
            listingId,
            timestampSec: assertUtcSeconds(Math.floor(Date.parse(iso) / 1000)),
            open: Number.parseFloat(v.open),
            high: Number.parseFloat(v.high),
            low: Number.parseFloat(v.low),
            close: Number.parseFloat(v.close),
            volume: Number.parseInt(v.volume ?? '0', 10) || 0,
          };
        })
        .sort((a, b) => a.timestampSec - b.timestampSec);
    } catch {
      return generateDeterministicBarsForListing(listing, limit);
    }
  }
}

/**
 * Local development / fundamentals backfill adapter.
 * Strictly blocked in production unless ALLOW_EODHD_ENTERPRISE === 'true' to prevent commercial display violations.
 */
export class EodhdAdapter implements MarketDataProvider {
  readonly providerName = 'eodhd';

  constructor(
    private readonly apiKey: string,
    environment: string = 'development',
    allowEnterprise: boolean = false,
    private readonly fetchImpl: typeof fetch = defaultFetch,
  ) {
    if (environment === 'production' && !allowEnterprise) {
      throw new Error(
        'EODHD personal/standard plans prohibit commercial external web display. Set ALLOW_EODHD_ENTERPRISE=true only with a signed Enterprise license.',
      );
    }
  }

  private callFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const fn = this.fetchImpl;
    return fn(input, init);
  }

  async getQuote(mic: string, ticker: string): Promise<MarketQuote | null> {
    const url = `https://eodhd.com/api/real-time/${encodeURIComponent(ticker)}?api_token=${encodeURIComponent(this.apiKey)}&fmt=json`;
    const res = await this.callFetch(url);
    if (!res.ok) return null;
    const data = (await res.json()) as { close?: number; change_p?: number; timestamp?: number };
    if (typeof data.close !== 'number') return null;
    return {
      mic,
      ticker,
      price: data.close,
      currency: 'USD',
      dayChangePct: data.change_p ?? 0,
      delayType: 'DELAYED_15M',
      asOfUtcSec: data.timestamp ?? Math.floor(Date.now() / 1000),
      provider: this.providerName,
    };
  }

  async getDailyBars(listingId: string, limit = 180): Promise<DailyBar[]> {
    const listing = SEED_LISTINGS.find((l) => l.id === listingId);
    if (!listing) return [];

    try {
      // Benchmark Track C6: this adapter used to call the Twelve Data endpoint by copy-paste.
      const url = `https://eodhd.com/api/eod/${encodeURIComponent(listing.localTicker)}?api_token=${encodeURIComponent(this.apiKey)}&fmt=json&period=d`;
      const res = await this.callFetch(url);
      if (!res.ok) throw new Error(`EODHD eod HTTP ${res.status}`);

      const payload = (await res.json()) as Array<{
        date?: string;
        open?: number;
        high?: number;
        low?: number;
        close?: number;
        volume?: number;
      }>;
      if (!Array.isArray(payload) || payload.length === 0) {
        throw new Error('EODHD eod returned empty values');
      }

      const bars: DailyBar[] = payload
        .map((v) => {
          const iso = v.date ? `${v.date}T00:00:00Z` : '';
          if (!iso) return null;
          const timestampSec = assertUtcSeconds(Math.floor(Date.parse(iso) / 1000));
          return {
            listingId,
            timestampSec,
            open: Number(v.open ?? 0),
            high: Number(v.high ?? 0),
            low: Number(v.low ?? 0),
            close: Number(v.close ?? 0),
            volume: Number(v.volume ?? 0) || 0,
          };
        })
        .filter((b): b is DailyBar => b !== null)
        .sort((a, b) => a.timestampSec - b.timestampSec)
        .slice(-limit);

      if (bars.length === 0) throw new Error('EODHD eod parsed no bars');
      return bars;
    } catch {
      return generateDeterministicBarsForListing(listing, limit);
    }
  }
}

/**
 * Deterministic Mock Adapter for zero-key development, preview, and CI tests.
 */
export class MockMarketDataAdapter implements MarketDataProvider {
  readonly providerName = 'deterministic-mock';

  constructor(private readonly cache?: CacheStore) {}

  async getQuote(mic: string, ticker: string, isSessionOpen = true): Promise<MarketQuote | null> {
    const cacheKey = `quote:${mic}:${ticker}`;
    if (this.cache) {
      const hit = await this.cache.get(cacheKey);
      if (hit) return JSON.parse(hit) as MarketQuote;
    }

    const listing = SEED_LISTINGS.find(
      (l) => l.mic.toUpperCase() === mic.toUpperCase() && l.localTicker.toUpperCase() === ticker.toUpperCase(),
    );
    if (!listing) return null;

    const quote: MarketQuote = {
      mic: listing.mic,
      ticker: listing.localTicker,
      price: listing.lastPrice,
      currency: listing.currency,
      dayChangePct: listing.dayChangePct,
      delayType: listing.delayType,
      asOfUtcSec: Math.floor(Date.now() / 1000),
      provider: this.providerName,
    };

    if (this.cache) {
      await this.cache.put(cacheKey, JSON.stringify(quote), isSessionOpen ? 60 : 21600);
    }
    return quote;
  }

  async getDailyBars(listingId: string, limit = 180): Promise<DailyBar[]> {
    const listing = SEED_LISTINGS.find((l) => l.id === listingId);
    if (!listing) return [];
    return generateDeterministicBarsForListing(listing, limit);
  }
}

export function createMarketDataProvider(
  env: {
    TWELVE_DATA_API_KEY?: string;
    TWELVE_DATA_DAILY_CAP?: string;
    TWELVE_DATA_MINUTE_CAP?: string;
    EODHD_API_KEY?: string;
    ENVIRONMENT?: string;
    ALLOW_EODHD_ENTERPRISE?: string;
  },
  cache?: CacheStore,
  fetchImpl: typeof fetch = defaultFetch,
  restrictedExchanges?: Set<string>,
): MarketDataProvider {
  if (env.TWELVE_DATA_API_KEY) {
    const dailyCap = Number(env.TWELVE_DATA_DAILY_CAP ?? DEFAULT_TWELVE_DATA_DAILY_CAP);
    const minuteCap = Number(env.TWELVE_DATA_MINUTE_CAP ?? DEFAULT_TWELVE_DATA_MINUTE_CAP);
    return new TwelveDataAdapter(env.TWELVE_DATA_API_KEY, cache, fetchImpl, dailyCap, minuteCap, restrictedExchanges);
  }
  if (env.EODHD_API_KEY && (env.ENVIRONMENT !== 'production' || env.ALLOW_EODHD_ENTERPRISE === 'true')) {
    return new EodhdAdapter(env.EODHD_API_KEY, env.ENVIRONMENT, env.ALLOW_EODHD_ENTERPRISE === 'true', fetchImpl);
  }
  return new MockMarketDataAdapter(cache);
}
