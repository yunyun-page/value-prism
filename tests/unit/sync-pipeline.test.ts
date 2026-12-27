import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BatchValuePrismRepository } from '@/worker/db/batchRepository';
import { SEED_HOLDINGS, SEED_LISTINGS, SEED_SECURITIES } from '@/worker/db/seedData';
import { InMemoryCacheStore, type CacheStore } from '@/worker/lib/cache';
import {
  modelPacingIntervalMs,
  modelPacingKey,
  modelUsageKey,
  readModelUsageSummary,
  type GeminiClients,
} from '@/worker/services/gemini/client';
import type { MarketauxSanitizedItem } from '@/worker/services/news/marketauxAdapter';
import { runDailyUniverseSync } from '@/worker/services/sync/pipeline';
import type { GeminiBatchOrchestrator } from '@/worker/services/gemini/batchWorker';
import { classifyValueStyleTags } from '@/worker/services/universe/etfHoldingsIngestor';
import { clearMemoizedEmbeddings } from '@/worker/services/gemini/embeddings';

beforeEach(() => {
  clearMemoizedEmbeddings();
});

async function settleWithFakeTimers<T>(promise: Promise<T>): Promise<T> {
  let settled = false;
  const tracked = promise.then((value) => {
    settled = true;
    return value;
  });
  for (let step = 0; step < 12_000 && !settled; step += 1) {
    await vi.advanceTimersByTimeAsync(50);
  }
  return tracked;
}

