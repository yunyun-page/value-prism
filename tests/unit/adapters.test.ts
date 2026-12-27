import { describe, expect, it, vi } from 'vitest';
import {
  ANCHOR_ETF_CSV_SOURCES,
  classifyValueStyleTags,
  detectRebalancingDiffs,
  fetchEtfHoldingsCsv,
  parseAndFilterEtfHoldingsCsv,
} from '@/worker/services/universe/etfHoldingsIngestor';
import {
  normalizeNportIssuerName,
  parseSecNportXml,
} from '@/worker/services/universe/secNportAdapter';
import { resolveOpenFigiBatch } from '@/worker/services/universe/openFigiResolver';
import { buildFrankfurterEcbUrl, fetchEcbFxRates } from '@/worker/services/fx/frankfurter';
import {
  EodhdAdapter,
  isExchangePlanRestricted,
  loadRestrictedExchanges,
  markExchangePlanRestricted,
  MockMarketDataAdapter,
  readMarketDataQuota,
  TwelveDataAdapter,
} from '@/worker/services/market-data';
import { InMemoryCacheStore } from '@/worker/lib/cache';
import {
  fetchMarketauxNews,
  marketauxDailyCounterKey,
  MARKETAUX_DAILY_REQUEST_CAP,
  MARKETAUX_INTER_REQUEST_DELAY_MS,
  MARKETAUX_RATE_LIMIT_RETRY_DELAY_MS,
} from '@/worker/services/news/marketauxAdapter';

/** No-op sleeper: keeps pacing/backoff assertions instant (records requested delays). */
function recordingSleeper(record: number[]): (ms: number) => Promise<void> {
  return async (ms: number) => {
    record.push(ms);
  };
}
import {
  detectForm4ClusterBuying,
  extractXbrlTimeSeriesByEndDate,
  fetchSecSubmissions,
  fetchUniverseSecFilings,
  SecRateLimiter,
} from '@/worker/services/filings/secEdgarAdapter';
import { filterEdinetValueFilings, mapEdinetSecCodeToXtksTicker } from '@/worker/services/filings/japanEdinetAdapter';
import { redactSecrets } from '@/worker/lib/logger';