describe('6-Stage Daily Batch Sync Orchestrator', () => {
  it('runs all 6 stages end-to-end: ECB FX, quotes, EDINET filings, Gemini gate/triage/clustering, Value-Trap & briefing', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('frankfurter.dev')) {
        return new Response(
          JSON.stringify([
            { base: 'USD', quote: 'EUR', rate: 0.941, date: '2026-12-06' },
            { base: 'USD', quote: 'JPY', rate: 151.1, date: '2026-12-06' },
          ]),
          { status: 200 },
        );
      }
      if (url.includes('edinet-fsa.go.jp')) {
        return new Response(
          JSON.stringify({
            results: [
              {
                docID: 'S100SYNC1',
                secCode: '72030',
                filerName: 'Toyota Motor Corporation',
                docTypeCode: '220',
                docDescription: 'Monthly Buyback Status Report',
                submitDateTime: '2026-12-06T06:00:00Z',
              },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response('{}', { status: 404 });
    });

    const cache = new InMemoryCacheStore();
    const record = await runDailyUniverseSync({
      env: { EDINET_API_KEY: 'test-edinet-key' },
      triggerSource: 'cron',
      maxReportsRefresh: 2,
      fetchImpl: fetchMock as unknown as typeof fetch,
      geminiClients: null,
      cacheOverride: cache,
      syntheticNewsBatch: [
        {
          externalId: 'art-1',
          title: 'Shell announces $3.5B quarterly share buyback programme',
          shortSnippet: 'Shell plc commenced a $3.5B buyback supported by free cash flow.',
          canonicalUrl: 'https://example.com/shell-buyback-1',
          sourceDomain: 'example.com',
          language: 'en',
          publishedAt: '2026-12-06T05:00:00.000Z',
          symbols: ['SHEL'],
        },
        {
          externalId: 'art-2',
          title: 'Shell announces $3.5B quarterly share buyback programme',
          shortSnippet: 'Shell plc commenced a $3.5B buyback supported by free cash flow.',
          canonicalUrl: 'https://example.org/shell-buyback-2',
          sourceDomain: 'example.org',
          language: 'en',
          publishedAt: '2026-12-06T05:30:00.000Z',
          symbols: ['SHEL'],
        },
        {
          externalId: 'art-noise',
          title: 'Micron shares tick up 0.2% in quiet midday trading',
          shortSnippet: 'Routine intraday market movement with no company announcement.',
          canonicalUrl: 'https://example.com/mu-noise',
          sourceDomain: 'example.com',
          language: 'en',
          publishedAt: '2026-12-06T05:45:00.000Z',
          symbols: ['MU'],
        },
        {
          externalId: 'art-non-universe',
          title: 'Emerging market stock surges on buyback',
          shortSnippet: 'Non-allowlisted equity outside the 7 developed value ETFs.',
          canonicalUrl: 'https://example.com/em-stock',
          sourceDomain: 'example.com',
          language: 'en',
          publishedAt: '2026-12-06T05:50:00.000Z',
          symbols: ['BABA'],
        },
      ],
    });

    expect(record.status).toBe('completed');
    expect(record.fxUpdated).toBeGreaterThanOrEqual(10);
    expect(record.quotesUpdated).toBeGreaterThanOrEqual(45);
    expect(record.filingsUpserted).toBe(1);
    expect(record.newsIngested).toBe(4);
    expect(record.allowlistRejected).toBe(1);
    expect(record.newsGatedOut).toBe(1);
    expect(record.newsClustersUpserted).toBe(1); // art-1 + art-2 merged via cosine >= 0.86
    expect(record.reportsRefreshed).toBe(2);
    expect(record.briefingsUpdated).toBe(1);
    expect(record.stepSummary).toHaveLength(7);
    expect(await cache.get('sync:latest')).toBeTruthy();
  });

  it('ingests iShares holdings CSV in etf_holdings stage and rejects emerging-market rows', async () => {
    const csv = [
      'Ticker,Name,Sector,Asset Class,Market Value,Weight (%),Quantity,Price,Location,Exchange,Currency,ISIN',
      'INGA,"ING GROEP NV",Financials,Equity,"85,000,000.00",1.85,"5,500,000",15.42,"Netherlands","Euronext Amsterdam",EUR,NL0011821202',
      'BABA,"ALIBABA GROUP",Consumer Discretionary,Equity,"20,000,000.00",0.40,"200,000",100,"China","Shanghai Stock Exchange",CNY,KYG017191142',
    ].join('\n');

    const record = await runDailyUniverseSync({
      env: {},
      triggerSource: 'manual_api',
      stages: ['etf_holdings'],
      syntheticHoldingsCsvByEtf: { IWVL: csv },
      cacheOverride: new InMemoryCacheStore(),
    });

    expect(record.status).toBe('completed');
    expect(record.allowlistRejected).toBe(1);
    expect(record.stepSummary[0].stage).toBe('etf_holdings');
    expect(record.stepSummary[0].status).toBe('ok');
    expect(record.stepSummary[0].count).toBe(1);
  });

  it('degrades gracefully to partial status when one upstream stage throws', async () => {
    const failingEdinetFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('edinet-fsa.go.jp')) {
        return new Response('Upstream error', { status: 503 });
      }
      return new Response(JSON.stringify([{ base: 'USD', quote: 'EUR', rate: 0.94, date: '2026-12-06' }]), {
        status: 200,
      });
    });

    const record = await runDailyUniverseSync({
      env: { EDINET_API_KEY: 'test-edinet-key' },
      triggerSource: 'manual_api',
      stages: ['fx_ecb', 'filings', 'daily_briefing'],
      fetchImpl: failingEdinetFetch as unknown as typeof fetch,
      geminiClients: null,
      cacheOverride: new InMemoryCacheStore(),
    });

    expect(record.status).toBe('partial');
    expect(record.stepSummary.find((s) => s.stage === 'filings')?.status).toBe('error');
    expect(record.stepSummary.find((s) => s.stage === 'fx_ecb')?.status).toBe('ok');
    expect(record.briefingsUpdated).toBe(1);
  });

  it('isolates EDINET failures from SEC filings in the filings stage', async () => {
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('edinet-fsa.go.jp')) {
        return new Response('Forbidden', { status: 403 });
      }
      return new Response(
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
      );
    });

    const record = await runDailyUniverseSync({
      env: {
        EDINET_API_KEY: 'test-edinet-key',
        SEC_EDGAR_USER_AGENT: 'ValuePrism/1.0 (test@valueprism.app)',
      },
      triggerSource: 'manual_api',
      stages: ['filings'],
      fetchImpl: fetchImpl as unknown as typeof fetch,
      geminiClients: null,
      cacheOverride: new InMemoryCacheStore(),
    });

    const filingsStage = record.stepSummary.find((s) => s.stage === 'filings');
    expect(record.status).toBe('completed');
    expect(filingsStage?.status).toBe('ok');
    expect(record.filingsUpserted).toBeGreaterThanOrEqual(1);
    expect(filingsStage?.detail).toContain('EDINET unavailable');
  });

  it('runs credit-safe chunked Twelve Data sync with cursor advancement', async () => {
    const cache = new InMemoryCacheStore();
    const tdFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          status: 'ok',
          meta: { currency: 'USD' },
          values: [
            { datetime: '2026-12-04', open: '100.0', high: '102.0', low: '99.5', close: '101.50', volume: '1000000' },
            { datetime: '2026-12-03', open: '99.0', high: '100.5', low: '98.5', close: '100.00', volume: '900000' },
          ],
        }),
        { status: 200 },
      ),
    );

    const first = await runDailyUniverseSync({
      env: { TWELVE_DATA_API_KEY: 'td-test-key', TWELVE_DATA_DAILY_CAP: '700', TWELVE_DATA_MINUTE_CAP: '7' },
      triggerSource: 'manual_api',
      stages: ['quotes'],
      maxQuoteCredits: 3,
      fetchImpl: tdFetch as unknown as typeof fetch,
      cacheOverride: cache,
    });

    expect(first.status).toBe('completed');
    expect(first.quotesUpdated).toBe(3);
    expect(tdFetch).toHaveBeenCalledTimes(3);
    expect(await cache.get('sync:twelvedata:cursor')).toBe('3');
  });

  it('continues the quotes chunk past a per-symbol provider failure instead of aborting the stage', async () => {
    const cache = new InMemoryCacheStore();
    const tdFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('symbol=VTV')) {
        // Real Twelve Data shape for an invalid/unsupported symbol (HTTP 404):
        // previously returned null and broke the chunk on the first target.
        return new Response(
          JSON.stringify({
            status: 'error',
            code: 404,
            message: '**symbol** or **figi** parameter is missing or invalid.',
          }),
          { status: 404 },
        );
      }
      return new Response(
        JSON.stringify({
          status: 'ok',
          meta: { currency: 'USD' },
          values: [
            { datetime: '2026-12-04', open: '100.0', high: '102.0', low: '99.5', close: '101.50', volume: '1000000' },
            { datetime: '2026-12-03', open: '99.0', high: '100.5', low: '98.5', close: '100.00', volume: '900000' },
          ],
        }),
        { status: 200 },
      );
    });

    const record = await runDailyUniverseSync({
      env: { TWELVE_DATA_API_KEY: 'td-test-key', TWELVE_DATA_DAILY_CAP: '700', TWELVE_DATA_MINUTE_CAP: '7' },
      triggerSource: 'manual_api',
      stages: ['quotes'],
      maxQuoteCredits: 3,
      fetchImpl: tdFetch as unknown as typeof fetch,
      cacheOverride: cache,
    });

    // Budget of 3 attempts: VTV fails (404), the next two targets succeed.
    expect(record.status).toBe('completed');
    expect(record.quotesUpdated).toBe(2);
    expect(tdFetch).toHaveBeenCalledTimes(3);
    expect(record.stepSummary[0].detail).toContain('1 symbol failures');
    // Cursor advances past the failed symbol so tomorrow starts after it.
    expect(await cache.get('sync:twelvedata:cursor')).toBe('3');
  });

  it('skips unindexed securities in Option 2 (updateExistingOnly=true) while updating existing universe weights', async () => {
    const csv = [
      'Ticker,Name,Sector,Asset Class,Market Value,Weight (%),Quantity,Price,Location,Exchange,Currency,ISIN',
      'INGA,"ING GROEP NV",Financials,Equity,"85,000,000.00",1.95,"5,500,000",15.42,"Netherlands","Euronext Amsterdam",EUR,NL0011821202',
      'NEWUS,"UNINDEXED US CORP",Industrials,Equity,"10,000,000.00",0.25,"100,000",100.00,"United States","NYSE",USD,US9999999999',
    ].join('\n');

    const record = await runDailyUniverseSync({
      env: {},
      triggerSource: 'manual_api',
      stages: ['etf_holdings'],
      syntheticHoldingsCsvByEtf: { IWVL: csv },
      updateExistingOnly: true,
      cacheOverride: new InMemoryCacheStore(),
    });

    expect(record.status).toBe('completed');
    expect(record.stepSummary[0].count).toBe(1);
    expect(record.stepSummary[0].detail).toContain('1 unindexed skipped in existing-only mode');
  });

  it('ingests US Anchor ETF holdings via SEC EDGAR Form N-PORT and matches by ISIN + normalized issuer name', async () => {
    const nportXml = `
      <edgarSubmission>
        <formData>
          <genInfo><repPdDate>2026-09-30</repPdDate></genInfo>
          <invstOrSecs>
            <invstOrSec>
              <name>JPMorgan Chase &amp; Co.</name>
              <identifiers><isin value="US46625H1005"/></identifiers>
              <balance>1200000</balance>
              <curCd>USD</curCd>
              <valUSD>285000000</valUSD>
              <pctVal>3.85</pctVal>
              <assetCat>EC</assetCat>
              <invCountry>US</invCountry>
            </invstOrSec>
            <invstOrSec>
              <name>TOYOTA MOTOR CORP</name>
              <balance>900000</balance>
              <curCd>JPY</curCd>
              <valUSD>150000000</valUSD>
              <pctVal>2.10</pctVal>
              <assetCat>EC</assetCat>
              <invCountry>JP</invCountry>
            </invstOrSec>
          </invstOrSecs>
        </formData>
      </edgarSubmission>
    `;

    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('efts.sec.gov')) {
        return new Response(
          JSON.stringify({
            hits: {
              hits: [
                {
                  _id: '0000036405-26-000660:primary_doc.xml',
                  _source: { adsh: '0000036405-26-000660', file_date: '2026-11-27', ciks: ['0000036405'] },
                },
              ],
            },
          }),
          { status: 200 },
        );
      }
      if (url.includes('sec.gov/Archives/edgar/data')) {
        return new Response(nportXml, { status: 200 });
      }
      return new Response('<!DOCTYPE html><html></html>', { status: 200 });
    });

    const record = await runDailyUniverseSync({
      env: {
        SEC_EDGAR_USER_AGENT: 'ValuePrism/1.0 (test@valueprism.app)',
        ENABLE_LIVE_ETF_CSV: 'true',
      },
      triggerSource: 'manual_api',
      stages: ['etf_holdings'],
      fetchImpl: mockFetch as unknown as typeof fetch,
      cacheOverride: new InMemoryCacheStore(),
    });

    expect(record.status).toBe('completed');
    expect(record.stepSummary[0].status).toBe('ok');
    expect(record.stepSummary[0].count).toBeGreaterThanOrEqual(2);
    expect(record.stepSummary[0].detail).toContain('SEC N-PORT');
  });

  it('fetches N-PORT submissions concurrently (bounded) without exceeding the shared 8 req/s EDGAR limit', async () => {
    const nportXml = `
      <edgarSubmission><formData><genInfo><repPdDate>2026-09-30</repPdDate></genInfo>
        <invstOrSecs><invstOrSec>
          <name>JPMorgan Chase &amp; Co.</name>
          <identifiers><isin value="US46625H1005"/></identifiers>
          <balance>100000</balance><curCd>USD</curCd><valUSD>20000000</valUSD>
          <pctVal>3.85</pctVal><assetCat>EC</assetCat><invCountry>US</invCountry>
        </invstOrSec></invstOrSecs>
      </formData></edgarSubmission>`;

    let activeEfts = 0;
    let peakEfts = 0;
    let totalSecRequests = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('efts.sec.gov') || url.includes('sec.gov/Archives')) {
        totalSecRequests += 1;
      }
      if (url.includes('efts.sec.gov')) {
        activeEfts += 1;
        peakEfts = Math.max(peakEfts, activeEfts);
        await new Promise((resolve) => setTimeout(resolve, 25));
        activeEfts -= 1;
        return new Response(
          JSON.stringify({
            hits: {
              hits: [{ _id: '0000036405-26-000660:primary_doc.xml', _source: { adsh: '0000036405-26-000660', file_date: '2026-11-27', ciks: ['0000036405'] } }],
            },
          }),
          { status: 200 },
        );
      }
      if (url.includes('sec.gov/Archives/edgar/data')) {
        return new Response(nportXml, { status: 200 });
      }
      return new Response('csv', { status: 200 });
    });

    const record = await runDailyUniverseSync({
      env: { SEC_EDGAR_USER_AGENT: 'ValuePrism/1.0 (test@valueprism.app)' },
      triggerSource: 'manual_api',
      stages: ['etf_holdings'],
      fetchImpl: fetchMock as unknown as typeof fetch,
      cacheOverride: new InMemoryCacheStore(),
    });

    expect(record.status).toBe('completed');
    expect(record.stepSummary[0].status).toBe('ok');
    expect(peakEfts).toBeGreaterThanOrEqual(2);
    expect(totalSecRequests).toBe(10);
  });
});

interface MockSecurityRow {
  id: string;
  share_class_figi: string;
  isin: string;
  name: string;
  country_code: string;
  region: string;
  gics_sector: string;
  gics_industry: string;
  etf_overlap_count: number;
  value_style_tags_json: string;
  piotroski_f_score: number;
  piotroski_signals_json: string;
  fwd_pe: number;
  pb_ratio: number;
  ev_to_cfo: number;
  fcf_yield_pct: number;
  dividend_yield_pct: number;
  buyback_yield_pct: number;
  shareholder_yield_pct: number;
  market_cap_usd_billions: number;
  day_change_pct: number;
  updated_at: string;
}

interface MockListingRow {
  id: string;
  security_id: string;
  mic: string;
  exchange_name: string;
  local_ticker: string;
  currency: string;
  iana_timezone: string;
  is_primary: number;
  delay_type: string;
  last_price: number;
  day_change_pct: number;
}

interface MockHoldingRow {
  id: string;
  etf_ticker: string;
  security_id: string;
  as_of_date: string;
  weight_pct: number;
  market_value_usd_millions: number;
  shares_held: number;
}

interface MockFtsRow {
  security_id: string;
  share_class_figi: string;
  isin: string;
  name: string;
  tickers: string;
  country_code: string;
  gics_sector: string;
  gics_industry: string;
}

function createHoldingsMockD1(options?: { failAnchorEtfUpdateFor?: string }) {
  const securities = new Map<string, MockSecurityRow>();
  for (const s of SEED_SECURITIES) {
    const etfs = Array.from(
      new Set(SEED_HOLDINGS.filter((h) => h.securityId === s.id).map((h) => h.etfTicker)),
    );
    securities.set(s.id, {
      id: s.id,
      share_class_figi: s.shareClassFigi,
      isin: s.isin,
      name: s.name,
      country_code: s.countryCode,
      region: s.region,
      gics_sector: s.gicsSector,
      gics_industry: s.gicsIndustry,
      etf_overlap_count: etfs.length > 0 ? etfs.length : s.etfOverlapCount,
      value_style_tags_json: JSON.stringify(
        etfs.length > 0 ? classifyValueStyleTags(etfs) : s.valueStyleTags,
      ),
      piotroski_f_score: s.piotroskiFScore,
      piotroski_signals_json: JSON.stringify(s.piotroskiSignals),
      fwd_pe: s.fwdPe,
      pb_ratio: s.pbRatio,
      ev_to_cfo: s.evToCfo,
      fcf_yield_pct: s.fcfYieldPct,
      dividend_yield_pct: s.dividendYieldPct,
      buyback_yield_pct: s.buybackYieldPct,
      shareholder_yield_pct: s.shareholderYieldPct,
      market_cap_usd_billions: s.marketCapUsdBillions,
      day_change_pct: s.dayChangePct,
      updated_at: s.updatedAt,
    });
  }

  const listings = new Map<string, MockListingRow>();
  for (const l of SEED_LISTINGS) {
    listings.set(l.id, {
      id: l.id,
      security_id: l.securityId,
      mic: l.mic,
      exchange_name: l.exchangeName,
      local_ticker: l.localTicker,
      currency: l.currency,
      iana_timezone: l.ianaTimezone,
      is_primary: l.isPrimary ? 1 : 0,
      delay_type: l.delayType,
      last_price: l.lastPrice,
      day_change_pct: l.dayChangePct,
    });
  }

  const holdings = new Map<string, MockHoldingRow>();
  for (const h of SEED_HOLDINGS) {
    holdings.set(h.id, {
      id: h.id,
      etf_ticker: h.etfTicker,
      security_id: h.securityId,
      as_of_date: h.asOfDate,
      weight_pct: h.weightPct,
      market_value_usd_millions: h.marketValueUsdMillions,
      shares_held: h.sharesHeld,
    });
  }

  const ftsRows: MockFtsRow[] = Array.from(securities.values()).map((s) => ({
    security_id: s.id,
    share_class_figi: s.share_class_figi,
    isin: s.isin,
    name: s.name,
    tickers: Array.from(listings.values())
      .filter((l) => l.security_id === s.id)
      .map((l) => `${l.local_ticker} ${l.mic}`)
      .join(' '),
    country_code: s.country_code,
    gics_sector: s.gics_sector,
    gics_industry: s.gics_industry,
  }));

  const anchorLastSynced = new Map<string, string>();
  let totalBatchCalls = 0;
  let overlapQueryCount = 0;
  let overlapUpdateStmtCount = 0;
  let ftsRebuildCount = 0;

  interface MockStmt {
    sql: string;
    args: unknown[];
    bind: (...args: unknown[]) => MockStmt;
    all: <T>() => Promise<{ results: T[] }>;
    first: <T>() => Promise<T | null>;
    run: () => Promise<{ success: boolean }>;
  }

  const applyWrite = (sql: string, args: unknown[]) => {
    const normalized = sql.trim().replace(/\s+/g, ' ');
    if (normalized.startsWith('INSERT OR IGNORE INTO securities')) {
      const id = String(args[0]);
      if (!securities.has(id)) {
        securities.set(id, {
          id,
          share_class_figi: String(args[1]),
          isin: String(args[2]),
          name: String(args[3]),
          country_code: String(args[4]),
          region: String(args[5]),
          gics_sector: String(args[6]),
          gics_industry: String(args[7]),
          etf_overlap_count: Number(args[8]),
          value_style_tags_json: String(args[9]),
          piotroski_f_score: Number(args[10]),
          piotroski_signals_json: String(args[11]),
          fwd_pe: Number(args[12]),
          pb_ratio: Number(args[13]),
          ev_to_cfo: Number(args[14]),
          fcf_yield_pct: Number(args[15]),
          dividend_yield_pct: Number(args[16]),
          buyback_yield_pct: Number(args[17]),
          shareholder_yield_pct: Number(args[18]),
          market_cap_usd_billions: Number(args[19]),
          day_change_pct: Number(args[20]),
          updated_at: String(args[21]),
        });
      }
    } else if (normalized.startsWith('INSERT OR IGNORE INTO exchange_listings')) {
      const id = String(args[0]);
      if (!listings.has(id)) {
        listings.set(id, {
          id,
          security_id: String(args[1]),
          mic: String(args[2]),
          exchange_name: String(args[3]),
          local_ticker: String(args[4]),
          currency: String(args[5]),
          iana_timezone: String(args[6]),
          is_primary: Number(args[7]),
          delay_type: String(args[8]),
          last_price: Number(args[9]),
          day_change_pct: Number(args[10]),
        });
      }
    } else if (normalized.startsWith('INSERT OR REPLACE INTO etf_holding_snapshots')) {
      const id = String(args[0]);
      holdings.set(id, {
        id,
        etf_ticker: String(args[1]),
        security_id: String(args[2]),
        as_of_date: String(args[3]),
        weight_pct: Number(args[4]),
        market_value_usd_millions: Number(args[5]),
        shares_held: Number(args[6]),
      });
    } else if (normalized.startsWith('UPDATE securities SET etf_overlap_count = ?, value_style_tags_json = ? WHERE id = ?')) {
      const [count, tagsJson, id] = args as [number, string, string];
      const row = securities.get(id);
      if (row) {
        row.etf_overlap_count = count;
        row.value_style_tags_json = tagsJson;
      }
      overlapUpdateStmtCount += 1;
    } else if (normalized.startsWith('UPDATE anchor_etfs SET last_synced_at = ? WHERE ticker = ?')) {
      const [ts, ticker] = args as [string, string];
      if (options?.failAnchorEtfUpdateFor && ticker === options.failAnchorEtfUpdateFor) {
        throw new Error(`Simulated D1 failure while finalizing ${ticker}`);
      }
      anchorLastSynced.set(ticker, ts);
    } else if (normalized.startsWith('DELETE FROM securities_fts')) {
      ftsRows.length = 0;
      ftsRebuildCount += 1;
    } else if (normalized.startsWith('INSERT INTO securities_fts')) {
      ftsRows.push({
        security_id: String(args[0]),
        share_class_figi: String(args[1]),
        isin: String(args[2]),
        name: String(args[3]),
        tickers: String(args[4]),
        country_code: String(args[5]),
        gics_sector: String(args[6]),
        gics_industry: String(args[7]),
      });
    }
  };

  const makeStmt = (sql: string, args: unknown[] = []): MockStmt => ({
    sql,
    args,
    bind(...nextArgs: unknown[]) {
      return makeStmt(sql, nextArgs);
    },
    async first<T>() {
      const normalized = sql.trim().replace(/\s+/g, ' ');
      if (normalized.includes('AS sec_cnt')) {
        return { sec_cnt: securities.size, fts_cnt: ftsRows.length } as unknown as T;
      }
      return null;
    },
    async all<T>() {
      const normalized = sql.trim().replace(/\s+/g, ' ');
      if (normalized.startsWith('SELECT DISTINCT security_id, etf_ticker FROM etf_holding_snapshots')) {
        overlapQueryCount += 1;
        const seen = new Set<string>();
        const out: Array<{ security_id: string; etf_ticker: string }> = [];
        for (const h of holdings.values()) {
          const key = `${h.security_id}|${h.etf_ticker}`;
          if (!seen.has(key)) {
            seen.add(key);
            out.push({ security_id: h.security_id, etf_ticker: h.etf_ticker });
          }
        }
        return { results: out as unknown as T[] };
      }
      if (normalized.startsWith('SELECT id, etf_overlap_count, value_style_tags_json FROM securities')) {
        return {
          results: Array.from(securities.values()).map((s) => ({
            id: s.id,
            etf_overlap_count: s.etf_overlap_count,
            value_style_tags_json: s.value_style_tags_json,
          })) as unknown as T[],
        };
      }
      if (normalized.startsWith('SELECT id, share_class_figi, isin, name, country_code, gics_sector, gics_industry FROM securities')) {
        return { results: Array.from(securities.values()) as unknown as T[] };
      }
      if (normalized.startsWith('SELECT * FROM securities')) {
        return { results: Array.from(securities.values()) as unknown as T[] };
      }
      if (
        normalized.startsWith('SELECT security_id, local_ticker, mic FROM exchange_listings') ||
        normalized.startsWith('SELECT * FROM exchange_listings')
      ) {
        return { results: Array.from(listings.values()) as unknown as T[] };
      }
      if (normalized.startsWith('SELECT * FROM etf_holding_snapshots')) {
        return { results: Array.from(holdings.values()) as unknown as T[] };
      }
      return { results: [] as T[] };
    },
    async run() {
      applyWrite(sql, args);
      return { success: true };
    },
  });

  const db = {
    prepare(sql: string) {
      return makeStmt(sql);
    },
    async batch(stmts: MockStmt[]) {
      totalBatchCalls += 1;
      for (const s of stmts) {
        applyWrite(s.sql, s.args);
      }
      return stmts.map(() => ({ success: true, results: [] }));
    },
  } as unknown as D1Database;

  return {
    db,
    securities,
    listings,
    holdings,
    ftsRows,
    anchorLastSynced,
    getStats: () => ({
      totalBatchCalls,
      overlapQueryCount,
      overlapUpdateStmtCount,
      ftsRebuildCount,
    }),
  };
}