describe('Universe, Market Data, FX, News & Official Filings Adapters', () => {
  it('filters ETF holdings CSV strictly by 23-country + 24-MIC allowlist and detects rebalancing diffs >50bps', () => {
    const prevCsv = [
      'ticker,name,isin,country_code,mic,asset_class,weight_pct,market_value_usd,shares_held',
      'MU,Micron Technology,US5951121038,US,XNAS,EQUITY,11.40,1000000,10000',
      'BABA,Alibaba,KYG017191142,CN,XSHG,EQUITY,2.50,200000,2000',
      'CASH,USD Cash,CASH000,US,XNYS,CASH,0.50,50000,50000',
    ].join('\n');

    const currCsv = [
      'ticker,name,isin,country_code,mic,asset_class,weight_pct,market_value_usd,shares_held',
      'MU,Micron Technology,US5951121038,US,XNAS,EQUITY,13.56,1200000,12000',
      '7203,Toyota Motor,JP3633400001,JP,XTKS,EQUITY,1.78,180000,9000',
    ].join('\n');

    const prev = parseAndFilterEtfHoldingsCsv('IWVL', prevCsv);
    expect(prev.holdings).toHaveLength(1);
    expect(prev.audit.rejected).toBe(2);

    const curr = parseAndFilterEtfHoldingsCsv('IWVL', currCsv);
    const diffs = detectRebalancingDiffs('IWVL', prev.holdings, curr.holdings, 0.5);
    expect(diffs).toHaveLength(2);
    expect(diffs.find((d) => d.ticker === 'MU')?.changeType).toBe('WEIGHT_INCREASE');
    expect(diffs.find((d) => d.ticker === '7203')?.changeType).toBe('ADDED');

    const tags = classifyValueStyleTags(['IWVL', 'DFIV', 'EFV']);
    expect(tags).toContain('sector_relative_value');
    expect(tags).toContain('deep_absolute_value');
    expect(tags).toContain('consensus_global_value');

    // Official iShares CSV format with preamble lines, quoted numbers, Location & Exchange names
    const isharesCsv = [
      'iShares Edge MSCI World Value Factor UCITS ETF',
      'Fund Holdings as of,"04-Dec-2026"',
      'Ticker,Name,Sector,Asset Class,Market Value,Weight (%),Quantity,Price,Location,Exchange,Currency,ISIN',
      'MU,"MICRON TECHNOLOGY INC",Information Technology,Equity,"891,200,000.00",13.56,"8,142,000",109.45,"United States","NASDAQ",USD,US5951121038',
      '7203,"TOYOTA MOTOR CORP",Consumer Discretionary,Equity,"117,000,000.00",1.78,"6,200,000",2845,"Japan","Tokyo Stock Exchange",JPY,JP3633400001',
      '005930,"SAMSUNG ELECTRONICS",Information Technology,Equity,"50,000,000.00",0.75,"1,000,000",50,"South Korea","Korea Exchange",KRW,KR7005930003',
      'USD,"USD CASH",Cash and/or Derivatives,Cash,"10,000,000.00",0.15,"10,000,000",1,"United States","New York Stock Exchange Inc.",USD,-',
    ].join('\n');

    const parsedIshares = parseAndFilterEtfHoldingsCsv('IWVL', isharesCsv);
    expect(parsedIshares.holdings).toHaveLength(2);
    expect(parsedIshares.holdings[0].countryCode).toBe('US');
    expect(parsedIshares.holdings[0].mic).toBe('XNAS');
    expect(parsedIshares.holdings[1].countryCode).toBe('JP');
    expect(parsedIshares.holdings[1].mic).toBe('XTKS');
    expect(parsedIshares.audit.rejected).toBe(2);
  });

  it('batches OpenFIGI jobs up to 100/request and separates shareClassFigi from venueFigi', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify([
          { data: [{ figi: 'BBG000B9XRY4', compositeFIGI: 'BBG000B9XRY4', shareClassFIGI: 'BBG001S5V8V9', ticker: 'SHEL', name: 'Shell plc' }] },
        ]),
        { status: 200 },
      ),
    );

    const { entities, batchesSent } = await resolveOpenFigiBatch(
      [{ idType: 'ID_ISIN', idValue: 'GB00BP6MXD84', micCode: 'XLON' }],
      { fetchImpl: fetchMock as unknown as typeof fetch },
    );
    expect(batchesSent).toBe(1);
    expect(entities[0].shareClassFigi).toBe('BBG001S5V8V9');
    expect(entities[0].venueFigi).toBe('BBG000B9XRY4');
  });

  it('pins providers=ecb on Frankfurter API v2 and caches FX snapshot', async () => {
    const url = buildFrankfurterEcbUrl('USD');
    expect(url).toContain('https://api.frankfurter.dev/v2/rates');
    expect(url).toContain('providers=ecb');

    const cache = new InMemoryCacheStore();
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify([{ base: 'USD', quote: 'EUR', rate: 0.94, date: '2026-12-04' }]), { status: 200 }),
    );
    const snap = await fetchEcbFxRates(cache, fetchMock as unknown as typeof fetch);
    expect(snap.provider).toBe('ecb');
    expect(snap.rates.EUR).toBe(0.94);
  });

  it('falls back to seeded ECB rates with a structured warning when Frankfurter fails', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const cache = new InMemoryCacheStore();
      const failingFetch = vi.fn().mockRejectedValue(new Error('network down'));
      const snap = await fetchEcbFxRates(cache, failingFetch as unknown as typeof fetch);
      expect(snap.asOfDate).toBe('2026-12-04');
      expect(snap.rates.EUR).toBeGreaterThan(0);
      expect(warnSpy).toHaveBeenCalledTimes(1);
      expect(JSON.parse(warnSpy.mock.calls[0][0] as string)).toMatchObject({
        level: 'warn',
        event: 'fx.frankfurter.fallback_to_seed',
        meta: { reason: 'network down' },
      });
    } finally {
      warnSpy.mockRestore();
    }
  });

  it('blocks EODHD in production without enterprise flag and caches quotes in MockMarketDataAdapter', async () => {
    expect(() => new EodhdAdapter('demo-key', 'production', false)).toThrow(/Enterprise/);
    const cache = new InMemoryCacheStore();
    const mock = new MockMarketDataAdapter(cache);
    const quote = await mock.getQuote('XLON', 'SHEL', true);
    expect(quote?.currency).toBe('GBX');
    expect(await cache.get('quote:XLON:SHEL')).toBeTruthy();
  });

  it('enforces SEC EDGAR <= 8 req/s rate limit, User-Agent header, end-date XBRL ordering, and Form 4 cluster buying', async () => {
    let now = 1000;
    const limiter = new SecRateLimiter(8, () => now);
    for (let i = 0; i < 8; i += 1) expect(limiter.tryAcquire()).toBe(true);
    expect(limiter.tryAcquire()).toBe(false);
    await limiter.acquire(async (ms) => { now += ms; });
    now += 1000;
    expect(limiter.tryAcquire()).toBe(true);

    await expect(fetchSecSubmissions('1467858', 'invalid-ua', limiter)).rejects.toThrow(/User-Agent/);

    const series = extractXbrlTimeSeriesByEndDate([
      { end: '2025-12-31', fy: 2025, val: 200 },
      { end: '2024-12-31', fy: 2025, val: 150 },
    ]);
    expect(series.map((s) => s.endDate)).toEqual(['2024-12-31', '2025-12-31']);

    const cluster = detectForm4ClusterBuying([
      { executiveName: 'Alice CEO', transactionCode: 'P', shares: 5000, pricePerShare: 50, transactionDate: '2026-11-15' },
      { executiveName: 'Bob CFO', transactionCode: 'P', shares: 3000, pricePerShare: 51, transactionDate: '2026-11-20' },
      { executiveName: 'Carol EVP', transactionCode: 'P', shares: 2000, pricePerShare: 52, transactionDate: '2026-12-01' },
    ]);
    expect(cluster.detected).toBe(true);
    expect(cluster.distinctExecutives).toHaveLength(3);
  });

  it('maps Japan EDINET 5-digit secCode 72030 -> 7203 and filters priority catalyst doc codes', () => {
    expect(mapEdinetSecCodeToXtksTicker('72030')).toBe('7203');
    const filtered = filterEdinetValueFilings(
      [
        { docID: 'S100A', secCode: '72030', filerName: 'Toyota', docTypeCode: '220', docDescription: 'Buyback', submitDateTime: '2026-12-05 09:00' },
        { docID: 'S100B', secCode: '72030', filerName: 'Toyota', docTypeCode: '999', docDescription: 'Noise', submitDateTime: '2026-12-05 09:00' },
        { docID: 'S100C', secCode: '99990', filerName: 'Outside', docTypeCode: '220', docDescription: 'Not in universe', submitDateTime: '2026-12-05 09:00' },
      ],
      new Set(['7203']),
    );
    expect(filtered).toHaveLength(1);
    expect(filtered[0].xtksTicker).toBe('7203');
    expect(filtered[0].docCode).toBe('220');
  });

  it('enforces EU DSM Art. 15 snippet truncation in Marketaux adapter and redacts secrets in logs', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          data: [
            {
              uuid: 'u1',
              title: 'Shell buyback',
              snippet: 'X'.repeat(350),
              url: 'https://example.com/shell',
              source: 'example.com',
              language: 'en',
              published_at: '2026-12-05T00:00:00Z',
              entities: [{ symbol: 'SHEL' }],
            },
          ],
        }),
        { status: 200 },
      ),
    );
    const items = await fetchMarketauxNews('test-key', ['SHEL'], fetchMock as unknown as typeof fetch);
    expect(items[0].shortSnippet.length).toBeLessThanOrEqual(240);

    const redacted = redactSecrets({ apiKey: 'secret123', nested: { authorization: 'Bearer abc.def' } }) as Record<string, unknown>;
    expect(redacted.apiKey).toBe('[REDACTED]');
    expect((redacted.nested as Record<string, unknown>).authorization).toBe('[REDACTED]');
  });

  it('chunks symbols into per-request groups with limit=3 and published_after window (free plan)', async () => {
    const seenUrls: string[] = [];
    const fetchMock = vi.fn(async (url: string) => {
      seenUrls.push(String(url));
      const symbols = new URL(String(url)).searchParams.get('symbols') ?? '';
      return new Response(
        JSON.stringify({
          data: [
            {
              uuid: `u-${symbols}`,
              title: `News ${symbols}`,
              snippet: 'snippet',
              url: 'https://example.com/n',
              source: 'example.com',
              language: 'en',
              published_at: '2026-12-05T00:00:00Z',
              entities: [{ symbol: symbols.split(',')[0] }],
            },
          ],
        }),
        { status: 200 },
      );
    });

    const sleeps: number[] = [];
    const items = await fetchMarketauxNews(
      'test-key',
      ['SHEL', 'MU', 'JPM', 'TTE', '7203', '8306', 'SAP'],
      fetchMock as unknown as typeof fetch,
      { sleep: recordingSleeper(sleeps) },
    );
    // 7 symbols / 3 per request = 3 requests, each capped at 3 articles.
    expect(fetchMock).toHaveBeenCalledTimes(3);
    // Inter-request spacing applies between chunks (2 gaps for 3 chunks).
    expect(sleeps).toEqual([MARKETAUX_INTER_REQUEST_DELAY_MS, MARKETAUX_INTER_REQUEST_DELAY_MS]);
    expect(items).toHaveLength(3);
    for (const url of seenUrls) {
      const params = new URL(url).searchParams;
      expect(params.get('limit')).toBe('3');
      expect(params.get('published_after')).toBeTruthy();
      expect((params.get('symbols') ?? '').split(',').length).toBeLessThanOrEqual(3);
    }
  });

  it('stops at the 25/day Marketaux budget using the KV attempt counter', async () => {
    const cache = new InMemoryCacheStore();
    await cache.put(marketauxDailyCounterKey(), String(MARKETAUX_DAILY_REQUEST_CAP - 1));

    const fetchMock = vi.fn(async (url: string) => {
      const symbols = new URL(String(url)).searchParams.get('symbols') ?? '';
      return new Response(
        JSON.stringify({
          data: [
            {
              uuid: `u-${symbols}`,
              title: 'News',
              snippet: 'snippet',
              url: 'https://example.com/n',
              source: 'example.com',
              language: 'en',
              published_at: '2026-12-05T00:00:00Z',
              entities: [{ symbol: symbols.split(',')[0] }],
            },
          ],
        }),
        { status: 200 },
      );
    });

    const items = await fetchMarketauxNews(
      'test-key',
      ['SHEL', 'MU', 'JPM', 'TTE', '7203', '8306'],
      fetchMock as unknown as typeof fetch,
      { cache, sleep: recordingSleeper([]) },
    );
    // Only 1 of the 25 daily requests remained: a single chunk is fetched.
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(items).toHaveLength(1);
    expect(await cache.get(marketauxDailyCounterKey())).toBe(String(MARKETAUX_DAILY_REQUEST_CAP));
  });

  it('retries a chunk once after an upstream 429 instead of dropping it', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('rate limited', { status: 429 }))
      .mockResolvedValue(
        new Response(
          JSON.stringify({
            data: [
              {
                uuid: 'u-retry',
                title: 'Shell buyback',
                snippet: 'snippet',
                url: 'https://example.com/n',
                source: 'example.com',
                language: 'en',
                published_at: '2026-12-05T00:00:00Z',
                entities: [{ symbol: 'SHEL' }],
              },
            ],
          }),
          { status: 200 },
        ),
      );

    const sleeps: number[] = [];
    const items = await fetchMarketauxNews('test-key', ['SHEL'], fetchMock as unknown as typeof fetch, {
      sleep: recordingSleeper(sleeps),
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    // Backoff waited exactly the rate-limit retry delay before the single retry.
    expect(sleeps).toEqual([MARKETAUX_RATE_LIMIT_RETRY_DELAY_MS]);
    expect(items).toHaveLength(1);
    expect(items[0].externalId).toBe('u-retry');
  });

  it('fails loudly on a persistent Marketaux 429 instead of reporting no news', async () => {
    const fetchMock = vi.fn(async () => new Response('rate limited', { status: 429 }));
    await expect(
      fetchMarketauxNews('test-key', ['SHEL'], fetchMock as unknown as typeof fetch, {
        sleep: recordingSleeper([]),
      }),
    ).rejects.toThrow(/429/);
    // One attempt + one retry, then the run stops.
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('falls back to one unfiltered request when symbol chunks return nothing', async () => {
    const seenUrls: string[] = [];
    const fetchMock = vi.fn(async (url: string) => {
      seenUrls.push(String(url));
      const params = new URL(String(url)).searchParams;
      const isFallback = params.get('symbols') === null;
      return new Response(
        JSON.stringify({
          data: isFallback
            ? [
                {
                  uuid: 'u-fallback',
                  title: 'Shell buyback',
                  snippet: 'snippet',
                  url: 'https://example.com/n',
                  source: 'example.com',
                  language: 'en',
                  published_at: '2026-12-05T00:00:00Z',
                  entities: [{ symbol: 'SHEL' }],
                },
              ]
            : [],
        }),
        { status: 200 },
      );
    });

    const items = await fetchMarketauxNews('test-key', ['SHEL', 'MU'], fetchMock as unknown as typeof fetch, {
      sleep: recordingSleeper([]),
    });
    expect(items).toHaveLength(1);
    expect(items[0].externalId).toBe('u-fallback');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    // Symbol requests filter entities upstream; the fallback request does not.
    expect(new URL(seenUrls[0]).searchParams.get('filter_entities')).toBe('true');
    expect(new URL(seenUrls[1]).searchParams.get('symbols')).toBeNull();
  });

  it('registers all 7 anchor ETF sources, parses TwelveData /time_series bars, and fetches SEC filings', async () => {
    expect(Object.keys(ANCHOR_ETF_CSV_SOURCES)).toHaveLength(7);

    const tdFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          values: [
            { datetime: '2026-12-04', open: '108.0', high: '110.5', low: '107.5', close: '109.45', volume: '9000000' },
            { datetime: '2026-12-03', open: '106.0', high: '108.5', low: '105.5', close: '108.00', volume: '8500000' },
          ],
        }),
        { status: 200 },
      ),
    );
    const td = new TwelveDataAdapter('td-key', undefined, tdFetch as unknown as typeof fetch);
    const bars = await td.getDailyBars('lst-mu-xnas', 2);
    expect(tdFetch).toHaveBeenCalledTimes(1);
    expect(bars).toHaveLength(2);
    expect(bars[1].timestampSec).toBeGreaterThan(bars[0].timestampSec);

    const secFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          filings: {
            recent: {
              accessionNumber: ['0001-26-0001'],
              form: ['8-K'],
              filingDate: ['2026-12-04'],
              primaryDocDescription: ['HBM Supply Update'],
            },
          },
        }),
        { status: 200 },
      ),
    );
    const filings = await fetchUniverseSecFilings(
      'ValuePrism/1.0 (test@valueprism.app)',
      ['MU'],
      new SecRateLimiter(8),
      secFetch as unknown as typeof fetch,
    );
    expect(filings).toHaveLength(1);
    expect(filings[0].form).toBe('8-K');
    // Track B5: filing links deep-link to the EDGAR filing index (CIK/accession path).
    expect(filings[0].sourceUrl).toBe(
      'https://www.sec.gov/Archives/edgar/data/723125/0001260001/0001-26-0001-index.htm',
    );
  });

  it('enforces Twelve Data minute/daily credit circuit breaker and auto-skips plan-restricted non-US MICs', async () => {
    const cache = new InMemoryCacheStore();
    const tdFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('mic_code=XTKS')) {
        return new Response(
          JSON.stringify({ status: 'error', code: 403, message: 'XTKS is available on Grow/Pro plan only' }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          status: 'ok',
          meta: { currency: 'USD', symbol: 'VTV' },
          values: [
            { datetime: '2026-12-04', open: '170.0', high: '172.0', low: '169.5', close: '171.70', volume: '2500000' },
            { datetime: '2026-12-03', open: '169.0', high: '170.5', low: '168.5', close: '170.00', volume: '2100000' },
          ],
        }),
        { status: 200 },
      );
    });

    // Cap at 2 credits per minute
    const td = new TwelveDataAdapter('td-key', cache, tdFetch as unknown as typeof fetch, 700, 2);

    // 1st credit: US ETF succeeds with derived 1D % change (+1.00%) and 2 bars
    const res1 = await td.fetchDailySeriesAndQuote({ symbol: 'VTV', mic: 'ARCX', listingId: 'etf-vtv', outputsize: 5 });
    expect(res1).not.toBeNull();
    expect(res1?.price).toBe(171.7);
    expect(res1?.dayChangePct).toBe(1);
    expect(res1?.bars).toHaveLength(2);

    // 2nd credit: XTKS returns plan-restricted error and gets marked restricted in KV
    const res2 = await td.fetchDailySeriesAndQuote({ symbol: '7203', mic: 'XTKS', listingId: 'lst-7203', outputsize: 5 });
    expect(res2?.planRestricted).toBe(true);

    // Retry XTKS: skipped immediately without hitting HTTP or consuming credit
    const res2Retry = await td.fetchDailySeriesAndQuote({ symbol: '7203', mic: 'XTKS', listingId: 'lst-7203', outputsize: 5 });
    expect(res2Retry?.planRestricted).toBe(true);
    expect(tdFetch).toHaveBeenCalledTimes(2);

    // 3rd credit attempt: blocked by minuteCap=2 circuit breaker (no HTTP call)
    const res3 = await td.fetchDailySeriesAndQuote({ symbol: 'MU', mic: 'XNAS', listingId: 'lst-mu', outputsize: 5 });
    expect(res3).toBeNull();
    expect(tdFetch).toHaveBeenCalledTimes(2);

    const quota = await readMarketDataQuota(cache, 700, 2);
    expect(quota.dailyUsed).toBe(2);
    expect(quota.minuteUsed).toBe(2);
    expect(quota.restrictedExchanges).toContain('XTKS');
  });

  it('classifies Twelve Data HTTP 404s: invalid symbol => fetchFailed (continue), Grow-plan message => planRestricted, 429 => null (stop)', async () => {
    const cache = new InMemoryCacheStore();
    const tdFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('symbol=IWVL')) {
        return new Response(
          JSON.stringify({
            status: 'error',
            code: 404,
            message: '**symbol** or **figi** parameter is missing or invalid.',
          }),
          { status: 404 },
        );
      }
      if (url.includes('symbol=SHEL')) {
        return new Response(
          JSON.stringify({
            status: 'error',
            code: 404,
            message: 'This symbol is available starting with the Grow or Venture plan.',
          }),
          { status: 404 },
        );
      }
      return new Response(
        JSON.stringify({ status: 'error', code: 429, message: 'API rate limit exceeded' }),
        { status: 429 },
      );
    });
    const td = new TwelveDataAdapter('td-key', cache, tdFetch as unknown as typeof fetch, 700, 7);

    // Invalid symbol (404 body previously discarded by the !res.ok early return):
    // per-symbol failure, not quota-null and not an exchange-wide restriction.
    const invalid = await td.fetchDailySeriesAndQuote({ symbol: 'IWVL', mic: 'XLON', listingId: 'etf-iwvl', outputsize: 5 });
    expect(invalid).not.toBeNull();
    expect(invalid?.fetchFailed).toBe(true);
    expect(invalid?.planRestricted).toBeUndefined();
    expect((await readMarketDataQuota(cache, 700, 7)).restrictedExchanges).not.toContain('XLON');

    // Plan-gated symbol reported as HTTP 404 with a Grow message must classify
    // as plan-restricted (and mark the MIC) instead of aborting the sync stage.
    const gated = await td.fetchDailySeriesAndQuote({ symbol: 'SHEL', mic: 'XLON', listingId: 'lst-shel-xlon', outputsize: 5 });
    expect(gated?.planRestricted).toBe(true);
    expect((await readMarketDataQuota(cache, 700, 7)).restrictedExchanges).toContain('XLON');

    // Genuine rate-limit exhaustion keeps the null (stop-the-chunk) semantics.
    const limited = await td.fetchDailySeriesAndQuote({ symbol: 'MU', mic: 'XNAS', listingId: 'lst-mu-xnas', outputsize: 5 });
    expect(limited).toBeNull();
  });

  it('preloads twelvedata:restricted_list once, memoizes restriction checks, and shares mid-run updates with TwelveDataAdapter', async () => {
    expect((await loadRestrictedExchanges(undefined)).size).toBe(0);

    const cache = new InMemoryCacheStore();
    expect((await loadRestrictedExchanges(cache)).size).toBe(0);

    // Invalid JSON defaults cleanly to an empty set
    await cache.put('twelvedata:restricted_list', '{not-valid-json');
    expect((await loadRestrictedExchanges(cache)).size).toBe(0);

    // Valid list is normalized to uppercase
    await cache.put('twelvedata:restricted_list', JSON.stringify(['xlon', ' xtks ']));
    const getSpy = vi.spyOn(cache, 'get');

    const preloaded = await loadRestrictedExchanges(cache);
    expect(Array.from(preloaded).sort()).toEqual(['XLON', 'XTKS']);
    expect(getSpy).toHaveBeenCalledTimes(1);
    expect(getSpy).toHaveBeenCalledWith('twelvedata:restricted_list');

    // In-memory checks issue zero additional KV GETs
    getSpy.mockClear();
    expect(await isExchangePlanRestricted(cache, 'xlon', preloaded)).toBe(true);
    expect(await isExchangePlanRestricted(cache, 'xetr', preloaded)).toBe(false);
    expect(await isExchangePlanRestricted(cache, 'xnys', preloaded)).toBe(false);
    expect(getSpy).not.toHaveBeenCalled();

    const tdFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('mic_code=XETR')) {
        return new Response(
          JSON.stringify({ status: 'error', code: 403, message: 'XETR requires Grow plan' }),
          { status: 403 },
        );
      }
      return new Response(
        JSON.stringify({
          status: 'ok',
          meta: { currency: 'EUR' },
          values: [
            { datetime: '2026-12-04', open: '50.0', high: '51.0', low: '49.5', close: '50.5', volume: '100000' },
          ],
        }),
        { status: 200 },
      );
    });

    const td = new TwelveDataAdapter('td-key', cache, tdFetch as unknown as typeof fetch, 700, 10, preloaded);

    // Preloaded restricted MIC skips in memory with 0 HTTP calls and 0 restriction KV GETs
    const xlonRes = await td.fetchDailySeriesAndQuote({ symbol: 'SHEL', mic: 'XLON', listingId: 'lst-shel-xlon', outputsize: 5 });
    expect(xlonRes?.planRestricted).toBe(true);
    expect(tdFetch).not.toHaveBeenCalled();
    expect(getSpy).not.toHaveBeenCalled();

    // Mid-run 403 on XETR updates both KV and the shared in-memory Set without extra restriction KV GETs
    const xetrRes1 = await td.fetchDailySeriesAndQuote({ symbol: 'ALV', mic: 'XETR', listingId: 'lst-alv-xetr', outputsize: 5 });
    expect(xetrRes1?.planRestricted).toBe(true);
    expect(preloaded.has('XETR')).toBe(true);
    expect(tdFetch).toHaveBeenCalledTimes(1);

    const restrictionGetsAfterFirst = getSpy.mock.calls.filter(([k]) => String(k).startsWith('twelvedata:restricted'));
    expect(restrictionGetsAfterFirst).toHaveLength(0);

    // Subsequent XETR call skips immediately in memory with 0 additional HTTP calls and 0 restriction KV GETs
    const xetrRes2 = await td.fetchDailySeriesAndQuote({ symbol: 'SAP', mic: 'XETR', listingId: 'lst-sap-xetr', outputsize: 5 });
    expect(xetrRes2?.planRestricted).toBe(true);
    expect(tdFetch).toHaveBeenCalledTimes(1);

    // Direct markExchangePlanRestricted with preloaded set updates both set and KV
    await markExchangePlanRestricted(cache, 'xpar', preloaded);
    expect(preloaded.has('XPAR')).toBe(true);
    expect(JSON.parse((await cache.get('twelvedata:restricted_list')) ?? '[]')).toEqual(['XETR', 'XLON', 'XPAR', 'XTKS']);
  });

  it('rejects HTML interstitial/WAF responses in fetchEtfHoldingsCsv instead of treating them as CSV', async () => {
    const htmlFetch = vi.fn().mockResolvedValue(
      new Response('<!DOCTYPE html><html><head><title>iShares</title></head></html>', {
        status: 200,
        headers: { 'Content-Type': 'text/csv;charset=UTF-8' },
      }),
    );
    await expect(
      fetchEtfHoldingsCsv('https://www.ishares.com/example.csv', htmlFetch as unknown as typeof fetch, 15_000),
    ).rejects.toThrow(/HTML/i);
  });

  it('parses SEC Form N-PORT XML for developed equities, rejects non-allowlisted countries & non-equity assets', () => {
    const sampleXml = `
      <edgarSubmission>
        <formData>
          <genInfo><repPdDate>2026-09-30</repPdDate></genInfo>
          <invstOrSecs>
            <invstOrSec>
              <name>JPMorgan Chase &amp; Co</name>
              <cusip>46625H100</cusip>
              <identifiers><isin value="US46625H1005"/></identifiers>
              <balance>1200000.0</balance>
              <curCd>USD</curCd>
              <valUSD>285000000.0</valUSD>
              <pctVal>3.42</pctVal>
              <assetCat>EC</assetCat>
              <invCountry>US</invCountry>
            </invstOrSec>
            <invstOrSec>
              <name>Alibaba Group Holding</name>
              <identifiers><isin value="KYG017191142"/></identifiers>
              <balance>500000</balance>
              <curCd>HKD</curCd>
              <valUSD>5000000</valUSD>
              <pctVal>0.50</pctVal>
              <assetCat>EC</assetCat>
              <invCountry>CN</invCountry>
            </invstOrSec>
            <invstOrSec>
              <name>US Treasury Bill</name>
              <balance>1000000</balance>
              <curCd>USD</curCd>
              <valUSD>1000000</valUSD>
              <pctVal>0.15</pctVal>
              <assetCat>STIV</assetCat>
              <invCountry>US</invCountry>
            </invstOrSec>
          </invstOrSecs>
        </formData>
      </edgarSubmission>
    `;

    const parsed = parseSecNportXml('VTV', sampleXml, { fileDate: '2026-11-27', accessionNumber: '0001-26-0001' });
    expect(parsed.repPdDate).toBe('2026-09-30');
    expect(parsed.holdings).toHaveLength(1);
    expect(parsed.allowlistRejected).toBe(1);
    expect(parsed.holdings[0].isin).toBe('US46625H1005');
    expect(parsed.holdings[0].weightPct).toBeCloseTo(3.42, 2);
    expect(normalizeNportIssuerName('TOYOTA MOTOR CORP')).toBe(
      normalizeNportIssuerName('Toyota Motor Corporation'),
    );
  });
});