describe('Deferred overlap and FTS rebuilds in etf_holdings stage', () => {
  const csvHeader =
    'Ticker,Name,Sector,Asset Class,Market Value,Weight (%),Quantity,Price,Location,Exchange,Currency,ISIN';

  it('runs overlap recalculation once and rebuildFtsSearchIndex zero times when syncing multiple ETFs with updateExistingOnly=true', async () => {
    const mock = createHoldingsMockD1();
    const targetSec = SEED_SECURITIES.find((s) => s.isin === 'NL0011821202')!;
    const initialEtfs = new Set(
      SEED_HOLDINGS.filter((h) => h.securityId === targetSec.id).map((h) => h.etfTicker),
    );
    // Add an ETF that did not previously hold INGA so exactly 1 security's overlap changes
    const newEtf = ['AVDV', 'VTV', 'DFIV', 'EFV'].find((t) => !initialEtfs.has(t))!;

    const csv = [
      csvHeader,
      'INGA,"ING GROEP NV",Financials,Equity,"85,000,000.00",1.85,"5,500,000",15.42,"Netherlands","Euronext Amsterdam",EUR,NL0011821202',
    ].join('\n');

    const record = await runDailyUniverseSync({
      env: { DB: mock.db },
      triggerSource: 'github_actions',
      stages: ['etf_holdings'],
      syntheticHoldingsCsvByEtf: {
        IWVL: csv,
        XDEV: csv,
        [newEtf]: csv,
      },
      updateExistingOnly: true,
      cacheOverride: new InMemoryCacheStore(),
    });

    const stats = mock.getStats();
    expect(record.status).toBe('completed');
    expect(record.stepSummary[0].status).toBe('ok');
    expect(record.stepSummary[0].count).toBe(3);
    // Overlap recalculation ran once at stage end and only emitted UPDATE for the 1 changed security
    expect(stats.overlapQueryCount).toBe(1);
    expect(stats.overlapUpdateStmtCount).toBe(1);
    // Zero FTS rebuilds in existing-only mode
    expect(stats.ftsRebuildCount).toBe(0);
    // anchor_etfs.last_synced_at updated for each synced ETF
    expect(mock.anchorLastSynced.has('IWVL')).toBe(true);
    expect(mock.anchorLastSynced.has('XDEV')).toBe(true);
    expect(mock.anchorLastSynced.has(newEtf)).toBe(true);
    // Updated security reflects the new overlap count & style tags
    const expectedEtfs = Array.from(new Set([...initialEtfs, 'IWVL', 'XDEV', newEtf]));
    const updatedRow = mock.securities.get(targetSec.id)!;
    expect(updatedRow.etf_overlap_count).toBe(expectedEtfs.length);
    expect(JSON.parse(updatedRow.value_style_tags_json)).toEqual(classifyValueStyleTags(expectedEtfs));
  });

  it('runs rebuildFtsSearchIndex exactly once at stage end and indexes all newly inserted securities and listings', async () => {
    const mock = createHoldingsMockD1();
    const csvIwvl = [
      csvHeader,
      'ALPHA,"ALPHA VALUE CORP",Industrials,Equity,"25,000,000.00",1.20,"500,000",50.00,"United States","NYSE",USD,US0000000001',
    ].join('\n');
    const csvAvdv = [
      csvHeader,
      'ALPHA,"ALPHA VALUE CORP",Industrials,Equity,"18,000,000.00",0.90,"360,000",50.00,"United States","NYSE",USD,US0000000001',
      'BETA,"BETA NORDIC AB",Financials,Equity,"14,000,000.00",0.70,"700,000",20.00,"Sweden","Nasdaq Stockholm",SEK,SE0000000002',
    ].join('\n');

    const record = await runDailyUniverseSync({
      env: { DB: mock.db },
      triggerSource: 'manual_api',
      stages: ['etf_holdings'],
      syntheticHoldingsCsvByEtf: {
        IWVL: csvIwvl,
        AVDV: csvAvdv,
      },
      updateExistingOnly: false,
      cacheOverride: new InMemoryCacheStore(),
    });

    const stats = mock.getStats();
    expect(record.status).toBe('completed');
    expect(record.stepSummary[0].status).toBe('ok');
    expect(stats.overlapQueryCount).toBe(1);
    expect(stats.ftsRebuildCount).toBe(1);

    const alphaSec = mock.securities.get('sec-ing-us-alpha')!;
    const betaSec = mock.securities.get('sec-ing-se-beta')!;
    expect(alphaSec).toBeDefined();
    expect(betaSec).toBeDefined();
    expect(alphaSec.etf_overlap_count).toBe(2);
    expect(JSON.parse(alphaSec.value_style_tags_json)).toEqual(classifyValueStyleTags(['IWVL', 'AVDV']));
    expect(betaSec.etf_overlap_count).toBe(1);
    expect(JSON.parse(betaSec.value_style_tags_json)).toEqual(classifyValueStyleTags(['AVDV']));

    const ftsBySecId = new Map(mock.ftsRows.map((r) => [r.security_id, r]));
    expect(ftsBySecId.get('sec-ing-us-alpha')?.tickers).toContain('ALPHA');
    expect(ftsBySecId.get('sec-ing-se-beta')?.tickers).toContain('BETA');
    expect(mock.ftsRows.length).toBe(mock.securities.size);
  });

  it('still recalculates etf_overlap_count and value_style_tags_json in finally when a later ETF fails mid-stage', async () => {
    const targetSec = SEED_SECURITIES.find((s) => s.isin === 'NL0011821202')!;
    const initialEtfs = new Set(
      SEED_HOLDINGS.filter((h) => h.securityId === targetSec.id).map((h) => h.etfTicker),
    );
    const addedEtf = ['AVDV', 'VTV', 'DFIV', 'EFV'].find((t) => !initialEtfs.has(t))!;
    const failingEtf = ['AVDV', 'VTV', 'DFIV', 'EFV'].find((t) => t !== addedEtf)!;

    const mock = createHoldingsMockD1({ failAnchorEtfUpdateFor: failingEtf });
    const csv = [
      csvHeader,
      'INGA,"ING GROEP NV",Financials,Equity,"85,000,000.00",1.85,"5,500,000",15.42,"Netherlands","Euronext Amsterdam",EUR,NL0011821202',
    ].join('\n');

    const record = await runDailyUniverseSync({
      env: { DB: mock.db },
      triggerSource: 'github_actions',
      stages: ['etf_holdings'],
      syntheticHoldingsCsvByEtf: {
        [addedEtf]: csv,
        [failingEtf]: csv,
      },
      updateExistingOnly: true,
      cacheOverride: new InMemoryCacheStore(),
    });

    const stats = mock.getStats();
    // Stage records error from failingEtf, but finally still updated overlap & style tags for addedEtf
    expect(record.stepSummary[0].status).toBe('error');
    expect(stats.overlapQueryCount).toBe(1);
    expect(stats.ftsRebuildCount).toBe(0);

    const updatedRow = mock.securities.get(targetSec.id)!;
    expect(updatedRow.etf_overlap_count).toBeGreaterThanOrEqual(initialEtfs.size + 1);
    expect(JSON.parse(updatedRow.value_style_tags_json)).toEqual(
      expect.arrayContaining(classifyValueStyleTags([addedEtf])),
    );
  });

  it('keeps immediate overlap recalculation by default on direct upsertUniverseHoldingsSnapshot calls while skipping FTS when no new entities arrive', async () => {
    const mock = createHoldingsMockD1();
    const repo = new BatchValuePrismRepository(mock.db);
    const targetSec = SEED_SECURITIES.find((s) => s.isin === 'NL0011821202')!;
    const initialEtfs = new Set(
      SEED_HOLDINGS.filter((h) => h.securityId === targetSec.id).map((h) => h.etfTicker),
    );
    const addedEtf = ['AVDV', 'VTV', 'DFIV', 'EFV'].find((t) => !initialEtfs.has(t))!;

    await repo.upsertUniverseHoldingsSnapshot({
      etfTicker: addedEtf,
      asOfDate: '2026-12-21',
      newSecurities: [],
      newListings: [],
      holdings: [
        {
          id: `hold-${addedEtf.toLowerCase()}-${targetSec.id}-2026-12-21`,
          etfTicker: addedEtf,
          securityId: targetSec.id,
          asOfDate: '2026-12-21',
          weightPct: 1.5,
          marketValueUsdMillions: 50,
          sharesHeld: 1_000_000,
        },
      ],
      diffs: [],
    });

    const stats = mock.getStats();
    expect(stats.overlapQueryCount).toBe(1);
    expect(stats.overlapUpdateStmtCount).toBe(1);
    expect(stats.ftsRebuildCount).toBe(0);
    expect(mock.securities.get(targetSec.id)!.etf_overlap_count).toBe(initialEtfs.size + 1);
  });
});

function createQuotesMockD1(options?: {
  listings?: typeof SEED_LISTINGS;
  failDailyBarsBatch?: boolean;
}) {
  const listings = options?.listings ?? SEED_LISTINGS.slice(0, 3);
  const standaloneRunSqls: string[] = [];
  const batchCalls: Array<Array<{ sql: string; args: unknown[] }>> = [];

  interface MockStmt {
    sql: string;
    args: unknown[];
    bind: (...args: unknown[]) => MockStmt;
    all: <T>() => Promise<{ results: T[] }>;
    first: <T>() => Promise<T | null>;
    run: () => Promise<{ success: boolean }>;
  }

  const makeStmt = (sql: string, args: unknown[] = []): MockStmt => ({
    sql,
    args,
    bind(...nextArgs: unknown[]) {
      return makeStmt(sql, nextArgs);
    },
    async first<T>() {
      const normalized = sql.trim().replace(/\s+/g, ' ');
      if (normalized.includes('AS sec_cnt')) {
        return { sec_cnt: listings.length, fts_cnt: listings.length } as unknown as T;
      }
      return null as T | null;
    },
    async all<T>() {
      const normalized = sql.trim().replace(/\s+/g, ' ');
      if (normalized.startsWith('SELECT * FROM exchange_listings')) {
        return {
          results: listings.map((l) => ({
            id: l.id,
            security_id: l.securityId,
            mic: l.mic,
            exchange_name: l.exchangeName,
            local_ticker: l.localTicker,
            currency: l.currency,
            iana_timezone: l.ianaTimezone,
            is_primary: l.isPrimary ? 1 : 0,
            delay_type: l.delayType,
            last_price: l.lastPrice,
            day_change_pct: l.dayChangePct,
          })) as unknown as T[],
        };
      }
      if (normalized.startsWith('SELECT * FROM anchor_etfs')) {
        return { results: [] as T[] };
      }
      return { results: [] as T[] };
    },
    async run() {
      standaloneRunSqls.push(sql.trim().replace(/\s+/g, ' '));
      return { success: true };
    },
  });

  const db = {
    prepare(sql: string) {
      return makeStmt(sql);
    },
    async batch(stmts: MockStmt[]) {
      const normalizedStmts = stmts.map((s) => ({
        sql: s.sql.trim().replace(/\s+/g, ' '),
        args: s.args,
      }));
      if (
        options?.failDailyBarsBatch &&
        normalizedStmts.some(
          (s) =>
            s.sql.startsWith('DELETE FROM daily_bars') ||
            s.sql.startsWith('INSERT OR REPLACE INTO daily_bars'),
        )
      ) {
        throw new Error('Simulated D1 batch failure on daily_bars');
      }
      batchCalls.push(normalizedStmts);
      return stmts.map(() => ({ success: true, results: [] }));
    },
  } as unknown as D1Database;

  return { db, standaloneRunSqls, batchCalls };
}

describe('Stage 2 quotes KV/D1 batching and bounded fallback concurrency', () => {
  it('issues at most 1 KV GET for restriction checks across multiple non-US listings and skips mid-run restricted MICs in memory', async () => {
    const nonUsListings = [
      ...SEED_LISTINGS.filter((l) => l.mic === 'XLON').slice(0, 2),
      ...SEED_LISTINGS.filter((l) => l.mic === 'XTKS').slice(0, 2),
      ...SEED_LISTINGS.filter((l) => l.mic === 'XETR').slice(0, 1),
    ];
    expect(nonUsListings.length).toBeGreaterThanOrEqual(4);

    const mockD1 = createQuotesMockD1({ listings: nonUsListings });
    const cache = new InMemoryCacheStore();
    await cache.put('twelvedata:restricted_list', JSON.stringify(['XLON']));

    const getSpy = vi.spyOn(cache, 'get');
    const tdFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('mic_code=XTKS')) {
        return new Response(
          JSON.stringify({ status: 'error', code: 403, message: 'XTKS requires Grow plan' }),
          { status: 403 },
        );
      }
      return new Response(
        JSON.stringify({
          status: 'ok',
          meta: { currency: 'EUR' },
          values: [
            { datetime: '2026-12-04', open: '100.0', high: '102.0', low: '99.5', close: '101.50', volume: '1000000' },
            { datetime: '2026-12-03', open: '99.0', high: '100.5', low: '98.5', close: '100.00', volume: '900000' },
          ],
        }),
        { status: 200 },
      );
    });

    const record = await runDailyUniverseSync({
      env: {
        DB: mockD1.db,
        TWELVE_DATA_API_KEY: 'td-test-key',
        TWELVE_DATA_DAILY_CAP: '700',
        TWELVE_DATA_MINUTE_CAP: '20',
      },
      triggerSource: 'github_actions',
      stages: ['quotes'],
      maxQuoteCredits: 10,
      fetchImpl: tdFetch as unknown as typeof fetch,
      cacheOverride: cache,
    });

    expect(record.status).toBe('completed');
    // Zero per-MIC twelvedata:restricted:<MIC> KV GETs
    const perMicGets = getSpy.mock.calls.filter(([k]) => String(k).startsWith('twelvedata:restricted:'));
    expect(perMicGets).toHaveLength(0);

    // twelvedata:restricted_list is read once during Stage 2 preload (and once by readMarketDataQuota at stage summary)
    const restrictedListGets = getSpy.mock.calls.filter(([k]) => String(k) === 'twelvedata:restricted_list');
    expect(restrictedListGets.length).toBeLessThanOrEqual(2);

    // XTKS was hit only once (403); the 2nd XTKS listing was skipped in memory without an HTTP call
    const xtksHttpCalls = tdFetch.mock.calls.filter(([u]) => String(u).includes('mic_code=XTKS'));
    expect(xtksHttpCalls).toHaveLength(1);
    // XLON was preloaded restricted so 0 HTTP calls
    const xlonHttpCalls = tdFetch.mock.calls.filter(([u]) => String(u).includes('mic_code=XLON'));
    expect(xlonHttpCalls).toHaveLength(0);
    // XETR succeeded
    expect(record.quotesUpdated).toBe(1);
  });

  it('combines DELETE and INSERT OR REPLACE daily_bars statements into shared 50-statement db.batch chunks with 0 standalone DELETE runs', async () => {
    const usListings = SEED_LISTINGS.filter((l) => l.mic === 'XNYS' || l.mic === 'XNAS').slice(0, 3);
    expect(usListings).toHaveLength(3);

    const mockD1 = createQuotesMockD1({ listings: usListings });
    const cache = new InMemoryCacheStore();
    // Mark the 3rd listing as already backfilled so only the first 2 need DELETE + replace
    await cache.put(`sync:twelvedata:backfilled:lst:${usListings[2].id}`, '1', 30 * 86_400);

    const makeBarsPayload = (count: number) =>
      Array.from({ length: count }, (_, idx) => {
        const day = String(idx + 1).padStart(2, '0');
        return {
          datetime: `2026-11-${day}`,
          open: '100.0',
          high: '102.0',
          low: '99.5',
          close: String(100 + idx * 0.1),
          volume: '500000',
        };
      });

    const tdFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      const outputsize = Number(url.searchParams.get('outputsize') ?? '5');
      // Return 30 bars for unbackfilled (outputsize=180) and 5 bars for already backfilled
      const barCount = outputsize === 180 ? 30 : 5;
      return new Response(
        JSON.stringify({
          status: 'ok',
          meta: { currency: 'USD' },
          values: makeBarsPayload(barCount),
        }),
        { status: 200 },
      );
    });

    const record = await runDailyUniverseSync({
      env: {
        DB: mockD1.db,
        TWELVE_DATA_API_KEY: 'td-test-key',
        TWELVE_DATA_DAILY_CAP: '700',
        TWELVE_DATA_MINUTE_CAP: '20',
      },
      triggerSource: 'github_actions',
      stages: ['quotes'],
      maxQuoteCredits: 3,
      fetchImpl: tdFetch as unknown as typeof fetch,
      cacheOverride: cache,
    });

    expect(record.status).toBe('completed');
    expect(record.quotesUpdated).toBe(3);
    expect(record.stepSummary[0].detail).toContain('65 bars');

    // Zero standalone DELETE FROM daily_bars .run() calls
    const standaloneDeletes = mockD1.standaloneRunSqls.filter((s) => s.startsWith('DELETE FROM daily_bars'));
    expect(standaloneDeletes).toHaveLength(0);

    // Find the db.batch calls that touch daily_bars DML: 2 DELETEs + 65 INSERT OR REPLACE = 67 stmts -> 2 chunks (50 + 17)
    const barBatches = mockD1.batchCalls.filter((batch) =>
      batch.some(
        (s) =>
          s.sql.startsWith('DELETE FROM daily_bars') ||
          s.sql.startsWith('INSERT OR REPLACE INTO daily_bars'),
      ),
    );
    expect(barBatches).toHaveLength(2);
    expect(barBatches[0]).toHaveLength(50);
    expect(barBatches[1]).toHaveLength(17);

    // First 2 statements of batch 0 are DELETEs for the 2 unbackfilled listings, followed by INSERT OR REPLACE
    expect(barBatches[0][0].sql).toBe('DELETE FROM daily_bars WHERE listing_id = ?');
    expect(barBatches[0][1].sql).toBe('DELETE FROM daily_bars WHERE listing_id = ?');
    expect(barBatches[0][2].sql).toContain('INSERT OR REPLACE INTO daily_bars');
    expect(barBatches[0].slice(0, 2).map((s) => s.args[0])).toEqual([usListings[0].id, usListings[1].id]);

    // Backfill flags written after D1 persistence succeeded
    for (const listing of usListings) {
      expect(await cache.get(`sync:twelvedata:backfilled:lst:${listing.id}`)).toBe('1');
    }
  });

  it('does not write backfill KV flags when persistDailyBarsBatch throws so the next run retries full backfill', async () => {
    const usListings = SEED_LISTINGS.filter((l) => l.mic === 'XNYS' || l.mic === 'XNAS').slice(0, 2);
    const mockD1 = createQuotesMockD1({ listings: usListings, failDailyBarsBatch: true });
    const cache = new InMemoryCacheStore();

    const tdFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          status: 'ok',
          meta: { currency: 'USD' },
          values: [
            { datetime: '2026-12-04', open: '100.0', high: '102.0', low: '99.5', close: '101.50', volume: '1000000' },
          ],
        }),
        { status: 200 },
      ),
    );

    const record = await runDailyUniverseSync({
      env: {
        DB: mockD1.db,
        TWELVE_DATA_API_KEY: 'td-test-key',
        TWELVE_DATA_DAILY_CAP: '700',
        TWELVE_DATA_MINUTE_CAP: '20',
      },
      triggerSource: 'github_actions',
      stages: ['quotes'],
      maxQuoteCredits: 2,
      fetchImpl: tdFetch as unknown as typeof fetch,
      cacheOverride: cache,
    });

    expect(record.stepSummary[0].status).toBe('error');
    for (const listing of usListings) {
      expect(await cache.get(`sync:twelvedata:backfilled:lst:${listing.id}`)).toBeNull();
    }
  });

  it('runs fallback provider.getQuote with bounded concurrency capped at 8 and collects all non-null quotes', async () => {
    const cache = new InMemoryCacheStore();
    const skippedTicker = SEED_LISTINGS[0].localTicker;
    let inFlight = 0;
    let maxInFlight = 0;

    const eodhdFetch = vi.fn(async (input: RequestInfo | URL) => {
      inFlight += 1;
      if (inFlight > maxInFlight) maxInFlight = inFlight;
      await new Promise((resolve) => setTimeout(resolve, 5));
      inFlight -= 1;

      const url = String(input);
      if (url.includes(`/real-time/${encodeURIComponent(skippedTicker)}?`)) {
        return new Response('Not found', { status: 404 });
      }
      return new Response(
        JSON.stringify({ close: 42.5, change_p: 1.25, timestamp: 1764806400 }),
        { status: 200 },
      );
    });

    const record = await runDailyUniverseSync({
      env: {
        EODHD_API_KEY: 'eodhd-test-key',
        ENVIRONMENT: 'development',
      },
      triggerSource: 'manual_api',
      stages: ['quotes'],
      fetchImpl: eodhdFetch as unknown as typeof fetch,
      cacheOverride: cache,
    });

    expect(record.status).toBe('completed');
    expect(eodhdFetch).toHaveBeenCalledTimes(SEED_LISTINGS.length);
    expect(maxInFlight).toBeGreaterThan(1);
    expect(maxInFlight).toBeLessThanOrEqual(8);
    expect(record.quotesUpdated).toBe(SEED_LISTINGS.length - 1);
  });
});

class CountingCacheStore implements CacheStore {
  readonly inner = new InMemoryCacheStore();
  readonly getsByKey = new Map<string, number>();
  readonly putsByKey = new Map<string, number>();
  readonly incrementsByKey = new Map<string, number>();

  async get(key: string): Promise<string | null> {
    this.getsByKey.set(key, (this.getsByKey.get(key) ?? 0) + 1);
    return this.inner.get(key);
  }

  async put(key: string, value: string, ttlSeconds?: number): Promise<void> {
    this.putsByKey.set(key, (this.putsByKey.get(key) ?? 0) + 1);
    return this.inner.put(key, value, ttlSeconds);
  }

  async increment(key: string, ttlSeconds?: number): Promise<number> {
    this.incrementsByKey.set(key, (this.incrementsByKey.get(key) ?? 0) + 1);
    return this.inner.increment(key, ttlSeconds);
  }

  async deleteByPrefix(prefix: string): Promise<void> {
    return this.inner.deleteByPrefix(prefix);
  }

  totalOpsForKey(key: string): number {
    return (this.getsByKey.get(key) ?? 0) + (this.putsByKey.get(key) ?? 0) + (this.incrementsByKey.get(key) ?? 0);
  }
}

function makeSyntheticArticles(count: number): MarketauxSanitizedItem[] {
  const baseMs = Date.parse('2026-12-24T06:00:00.000Z');
  return Array.from({ length: count }, (_, idx) => ({
    externalId: `bench-art-${idx + 1}`,
    title: `Shell announces $${idx + 1}B share buyback tranche ${idx + 1}`,
    shortSnippet: `Shell plc commenced tranche ${idx + 1} buyback supported by free cash flow.`,
    canonicalUrl: `https://example.com/shell-buyback-${idx + 1}`,
    sourceDomain: 'example.com',
    language: 'en',
    publishedAt: new Date(baseMs + idx * 60_000).toISOString(),
    symbols: ['SHEL'],
  }));
}

function createTimedMockGeminiClients(latencies: {
  gateMs: number;
  triageMs: number;
  embedMs: number;
  valueTrapMs?: number;
}) {
  const activeCalls = new Set<string>();
  const activeModels = new Set<string>();
  let callSeq = 0;
  let maxConcurrentCalls = 0;
  let maxDistinctModelsInFlight = 0;
  const startTimesByModel = new Map<string, number[]>();

  const track = async <T>(model: string, delayMs: number, produce: () => T): Promise<T> => {
    const id = `${model}#${++callSeq}`;
    const times = startTimesByModel.get(model) ?? [];
    times.push(Date.now());
    startTimesByModel.set(model, times);

    activeCalls.add(id);
    activeModels.add(model);
    maxConcurrentCalls = Math.max(maxConcurrentCalls, activeCalls.size);
    maxDistinctModelsInFlight = Math.max(maxDistinctModelsInFlight, activeModels.size);
    try {
      if (delayMs > 0) {
        await new Promise<void>((resolve) => setTimeout(resolve, delayMs));
      }
      return produce();
    } finally {
      activeCalls.delete(id);
      if (!Array.from(activeCalls).some((k) => k.startsWith(`${model}#`))) {
        activeModels.delete(model);
      }
    }
  };

  let embedCounter = 0;
  const clients = {
    isLive: true,
    v1beta: {
      decisions: {
        create: vi.fn(async ({ model, input }: { model: string; input: string }) =>
          track(model, latencies.gateMs, () => {
            const isNoise = input.toLowerCase().includes('quiet midday');
            return {
              answers: {
                is_fundamental_catalyst: { type: 'noul', noul: isNoise ? 0.12 : 0.92, confidence: 0.95 },
                catalyst_priority: { type: 'choice', choice: isNoise ? 'noise_price_chatter' : 'high' },
              },
            };
          }),
        ),
      },
    } as unknown as GeminiClients['v1beta'],
    v1: {
      interactions: {
        create: vi.fn(async ({ model, input }: { model: string; input: string }) => {
          const isValueTrap = input.includes('Value Thesis vs. Value Trap');
          const delayMs = isValueTrap ? (latencies.valueTrapMs ?? 20_000) : latencies.triageMs;
          return track(model, delayMs, () => {
            if (isValueTrap) {
              return {
                output_text: JSON.stringify({
                  thesisStatus: 'intact',
                  bullCaseSummary: 'Cash flow covers capital returns.',
                  bearCaseAndTrapRisks: ['Macro sensitivity'],
                  capitalAllocationScore: 'strong',
                  keyCatalystsNext12m: ['Buyback execution'],
                  missingContextFlags: [],
                  citations: [],
                }),
              };
            }
            const match = input.match(/Headline:\s*(.+)/);
            const headline = match ? match[1].trim() : 'Catalyst update';
            return {
              output_text: JSON.stringify({
                englishHeadline: headline.slice(0, 110),
                catalystType: 'buyback',
                sentimentScore: 0.65,
                fundamentalImpact: 'positive',
                aiSummaryBullets: [`Original synthesis for ${headline.slice(0, 40)}.`],
                valueFactorAffected: 'shareholder_yield',
              }),
            };
          });
        }),
      },
      models: {
        embedContent: vi.fn(async ({ model, contents }: { model: string; contents: string[] }) =>
          track(model, latencies.embedMs, () => ({
            embeddings: contents.map(() => {
              // Distinct orthogonal-ish vectors so each benchmark article forms its own cluster.
              const idx = embedCounter++;
              const vec = new Array<number>(16).fill(0);
              vec[idx % 16] = 1;
              return { values: vec };
            }),
          })),
        ),
      },
    } as unknown as GeminiClients['v1'],
  } as GeminiClients;

  return {
    clients,
    getMetrics: () => ({
      maxConcurrentCalls,
      maxDistinctModelsInFlight,
      startTimesByModel,
    }),
  };
}

describe('Bounded stage concurrency, pacing, and KV batching in Stages 4 & 5', () => {
  it('cuts Stage 4 wall-clock latency by >60% on 15 articles while overlapping independent Gemini models', async () => {
    vi.useFakeTimers({ now: Date.parse('2026-12-24T12:00:00Z') });
    try {
      const articles = makeSyntheticArticles(15);

      // Baseline serial execution (concurrency = 1)
      const serialMock = createTimedMockGeminiClients({ gateMs: 10_000, triageMs: 10_000, embedMs: 10_000 });
      const serialStart = Date.now();
      const serialPromise = runDailyUniverseSync({
        env: { GEMINI_ENABLED: 'true', GEMINI_API_KEY: 'test-key' },
        triggerSource: 'github_actions',
        stages: ['news_gemini'],
        newsGeminiConcurrency: 1,
        geminiClients: serialMock.clients,
        cacheOverride: new InMemoryCacheStore(),
        syntheticNewsBatch: articles,
      });
      const serialRecord = await settleWithFakeTimers(serialPromise);
      const serialElapsedMs = Date.now() - serialStart;

      // Default bounded concurrency (concurrency = 4)
      const concurrentMock = createTimedMockGeminiClients({ gateMs: 10_000, triageMs: 10_000, embedMs: 10_000 });
      const concurrentStart = Date.now();
      const concurrentPromise = runDailyUniverseSync({
        env: { GEMINI_ENABLED: 'true', GEMINI_API_KEY: 'test-key' },
        triggerSource: 'github_actions',
        stages: ['news_gemini'],
        geminiClients: concurrentMock.clients,
        cacheOverride: new InMemoryCacheStore(),
        syntheticNewsBatch: articles,
      });
      const concurrentRecord = await settleWithFakeTimers(concurrentPromise);
      const concurrentElapsedMs = Date.now() - concurrentStart;

      const metrics = concurrentMock.getMetrics();
      expect(serialRecord.status).toBe('completed');
      expect(concurrentRecord.status).toBe('completed');
      expect(concurrentRecord.newsClustersUpserted).toBe(15);
      expect(concurrentRecord.newsGatedOut).toBe(serialRecord.newsGatedOut);
      // Fails if Stage 4 reverts to serial dispatch
      expect(metrics.maxConcurrentCalls).toBeGreaterThanOrEqual(2);
      expect(metrics.maxDistinctModelsInFlight).toBeGreaterThanOrEqual(2);
      // >60% wall-clock reduction vs sequential execution
      expect(concurrentElapsedMs).toBeLessThanOrEqual(serialElapsedMs * 0.4);
    } finally {
      vi.useRealTimers();
    }
  });

  it('preserves deterministic ordering, newsGatedOut counts, and cluster representatives in Stage 4', async () => {
    vi.useFakeTimers({ now: Date.parse('2026-12-24T12:00:00Z') });
    try {
      const mixedBatch: MarketauxSanitizedItem[] = [
        {
          externalId: 'ord-1',
          title: 'Shell announces $3.5B buyback programme',
          shortSnippet: 'Shell plc buyback update.',
          canonicalUrl: 'https://example.com/ord-1',
          sourceDomain: 'example.com',
          language: 'en',
          publishedAt: '2026-12-24T05:00:00.000Z',
          symbols: ['SHEL'],
        },
        {
          externalId: 'ord-noise',
          title: 'Micron shares tick up 0.2% in quiet midday trading',
          shortSnippet: 'Routine quiet midday chatter.',
          canonicalUrl: 'https://example.com/ord-noise',
          sourceDomain: 'example.com',
          language: 'en',
          publishedAt: '2026-12-24T05:01:00.000Z',
          symbols: ['MU'],
        },
        {
          externalId: 'ord-2',
          title: 'Shell announces $3.5B buyback programme',
          shortSnippet: 'Shell plc buyback update.',
          canonicalUrl: 'https://example.org/ord-2',
          sourceDomain: 'example.org',
          language: 'en',
          publishedAt: '2026-12-24T05:00:00.000Z', // same timestamp as ord-1 to test tie-break ordering
          symbols: ['SHEL'],
        },
        {
          externalId: 'ord-reject',
          title: 'Non-allowlisted equity buyback',
          shortSnippet: 'Outside developed universe.',
          canonicalUrl: 'https://example.com/ord-reject',
          sourceDomain: 'example.com',
          language: 'en',
          publishedAt: '2026-12-24T05:02:00.000Z',
          symbols: ['BABA'],
        },
      ];

      // Make ord-1 slower than ord-2 so out-of-order completion would corrupt order if not preserved.
      const makeClients = () =>
        ({
          isLive: true,
          v1beta: {
            decisions: {
              create: vi.fn(async ({ input }: { input: string }) => {
                const isNoise = input.toLowerCase().includes('quiet midday');
                return {
                  answers: {
                    is_fundamental_catalyst: { type: 'noul', noul: isNoise ? 0.1 : 0.92, confidence: 0.95 },
                    catalyst_priority: { type: 'choice', choice: isNoise ? 'noise_price_chatter' : 'high' },
                  },
                };
              }),
            },
          } as unknown as GeminiClients['v1beta'],
          v1: {
            interactions: {
              create: vi.fn(async ({ input }: { input: string }) => {
                const delay = input.includes('ord-1') ? 5_000 : 100;
                await new Promise<void>((resolve) => setTimeout(resolve, delay));
                return {
                  output_text: JSON.stringify({
                    englishHeadline: 'Shell announces $3.5B buyback programme',
                    catalystType: 'buyback',
                    sentimentScore: 0.7,
                    fundamentalImpact: 'positive',
                    aiSummaryBullets: ['Shell commenced $3.5B buyback.'],
                    valueFactorAffected: 'shareholder_yield',
                  }),
                };
              }),
            },
            models: {
              embedContent: vi.fn(async () => ({ embeddings: [{ values: [1, 0, 0, 0] }] })),
            },
          } as unknown as GeminiClients['v1'],
        }) as GeminiClients;

      const runPromise = runDailyUniverseSync({
        env: { GEMINI_ENABLED: 'true', GEMINI_API_KEY: 'test-key' },
        triggerSource: 'github_actions',
        stages: ['news_gemini'],
        geminiClients: makeClients(),
        cacheOverride: new InMemoryCacheStore(),
        syntheticNewsBatch: mixedBatch,
      });
      const record = await settleWithFakeTimers(runPromise);

      expect(record.status).toBe('completed');
      expect(record.newsIngested).toBe(4);
      expect(record.allowlistRejected).toBe(1);
      expect(record.newsGatedOut).toBe(1);
      expect(record.newsClustersUpserted).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('completes Stage 5 for 3 securities in ~1 model latency + 2 pacing intervals instead of 3 sequential latencies', async () => {
    vi.useFakeTimers({ now: Date.parse('2026-12-24T12:00:00Z') });
    try {
      const latencyMs = 20_000;
      const pacingMs = modelPacingIntervalMs('gemini-4-hydrogen');
      const mock = createTimedMockGeminiClients({
        gateMs: 0,
        triageMs: 0,
        embedMs: 0,
        valueTrapMs: latencyMs,
      });
      const cache = new InMemoryCacheStore();

      const start = Date.now();
      const runPromise = runDailyUniverseSync({
        env: { GEMINI_ENABLED: 'true', GEMINI_API_KEY: 'test-key' },
        triggerSource: 'github_actions',
        stages: ['value_trap_refresh'],
        maxReportsRefresh: 3,
        geminiClients: mock.clients,
        cacheOverride: cache,
      });
      const record = await settleWithFakeTimers(runPromise);
      const elapsedMs = Date.now() - start;

      const metrics = mock.getMetrics();
      const hydrogenStarts = metrics.startTimesByModel.get('gemini-4-hydrogen') ?? [];

      expect(record.status).toBe('completed');
      expect(record.reportsRefreshed).toBe(3);
      // Fails if Stage 5 reverts to serial dispatch
      expect(metrics.maxConcurrentCalls).toBeGreaterThanOrEqual(2);
      // Every pair of hydrogen calls must respect MODEL_RATE_LIMITS spacing (13.2s)
      expect(hydrogenStarts).toHaveLength(3);
      for (let i = 1; i < hydrogenStarts.length; i += 1) {
        expect(hydrogenStarts[i] - hydrogenStarts[i - 1]).toBeGreaterThanOrEqual(pacingMs);
      }
      // Roughly 1 model latency (20s) + 2 pacing intervals (26.4s) = 46.4s vs 60s sequential
      const expectedMs = latencyMs + 2 * pacingMs;
      expect(elapsedMs).toBeGreaterThanOrEqual(expectedMs);
      expect(elapsedMs).toBeLessThan(3 * latencyMs);

      // Usage counter flushed at end of Stage 5
      const summary = await readModelUsageSummary(cache, ['gemini-4-hydrogen']);
      expect(summary[0].usedToday).toBe(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it('batches KV operations across 15 triaged articles (45 Gemini calls) to 1 hydration read + 1 flush write per key', async () => {
    vi.useFakeTimers({ now: Date.parse('2026-12-24T12:00:00Z') });
    try {
      const countingCache = new CountingCacheStore();
      const mock = createTimedMockGeminiClients({ gateMs: 50, triageMs: 50, embedMs: 50 });
      const articles = makeSyntheticArticles(15);

      const runPromise = runDailyUniverseSync({
        env: { GEMINI_ENABLED: 'true', GEMINI_API_KEY: 'test-key' },
        triggerSource: 'github_actions',
        stages: ['news_gemini'],
        geminiClients: mock.clients,
        cacheOverride: countingCache,
        syntheticNewsBatch: articles,
      });
      const record = await settleWithFakeTimers(runPromise);

      expect(record.status).toBe('completed');
      expect(record.newsClustersUpserted).toBe(15);

      // Zero KV increments (was 45 sequential GET+PUT pairs = 90 ops)
      expect(countingCache.incrementsByKey.size).toBe(0);

      const activeModels = ['gemini-decision-1', 'gemini-3.5-flash-lite', 'gemini-embedding-2'] as const;
      const expectedCallsByModel: Record<(typeof activeModels)[number], number> = {
        'gemini-decision-1': 15,
        'gemini-3.5-flash-lite': 15,
        // 15 unique texts are embedded in 1 multi-text batchEmbedContents call
        'gemini-embedding-2': 1,
      };
      for (const model of activeModels) {
        const usageKey = modelUsageKey(model);
        const pacingKey = modelPacingKey(model);

        // At most 2 KV ops (1 hydration read + 1 flush write) for each usage counter
        expect(countingCache.getsByKey.get(usageKey)).toBe(1);
        expect(countingCache.putsByKey.get(usageKey)).toBe(1);
        expect(countingCache.totalOpsForKey(usageKey)).toBe(2);

        // At most 2 KV ops (1 hydration read + 1 flush write) for each pacing slot
        expect(countingCache.getsByKey.get(pacingKey)).toBe(1);
        expect(countingCache.putsByKey.get(pacingKey)).toBe(1);
        expect(countingCache.totalOpsForKey(pacingKey)).toBe(2);
      }

      // Flushed usage summary accurately reflects gate/triage calls (15) and batched embed call (1)
      const summary = await readModelUsageSummary(countingCache.inner, [...activeModels]);
      for (const row of summary) {
        expect(row.usedToday).toBe(expectedCallsByModel[row.modelId as (typeof activeModels)[number]]);
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it('routes news triage through the Batch API orchestrator and falls back per article for missing items', async () => {
    vi.useFakeTimers({ now: Date.parse('2026-12-24T12:00:00Z') });
    try {
      const articles = makeSyntheticArticles(2);
      const triageOutput = {
        englishHeadline: 'Fallback Shell buyback',
        catalystType: 'buyback',
        sentimentScore: 0.7,
        fundamentalImpact: 'positive',
        aiSummaryBullets: ['Shell commenced a buyback.'],
        valueFactorAffected: 'shareholder_yield',
      };
      const triageCreate = vi.fn(async () => ({ output_text: JSON.stringify(triageOutput) }));
      let embedCalls = 0;
      const clients = {
        isLive: true,
        v1beta: {
          decisions: {
            create: vi.fn(async () => ({
              answers: {
                is_fundamental_catalyst: { type: 'noul', noul: 0.95, confidence: 0.9 },
                catalyst_priority: { type: 'choice', choice: 'high' },
              },
            })),
          },
        },
        v1: {
          interactions: { create: triageCreate },
          models: {
            embedContent: vi.fn(async ({ contents }: { contents: string[] }) => ({
              embeddings: contents.map(() => {
                const vec = embedCalls === 0 ? [1, 0, 0, 0] : [0, 1, 0, 0];
                embedCalls += 1;
                return { values: vec };
              }),
            })),
          },
        },
      } as unknown as GeminiClients;

      const runTriageBatch = vi.fn(async (items: Array<{ id: string }>) => ({
        status: 'completed' as const,
        modelId: 'gemini-3.5-flash-lite' as const,
        itemCount: items.length,
        outputs: new Map([
          [
            items[0].id,
            {
              englishHeadline: 'Batch Shell buyback',
              catalystType: 'buyback' as const,
              sentimentScore: 0.8,
              fundamentalImpact: 'positive' as const,
              aiSummaryBullets: ['Batched triage bullet.'],
              valueFactorAffected: 'shareholder_yield' as const,
            },
          ],
        ]),
        errors: [],
      }));
      const orchestrator = { runTriageBatch } as unknown as GeminiBatchOrchestrator;

      const runPromise = runDailyUniverseSync({
        env: { GEMINI_ENABLED: 'true', GEMINI_API_KEY: 'test-key' },
        triggerSource: 'github_actions',
        stages: ['news_gemini'],
        geminiClients: clients,
        cacheOverride: new InMemoryCacheStore(),
        syntheticNewsBatch: articles,
        triageBatchOrchestrator: orchestrator,
      });
      const record = await settleWithFakeTimers(runPromise);

      expect(record.status).toBe('completed');
      expect(runTriageBatch).toHaveBeenCalledTimes(1);
      expect(runTriageBatch.mock.calls[0][0].map((i: { id: string }) => i.id)).toEqual([
        'bench-art-1',
        'bench-art-2',
      ]);
      // Only the item missing from the batch response falls back to per-article triage.
      expect(triageCreate).toHaveBeenCalledTimes(1);
      expect(record.newsClustersUpserted).toBe(2);
      expect(record.newsGatedOut).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('falls back to per-article triage when the Batch API job exceeds its deadline', async () => {
    vi.useFakeTimers({ now: Date.parse('2026-12-24T12:00:00Z') });
    try {
      const articles = makeSyntheticArticles(2);
      const triageOutput = {
        englishHeadline: 'Deadline fallback Shell buyback',
        catalystType: 'buyback',
        sentimentScore: 0.7,
        fundamentalImpact: 'positive',
        aiSummaryBullets: ['Shell commenced a buyback.'],
        valueFactorAffected: 'shareholder_yield',
      };
      let triageCalls = 0;
      const triageCreate = vi.fn(async () => {
        const idx = triageCalls++;
        return {
          output_text: JSON.stringify({
            ...triageOutput,
            englishHeadline: `${triageOutput.englishHeadline} ${idx + 1}`,
            aiSummaryBullets: [`Shell commenced buyback tranche ${idx + 1}.`],
          }),
        };
      });
      const clients = {
        isLive: true,
        v1beta: {
          decisions: {
            create: vi.fn(async () => ({
              answers: {
                is_fundamental_catalyst: { type: 'noul', noul: 0.95, confidence: 0.9 },
                catalyst_priority: { type: 'choice', choice: 'high' },
              },
            })),
          },
        },
        v1: {
          interactions: { create: triageCreate },
          models: {
            embedContent: vi.fn(async ({ contents }: { contents: string[] }) => ({
              embeddings: contents.map((_, i) => ({ values: i === 0 ? [1, 0, 0, 0] : [0, 1, 0, 0] })),
            })),
          },
        },
      } as unknown as GeminiClients;

      const orchestrator = {
        runTriageBatch: vi.fn(() => new Promise(() => {})),
      } as unknown as GeminiBatchOrchestrator;

      const runPromise = runDailyUniverseSync({
        env: { GEMINI_ENABLED: 'true', GEMINI_API_KEY: 'test-key' },
        triggerSource: 'github_actions',
        stages: ['news_gemini'],
        geminiClients: clients,
        cacheOverride: new InMemoryCacheStore(),
        syntheticNewsBatch: articles,
        triageBatchOrchestrator: orchestrator,
        triageBatchDeadlineMs: 25,
      });
      const record = await settleWithFakeTimers(runPromise);

      expect(record.status).toBe('completed');
      expect(triageCreate).toHaveBeenCalledTimes(2);
      expect(record.newsClustersUpserted).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });
})
