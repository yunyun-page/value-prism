import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SEED_AS_OF_DATE, SEED_ECB_RATE_MAP } from '@/worker/db/fxFallback';
import { ALLOWED_COUNTRY_CODES } from '@/shared/allowlist';
import { REGION_GROUPS, VALUE_STYLE_TAGS } from '@/shared/types';
import { ValuePrismRepository } from '@/worker/db/repository';
import { createApp, type Env } from '@/worker/index';
import { clearAccessJwksCache } from '@/worker/lib/accessJwt';
import { deriveUserId, signSessionToken } from '@/worker/lib/auth';

function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function createDeterministicExternalFetchStub(): typeof fetch {
  return (async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url.includes('api.frankfurter.dev')) {
      return new Response(
        JSON.stringify({ base: 'USD', date: SEED_AS_OF_DATE, rates: SEED_ECB_RATE_MAP }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    throw new Error(`Unexpected external network fetch in api integration test: ${url}`);
  }) as typeof fetch;
}

beforeEach(() => {
  vi.stubGlobal('fetch', createDeterministicExternalFetchStub());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

async function createAccessTestIssuer(teamDomain = 'valueprism.cloudflareaccess.com', aud = 'vp-prod-aud') {
  const pair = await crypto.subtle.generateKey(
    {
      name: 'RSASSA-PKCS1-v1_5',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['sign', 'verify'],
  );
  const kid = 'vp-test-kid';
  const publicJwk = (await crypto.subtle.exportKey('jwk', pair.publicKey)) as JsonWebKey & { kid?: string };
  publicJwk.kid = kid;

  const signAssertion = async (claims: { email: string; name?: string; aud?: string[]; iss?: string; exp?: number }) => {
    const enc = new TextEncoder();
    const header = toBase64Url(enc.encode(JSON.stringify({ alg: 'RS256', kid, typ: 'JWT' })));
    const payload = toBase64Url(
      enc.encode(
        JSON.stringify({
          iss: claims.iss ?? `https://${teamDomain}`,
          aud: claims.aud ?? [aud],
          exp: claims.exp ?? Math.floor(Date.now() / 1000) + 300,
          email: claims.email,
          ...(claims.name ? { name: claims.name } : {}),
        }),
      ),
    );
    const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, enc.encode(`${header}.${payload}`));
    return `${header}.${payload}.${toBase64Url(new Uint8Array(sig))}`;
  };

  return { teamDomain, aud, publicJwk, signAssertion };
}

describe('Value Prism Hono Edge API Integration', () => {
  const app = createApp();

  it('GET /api/health confirms zero non-allowlisted equities and no secret leakage', async () => {
    const res = await app.request('/api/health');
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      status: string;
      universeAudit: { totalSecurities: number; nonAllowlistedCount: number; countriesCovered: number };
    };
    expect(body.status).toBe('ok');
    expect(body.universeAudit.totalSecurities).toBe(45);
    expect(body.universeAudit.countriesCovered).toBe(23);
    expect(body.universeAudit.nonAllowlistedCount).toBe(0);
  });

  it('GET /api/pulse returns 7 anchor ETFs, 6 exchange clocks, treemap, and AI briefing', async () => {
    const res = await app.request('/api/pulse');
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      etfs: unknown[];
      exchangeSessions: unknown[];
      treemapSecurities: unknown[];
      briefing: { aiProvenance: { regulation: string } };
    };
    expect(body.etfs).toHaveLength(7);
    expect(body.exchangeSessions).toHaveLength(6);
    expect(body.treemapSecurities).toHaveLength(45);
    expect(body.briefing.aiProvenance.regulation).toBe('EU_AI_ACT_ART_50');
  });

  it('GET /api/search finds developed equities by name, ticker, or FIGI', async () => {
    const res = await app.request('/api/search?q=toyota');
    expect(res.status).toBe(200);
    const body = (await res.json()) as { engine: string; hits: Array<{ primaryTicker: string; countryCode: string }> };
    expect(body.engine).toBe('in-memory');
    expect(body.hits.some((h) => h.primaryTicker === '7203' && h.countryCode === 'JP')).toBe(true);

    const figiRes = await app.request('/api/search?q=BBG001S5V8V9');
    const figiBody = (await figiRes.json()) as { hits: Array<{ shareClassFigi: string }> };
    expect(figiBody.hits[0]?.shareClassFigi).toBe('BBG001S5V8V9');
  });

  it('GET /api/search in D1 mode uses bounded FTS5 queries without full-table scans', async () => {
    const recorded: Array<{ sql: string; params: unknown[] }> = [];
    const makeStmt = (sql: string, params: unknown[] = []): D1PreparedStatement =>
      ({
        bind: (...args: unknown[]) => makeStmt(sql, args),
        first: async () => {
          recorded.push({ sql, params });
          if (sql.includes('AS sec_cnt')) return { sec_cnt: 45, fts_cnt: 45, fil_cnt: 1, fil_fts_cnt: 1 };
          return null;
        },
        all: async () => {
          recorded.push({ sql, params });
          if (sql.includes('FROM anchor_etfs')) {
            return {
              results: [
                {
                  id: 'etf-iwvl',
                  ticker: 'IWVL',
                  name: 'iShares Edge MSCI World Value Factor UCITS ETF',
                  issuer: 'BlackRock iShares',
                  index_name: 'MSCI World Enhanced Value Index',
                  region_scope: 'Global Developed',
                  ter_pct: 0.3,
                  rebalance_freq: 'Semi-Annual',
                  strategy_type: 'Multi-Factor Value',
                  aum_billions_usd: 4.5,
                  holdings_count: 400,
                  weighted_pe: 11.2,
                  weighted_pb: 1.4,
                  price_usd: 45.2,
                  day_change_pct: 0.4,
                  last_synced_at: '2026-12-20T00:00:00Z',
                },
              ],
              success: true,
              meta: {},
            };
          }
          if (sql.includes('FROM securities_fts')) {
            return { results: [{ security_id: 'sec-toyota' }], success: true, meta: {} };
          }
          if (sql.includes('FROM securities')) {
            return {
              results: [
                {
                  id: 'sec-toyota',
                  share_class_figi: 'BBG001S5T8T1',
                  isin: 'JP3633400001',
                  name: 'Toyota Motor Corporation',
                  country_code: 'JP',
                  gics_sector: 'Consumer Discretionary',
                  etf_overlap_count: 5,
                  piotroski_f_score: 7,
                },
              ],
              success: true,
              meta: {},
            };
          }
          if (sql.includes('FROM exchange_listings')) {
            return {
              results: [{ security_id: 'sec-toyota', local_ticker: '7203', mic: 'XTKS', is_primary: 1 }],
              success: true,
              meta: {},
            };
          }
          return { results: [], success: true, meta: {} };
        },
        run: async () => {
          recorded.push({ sql, params });
          return { results: [], success: true, meta: {} };
        },
      }) as unknown as D1PreparedStatement;

    const spyDb = {
      prepare: (sql: string) => makeStmt(sql),
      batch: async (stmts: D1PreparedStatement[]) => Promise.all(stmts.map((s) => s.run())),
    } as unknown as NonNullable<Env['DB']>;

    const res = await app.request('/api/search?q=toyota&limit=6', undefined, { DB: spyDb } as Env);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      query: string;
      count: number;
      engine: string;
      hits: Array<{
        securityId: string;
        primaryTicker: string;
        primaryMic: string;
        countryCode: string;
      }>;
      etfHits: Array<{ ticker: string }>;
    };
    expect(body.engine).toBe('d1-fts5');
    expect(body.query).toBe('toyota');
    expect(body.count).toBe(1);
    expect(body.hits[0]).toMatchObject({
      securityId: 'sec-toyota',
      primaryTicker: '7203',
      primaryMic: 'XTKS',
      countryCode: 'JP',
    });
    expect(body.etfHits).toEqual([]);
    expect(recorded.some((q) => /SELECT \* FROM securities/i.test(q.sql))).toBe(false);
    expect(recorded.some((q) => /SELECT \* FROM exchange_listings/i.test(q.sql))).toBe(false);
    const ftsQuery = recorded.find((q) =>
      q.sql.includes('FROM securities_fts WHERE securities_fts MATCH ? LIMIT ?'),
    );
    expect(ftsQuery?.params).toEqual(['"toyota"*', 6]);
  });

  it('GET /api/screener filters by country, F-Score, and converts GBX to USD', async () => {
    const res = await app.request('/api/screener?countries=GB&minFScore=6&currency=USD');
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      currency: string;
      rows: Array<{ countryCode: string; piotroskiFScore: number; displayCurrency: string; normalizedGbpPrice?: number }>;
    };
    expect(body.currency).toBe('USD');
    expect(body.rows.length).toBeGreaterThanOrEqual(2);
    for (const row of body.rows) {
      expect(row.countryCode).toBe('GB');
      expect(row.piotroskiFScore).toBeGreaterThanOrEqual(6);
      expect(row.displayCurrency).toBe('USD');
      expect(row.normalizedGbpPrice).toBeGreaterThan(0);
    }
  });

  it('GET /api/stocks/:figi and /bars return Shell multi-listings and strictly ascending UTC-second bars', async () => {
    const detailRes = await app.request('/api/stocks/BBG001S5V8V9');
    expect(detailRes.status).toBe(200);
    const detail = (await detailRes.json()) as {
      security: { name: string };
      listings: unknown[];
      valueTrapReport: { thesisStatus: string };
    };
    expect(detail.security.name).toBe('Shell plc');
    expect(detail.listings.length).toBe(3);
    expect(detail.valueTrapReport.thesisStatus).toBe('strengthening');

    const barsRes = await app.request('/api/stocks/BBG001S5V8V9/bars?range=6M');
    expect(barsRes.status).toBe(200);
    const barsBody = (await barsRes.json()) as {
      bars: Array<{ timestampSec: number }>;
      markers: Array<{ time: number }>;
    };
    expect(barsBody.bars.length).toBeGreaterThan(100);
    for (let i = 1; i < barsBody.bars.length; i += 1) {
      expect(barsBody.bars[i].timestampSec).toBeGreaterThan(barsBody.bars[i - 1].timestampSec);
      expect(barsBody.bars[i].timestampSec).toBeLessThan(9_999_999_999);
    }
  });

  it('GET /api/stocks/:figi/bars?before= paginates older history with hasMore and rejects invalid cursors', async () => {
    const fullRes = await app.request('/api/stocks/BBG001S5V8V9/bars?range=1Y');
    expect(fullRes.status).toBe(200);
    const fullBody = (await fullRes.json()) as {
      bars: Array<{ timestampSec: number }>;
      hasMore?: boolean;
    };
    expect(fullBody.bars.length).toBe(180);
    expect(fullBody.hasMore).toBeUndefined();

    const lastTs = fullBody.bars[fullBody.bars.length - 1].timestampSec;
    const olderRes = await app.request(`/api/stocks/BBG001S5V8V9/bars?range=1Y&before=${lastTs}`);
    expect(olderRes.status).toBe(200);
    const olderBody = (await olderRes.json()) as {
      bars: Array<{ timestampSec: number }>;
      sma20: Array<{ timestampSec: number }>;
      hasMore?: boolean;
      benchmarkSeries?: unknown;
    };
    expect(olderBody.bars).toHaveLength(120);
    expect(olderBody.hasMore).toBe(true);
    expect(olderBody.benchmarkSeries).toBeNull();
    expect(olderBody.bars[olderBody.bars.length - 1].timestampSec).toBeLessThan(lastTs);
    for (let i = 1; i < olderBody.bars.length; i += 1) {
      expect(olderBody.bars[i].timestampSec).toBeGreaterThan(olderBody.bars[i - 1].timestampSec);
    }
    expect(olderBody.sma20.every((p) => p.timestampSec <= olderBody.bars[olderBody.bars.length - 1].timestampSec)).toBe(true);

    const earliestTs = fullBody.bars[0].timestampSec;
    const exhaustedRes = await app.request(`/api/stocks/BBG001S5V8V9/bars?range=1Y&before=${earliestTs}`);
    expect(exhaustedRes.status).toBe(200);
    const exhaustedBody = (await exhaustedRes.json()) as {
      bars: Array<{ timestampSec: number }>;
      hasMore?: boolean;
    };
    expect(exhaustedBody.bars).toEqual([]);
    expect(exhaustedBody.hasMore).toBe(false);

    const invalidRes = await app.request('/api/stocks/BBG001S5V8V9/bars?before=0');
    expect(invalidRes.status).toBe(400);
  });

  it('GET /api/etfs and /api/wire return ETF comparison matrix, diffs, and filings', async () => {
    const etfsRes = await app.request('/api/etfs');
    expect(etfsRes.status).toBe(200);
    const etfsBody = (await etfsRes.json()) as {
      etfs: unknown[];
      consensusHoldings: unknown[];
      rebalancingDiffs: unknown[];
    };
    expect(etfsBody.etfs).toHaveLength(7);
    expect(etfsBody.consensusHoldings.length).toBeGreaterThan(0);
    expect(etfsBody.rebalancingDiffs.length).toBeGreaterThan(0);

    const ribbonRes = await app.request('/api/anchor-etfs');
    expect(ribbonRes.status).toBe(200);
    const ribbonBody = (await ribbonRes.json()) as {
      etfs: Array<Record<string, unknown>>;
    };
    expect(ribbonBody.etfs).toHaveLength(7);
    for (const row of ribbonBody.etfs) {
      expect(Object.keys(row).sort()).toEqual(['dayChangePct', 'name', 'priceUsd', 'ticker', 'weightedPe']);
    }

    const etfDetailRes = await app.request('/api/etfs/IWVL');
    expect(etfDetailRes.status).toBe(200);
    const etfDetail = (await etfDetailRes.json()) as {
      etf: { ticker: string };
      holdings: unknown[];
      sectorBreakdown: unknown[];
      countryBreakdown: unknown[];
    };
    expect(etfDetail.etf.ticker).toBe('IWVL');
    expect(etfDetail.holdings.length).toBeGreaterThan(20);
    expect(etfDetail.sectorBreakdown.length).toBeGreaterThan(0);
    expect(etfDetail.countryBreakdown.length).toBeGreaterThan(0);

    const missingEtf = await app.request('/api/etfs/UNKNOWN');
    expect(missingEtf.status).toBe(404);

    const wireRes = await app.request('/api/wire?regime=JP_EDINET');
    expect(wireRes.status).toBe(200);
    const wireBody = (await wireRes.json()) as { filings: Array<{ regime: string }> };
    expect(wireBody.filings.length).toBeGreaterThan(0);
    expect(wireBody.filings.every((f) => f.regime === 'JP_EDINET')).toBe(true);

    // Bounded payload: limit truncates each list, totals report the full filtered counts.
    const limitedRes = await app.request('/api/wire?limit=1');
    expect(limitedRes.status).toBe(200);
    const limitedBody = (await limitedRes.json()) as {
      news: unknown[];
      filings: unknown[];
      newsTotal: number;
      filingsTotal: number;
    };
    expect(limitedBody.news.length).toBeLessThanOrEqual(1);
    expect(limitedBody.filings.length).toBeLessThanOrEqual(1);
    expect(limitedBody.newsTotal).toBeGreaterThanOrEqual(limitedBody.news.length);
    expect(limitedBody.filingsTotal).toBeGreaterThanOrEqual(limitedBody.filings.length);
    expect(limitedBody.newsTotal).toBeGreaterThan(1);

    const badLimitRes = await app.request('/api/wire?limit=0');
    expect(badLimitRes.status).toBe(400);
  });

  it('interactive Copilot and forensic-audit endpoints are removed (404), watchlist still works', async () => {
    const copilotRes = await app.request('/api/copilot', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ figi: 'BBG001S5V8V9', query: 'Evaluate Shell', mode: 'standard', enableGrounding: false }),
    });
    expect(copilotRes.status).toBe(404);

    const forensicRes = await app.request('/api/stocks/BBG001S5V8V9/forensic-audit', { method: 'POST' });
    expect(forensicRes.status).toBe(404);

    const loginRes = await app.request('/api/auth/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'tester@valueprism.app', displayName: 'Tester', tier: 'free' }),
    });
    expect(loginRes.status).toBe(200);
    const cookieHeader = (loginRes.headers.get('set-cookie') ?? '').split(';')[0];

    const wlRes = await app.request('/api/watchlist/BBG001S5V8V9', { method: 'POST', headers: { cookie: cookieHeader } });
    expect(wlRes.status).toBe(200);
  });

  it('GET /api/sync/status is read-only; batch triggers no longer exist on the Worker', async () => {
    const statusRes = await app.request('/api/sync/status');
    expect(statusRes.status).toBe(200);
    const statusBody = (await statusRes.json()) as {
      cronSchedule: string;
      stages: string[];
      adapters: Record<string, string>;
    };
    expect(statusBody.cronSchedule).toBe('0 6 * * 1-5');
    expect(statusBody.stages).toHaveLength(7);
    // GitHub Actions runs the pipeline and writes D1/KV directly; with no
    // recorded run on this fresh in-memory instance the adapters report the
    // Actions executor / seeded fallbacks rather than Worker env keys.
    expect(statusBody.adapters.marketData).toBe('github-actions-batch');
    expect(statusBody.adapters.fx).toBe('frankfurter-ecb-live');

    // The old HTTP trigger endpoints are gone (404), token or not: batches
    // are executed by scripts/run-sync-direct.ts on the Actions runner.
    for (const path of ['/api/jobs/sync', '/api/jobs/ingest-holdings']) {
      const res = await app.request(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-sync-token': 'wrong-token' },
        body: JSON.stringify({ stages: ['fx_ecb'] }),
      });
      expect(res.status, path).toBe(404);
    }
  });

  it('GET /api/sync/health reports per-source status and last sync time without leaking secrets or caching', async () => {
    // Batch/provider keys are no longer Worker env at all: even if a stale
    // binding carried them, the handler must ignore and never echo them.
    const res = await app.request('/api/sync/health', undefined, {
      GEMINI_ENABLED: 'false',
      TWELVE_DATA_API_KEY: 'twelve-secret-marker',
      MARKETAUX_API_KEY: 'marketaux-secret-marker',
    } as unknown as Env);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toContain('no-store');
    expect(res.headers.get('x-cache')).toBeNull();

    const text = await res.text();
    expect(text).not.toContain('twelve-secret-marker');
    expect(text).not.toContain('marketaux-secret-marker');

    const body = JSON.parse(text) as {
      checkedAt: string;
      overallStatus: string;
      sources: Array<{
        id: string;
        status: string;
        configured: boolean;
        lastSyncAt: string | null;
        lastAttemptAt: string | null;
        evidenceAt: string | null;
      }>;
      summary: { total: number };
      latestRun: unknown;
      recentRuns: unknown[];
    };
    expect(Number.isNaN(Date.parse(body.checkedAt))).toBe(false);
    expect(['operational', 'degraded', 'outage', 'unknown']).toContain(body.overallStatus);
    expect(body.summary.total).toBe(body.sources.length);
    expect(body.summary.total).toBeGreaterThanOrEqual(10);

    const ids = body.sources.map((s) => s.id);
    for (const expectedId of ['fx_ecb', 'quotes', 'etf_holdings', 'sec_edgar', 'japan_edinet', 'marketaux_news', 'gemini', 'value_trap_refresh', 'daily_briefing', 'openfigi', 'storage_d1', 'storage_kv']) {
      expect(ids, `missing source ${expectedId}`).toContain(expectedId);
    }
    for (const source of body.sources) {
      expect(source).toHaveProperty('lastSyncAt');
      expect(source).toHaveProperty('lastAttemptAt');
      expect(source).toHaveProperty('evidenceAt');
      expect(source).toHaveProperty('configured');
    }
    // No batch run has executed in this in-memory instance yet.
    expect(body.latestRun).toBeNull();
    expect(body.recentRuns).toEqual([]);
    expect(body.sources.find((s) => s.id === 'fx_ecb')?.lastSyncAt).toBeNull();
    // Disabled Gemini must be reported as not configured, never operational.
    expect(body.sources.find((s) => s.id === 'gemini')?.status).toBe('not_configured');
  });

  it('GET /api/sync/health stays available (degraded storage) when D1 evidence queries fail', async () => {
    const explodingDb = {
      prepare: () => {
        throw new Error('boom-secret-marker');
      },
    } as unknown as NonNullable<Env['DB']>;
    const res = await app.request('/api/sync/health', undefined, { DB: explodingDb } as Env);
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).not.toContain('boom-secret-marker');
    const body = JSON.parse(text) as {
      sources: Array<{ id: string; status: string }>;
    };
    expect(body.sources.find((s) => s.id === 'storage_d1')?.status).toBe('error');
  });

  it('GET /api/sync/status degrades gracefully when the KV sync:latest entry is corrupt JSON', async () => {
    const corruptKv = {
      get: async () => '{corrupt-json',
      put: async () => {},
      delete: async () => {},
      list: async () => ({ keys: [], list_complete: true, cacheStatus: null }),
    } as unknown as NonNullable<Env['VALUE_PRISM_KV']>;
    const res = await app.request('/api/sync/status', undefined, { VALUE_PRISM_KV: corruptKv } as Env);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { latestRun: unknown; recentRuns: unknown[] };
    // Falls back to recorded runs (or null) instead of a 500 from JSON.parse.
    expect(body.latestRun).toEqual(body.recentRuns[0] ?? null);
  });

  it('ValuePrismRepository.getSyncEvidence executes 9 combined queries in 1 db.batch call for populated and empty tables', async () => {
    const createEvidenceSpyDb = (mode: 'populated' | 'empty') => {
      const batchCalls: string[][] = [];
      const standaloneQueriesAfterInit: string[] = [];
      let initDone = false;

      const resolveQuery = (sql: string): Record<string, unknown>[] => {
        if (sql.includes('FROM fx_rates')) {
          return [mode === 'populated' ? { v: '2026-12-23', c: 12 } : { v: null, c: 0 }];
        }
        if (sql.includes('FROM news_event_clusters')) {
          return [mode === 'populated' ? { v: '2026-12-23T14:30:00Z', c: 24 } : { v: null, c: 0 }];
        }
        if (sql.includes('FROM etf_holding_snapshots')) {
          return [mode === 'populated' ? { v: '2026-12-22', c: 310 } : { v: null, c: 0 }];
        }
        if (sql.includes('FROM anchor_etfs')) {
          return [mode === 'populated' ? { v: '2026-12-23T06:15:00Z' } : { v: null }];
        }
        if (sql.includes('FROM securities')) {
          return [mode === 'populated' ? { v: '2026-12-23T06:20:00Z', c: 45 } : { v: null, c: 0 }];
        }
        if (sql.includes('FROM daily_briefings')) {
          return [mode === 'populated' ? { v: '2026-12-23' } : { v: null }];
        }
        if (sql.includes('FROM value_trap_reports')) {
          return [mode === 'populated' ? { v: '2026-12-23T06:25:00Z', c: 18 } : { v: null, c: 0 }];
        }
        if (sql.includes('FROM regulatory_filings')) {
          return mode === 'populated'
            ? [
                { regime: 'SEC_EDGAR', v: '2026-12-22T20:00:00Z', c: 11 },
                { regime: 'JP_EDINET', v: '2026-12-23T01:00:00Z', c: 6 },
              ]
            : [];
        }
        if (sql.includes('FROM exchange_listings')) {
          return [mode === 'populated' ? { c: 58 } : { c: 0 }];
        }
        return [];
      };

      const makeStmt = (sql: string) =>
        ({
          _sql: sql,
          bind: () => makeStmt(sql),
          first: async () => {
            if (sql.includes('sec_cnt') && sql.includes('fts_cnt')) {
              initDone = true;
              return { sec_cnt: 999, fts_cnt: 999, fil_cnt: 1, fil_fts_cnt: 1 };
            }
            if (initDone) standaloneQueriesAfterInit.push(sql);
            return resolveQuery(sql)[0] ?? null;
          },
          all: async () => {
            if (initDone) standaloneQueriesAfterInit.push(sql);
            return { results: resolveQuery(sql), success: true, meta: {} };
          },
          run: async () => ({ results: [], success: true, meta: {} }),
        }) as unknown as D1PreparedStatement & { _sql: string };

      const db = {
        prepare: (sql: string) => makeStmt(sql),
        batch: async (stmts: Array<D1PreparedStatement & { _sql?: string }>) => {
          const sqls = stmts.map((s) => s._sql ?? '');
          batchCalls.push(sqls);
          return sqls.map((sql) => ({
            results: resolveQuery(sql),
            success: true,
            meta: {},
          }));
        },
      } as unknown as NonNullable<Env['DB']>;

      return { db, batchCalls, standaloneQueriesAfterInit };
    };

    const populated = createEvidenceSpyDb('populated');
    const populatedEvidence = await new ValuePrismRepository(populated.db).getSyncEvidence();
    expect(populated.batchCalls).toHaveLength(1);
    expect(populated.batchCalls[0]).toHaveLength(9);
    expect(populated.standaloneQueriesAfterInit).toHaveLength(0);
    expect(populatedEvidence).toEqual({
      fxAsOfDate: '2026-12-23',
      latestFilingAtByRegime: {
        SEC_EDGAR: '2026-12-22T20:00:00Z',
        JP_EDINET: '2026-12-23T01:00:00Z',
      },
      filingCountByRegime: {
        SEC_EDGAR: 11,
        JP_EDINET: 6,
      },
      latestNewsAt: '2026-12-23T14:30:00Z',
      latestHoldingAsOf: '2026-12-22',
      latestEtfSyncedAt: '2026-12-23T06:15:00Z',
      latestSecurityUpdatedAt: '2026-12-23T06:20:00Z',
      latestBriefingAsOf: '2026-12-23',
      latestValueTrapAt: '2026-12-23T06:25:00Z',
      counts: {
        securities: 45,
        listings: 58,
        holdings: 310,
        filings: 17,
        newsClusters: 24,
        fxRates: 12,
        valueTrapReports: 18,
      },
    });

    const empty = createEvidenceSpyDb('empty');
    const emptyEvidence = await new ValuePrismRepository(empty.db).getSyncEvidence();
    expect(empty.batchCalls).toHaveLength(1);
    expect(empty.batchCalls[0]).toHaveLength(9);
    expect(empty.standaloneQueriesAfterInit).toHaveLength(0);
    expect(emptyEvidence).toEqual({
      fxAsOfDate: null,
      latestFilingAtByRegime: {},
      filingCountByRegime: {},
      latestNewsAt: null,
      latestHoldingAsOf: null,
      latestEtfSyncedAt: null,
      latestSecurityUpdatedAt: null,
      latestBriefingAsOf: null,
      latestValueTrapAt: null,
      counts: {
        securities: 0,
        listings: 0,
        holdings: 0,
        filings: 0,
        newsClusters: 0,
        fxRates: 0,
        valueTrapReports: 0,
      },
    });
  });

  it('GET /api/sync/status and GET /api/sync/health start readMarketDataQuota KV reads before D1 queries resolve', async () => {
    const createDeferred = () => {
      let resolve!: () => void;
      const promise = new Promise<void>((r) => {
        resolve = r;
      });
      return { promise, resolve };
    };

    const sampleSyncRunRow = {
      id: 'run-parallel-test',
      trigger_source: 'github-actions',
      status: 'ok',
      started_at: '2026-12-23T06:00:00Z',
      completed_at: '2026-12-23T06:05:00Z',
      fx_updated: 12,
      quotes_updated: 45,
      news_ingested: 20,
      news_gated_out: 4,
      news_clusters_upserted: 16,
      filings_upserted: 5,
      briefings_updated: 1,
      reports_refreshed: 3,
      allowlist_rejected: 0,
      step_summary_json: JSON.stringify([{ stage: 'fx_ecb', status: 'ok', detail: 'ok', durationMs: 120 }]),
    };

    // 1. Verify /api/sync/status initiates KV reads (sync:latest + quota keys) while D1 is pending
    {
      const d1Started = createDeferred();
      const releaseD1 = createDeferred();
      const kvGets: string[] = [];

      const spyKv = {
        get: async (key: string) => {
          kvGets.push(key);
          if (key.startsWith('quota:twelvedata:day:')) return '15';
          if (key.startsWith('quota:twelvedata:min:')) return '3';
          if (key === 'twelvedata:restricted_list') return '["XTKS"]';
          return null;
        },
        put: async () => {},
        delete: async () => {},
        list: async () => ({ keys: [], list_complete: true, cacheStatus: null }),
      } as unknown as NonNullable<Env['VALUE_PRISM_KV']>;

      const makeStmt = (sql: string) =>
        ({
          bind: () => makeStmt(sql),
          first: async () => {
            if (sql.includes('sec_cnt') && sql.includes('fts_cnt')) {
              return { sec_cnt: 999, fts_cnt: 999, fil_cnt: 1, fil_fts_cnt: 1 };
            }
            return null;
          },
          all: async () => {
            if (sql.includes('FROM sync_runs')) {
              d1Started.resolve();
              await releaseD1.promise;
              return { results: [sampleSyncRunRow], success: true, meta: {} };
            }
            return { results: [], success: true, meta: {} };
          },
          run: async () => ({ results: [], success: true, meta: {} }),
        }) as unknown as D1PreparedStatement;

      const spyDb = {
        prepare: (sql: string) => makeStmt(sql),
        batch: async () => [],
      } as unknown as NonNullable<Env['DB']>;

      const resPromise = app.request('/api/sync/status', undefined, {
        DB: spyDb,
        VALUE_PRISM_KV: spyKv,
      } as Env);

      await d1Started.promise;
      await Promise.resolve();

      // Quota KV reads and sync:latest must already have been dispatched before D1 resolves
      expect(kvGets).toContain('sync:latest');
      expect(kvGets).toContain('twelvedata:restricted_list');
      expect(kvGets.some((k) => k.startsWith('quota:twelvedata:day:'))).toBe(true);
      expect(kvGets.some((k) => k.startsWith('quota:twelvedata:min:'))).toBe(true);

      releaseD1.resolve();
      const res = await resPromise;
      expect(res.status).toBe(200);
      const body = (await res.json()) as {
        marketDataQuota: { dailyUsed: number; minuteUsed: number; restrictedExchanges: string[] };
        recentRuns: Array<{ id: string }>;
      };
      expect(body.marketDataQuota).toMatchObject({
        dailyUsed: 15,
        minuteUsed: 3,
        restrictedExchanges: ['XTKS'],
      });
      expect(body.recentRuns).toHaveLength(1);
    }

    // 2. Verify /api/sync/health initiates quota KV reads while D1 is pending, runs 1 batch of 9 queries,
    //    and skips fallback sync:latest KV read when sync_runs already has rows
    {
      const runsStarted = createDeferred();
      const batchStarted = createDeferred();
      const releaseD1 = createDeferred();
      const kvGets: string[] = [];
      const batchSizes: number[] = [];

      const spyKv = {
        get: async (key: string) => {
          kvGets.push(key);
          if (key.startsWith('quota:twelvedata:day:')) return '22';
          if (key.startsWith('quota:twelvedata:min:')) return '1';
          if (key === 'twelvedata:restricted_list') return '[]';
          return null;
        },
        put: async () => {},
        delete: async () => {},
        list: async () => ({ keys: [], list_complete: true, cacheStatus: null }),
      } as unknown as NonNullable<Env['VALUE_PRISM_KV']>;

      const makeStmt = (sql: string) =>
        ({
          _sql: sql,
          bind: () => makeStmt(sql),
          first: async () => {
            if (sql.includes('sec_cnt') && sql.includes('fts_cnt')) {
              return { sec_cnt: 999, fts_cnt: 999, fil_cnt: 1, fil_fts_cnt: 1 };
            }
            return null;
          },
          all: async () => {
            if (sql.includes('FROM sync_runs')) {
              runsStarted.resolve();
              await releaseD1.promise;
              return { results: [sampleSyncRunRow], success: true, meta: {} };
            }
            return { results: [], success: true, meta: {} };
          },
          run: async () => ({ results: [], success: true, meta: {} }),
        }) as unknown as D1PreparedStatement & { _sql: string };

      const spyDb = {
        prepare: (sql: string) => makeStmt(sql),
        batch: async (stmts: Array<D1PreparedStatement & { _sql?: string }>) => {
          batchSizes.push(stmts.length);
          batchStarted.resolve();
          await releaseD1.promise;
          return stmts.map((s) => {
            if (s._sql?.includes('FROM regulatory_filings')) {
              return { results: [{ regime: 'SEC_EDGAR', v: '2026-12-23T00:00:00Z', c: 4 }], success: true, meta: {} };
            }
            return { results: [{ v: '2026-12-23', c: 10 }], success: true, meta: {} };
          });
        },
      } as unknown as NonNullable<Env['DB']>;

      const resPromise = app.request('/api/sync/health', undefined, {
        DB: spyDb,
        VALUE_PRISM_KV: spyKv,
      } as Env);

      await Promise.all([runsStarted.promise, batchStarted.promise]);
      await Promise.resolve();

      // Quota KV reads must have started before D1 resolves; sync:latest must not be read eagerly
      expect(kvGets).toContain('twelvedata:restricted_list');
      expect(kvGets.some((k) => k.startsWith('quota:twelvedata:day:'))).toBe(true);
      expect(kvGets.some((k) => k.startsWith('quota:twelvedata:min:'))).toBe(true);
      expect(kvGets).not.toContain('sync:latest');

      releaseD1.resolve();
      const res = await resPromise;
      expect(res.status).toBe(200);
      expect(res.headers.get('cache-control')).toContain('no-store');
      expect(batchSizes).toEqual([9]);
      expect(kvGets).not.toContain('sync:latest');
    }
  });
});

describe('Screener watchlistOnly boolean handling (regression: "false" must not filter)', () => {
  const app = createApp();

  it('treats watchlistOnly=false as a plain public query for anonymous and signed-in users', async () => {
    // Anonymous: previously z.coerce.boolean() turned "false" into true -> empty watchlist result.
    const anon = await app.request('/api/screener?watchlistOnly=false');
    expect(anon.status).toBe(200);
    const anonBody = (await anon.json()) as { rows: unknown[]; totalCount: number };
    expect(anonBody.rows.length).toBeGreaterThan(0);
    expect(anonBody.totalCount).toBeGreaterThan(0);

    // Signed in with one watchlist item: =false returns the universe, =true only the watchlist.
    const loginRes = await app.request('/api/auth/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'wl-false@valueprism.app', displayName: 'WL', tier: 'free' }),
    });
    const cookie = (loginRes.headers.get('set-cookie') ?? '').split(';')[0];
    await app.request('/api/watchlist/BBG001S5V8V9', { method: 'POST', headers: { cookie } });

    const falseRes = await app.request('/api/screener?watchlistOnly=false', { headers: { cookie } });
    const falseBody = (await falseRes.json()) as { totalCount: number };
    expect(falseBody.totalCount).toBeGreaterThan(1);

    const trueRes = await app.request('/api/screener?watchlistOnly=true', { headers: { cookie } });
    const trueBody = (await trueRes.json()) as { rows: Array<{ shareClassFigi: string }>; totalCount: number };
    expect(trueBody.totalCount).toBe(1);
    expect(trueBody.rows[0]?.shareClassFigi).toBe('BBG001S5V8V9');
  });
});

describe('Production Security Hardening (fail-closed guards)', () => {
  const app = createApp();

  it('applies security headers to worker-generated /api responses', async () => {
    const res = await app.request('/api/health');
    expect(res.status).toBe(200);
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('x-frame-options')).toBe('DENY');
    expect(res.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
    expect(res.headers.get('cross-origin-opener-policy')).toBe('same-origin');
    const csp = res.headers.get('content-security-policy') ?? '';
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain('frame-ancestors');
  });

  it('fails closed on POST /api/auth/session when production runs without SESSION_SECRET', async () => {
    const res = await app.request(
      '/api/auth/session',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'tester@valueprism.app', displayName: 'Tester', tier: 'free' }),
      },
      { ENVIRONMENT: 'production' },
    );
    expect(res.status).toBe(503);
    const body = (await res.json()) as { code: string };
    expect(body.code).toBe('SESSION_SECRET_REQUIRED');
  });

  it('clears the session cookie with the Secure flag in production', async () => {
    const res = await app.request(
      '/api/auth/session',
      { method: 'DELETE' },
      { ENVIRONMENT: 'production', SESSION_SECRET: 'production-session-secret' },
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('set-cookie')).toContain('; Secure');
    expect(res.headers.get('set-cookie')).toContain('Max-Age=0');
  });

  it('invalidates dev-fallback-secret sessions when production runs without SESSION_SECRET', async () => {
    // Token forged with the local development fallback secret (the pre-hardening attack vector).
    const forgedToken = await signSessionToken(
      { userId: 'usr-pro-attacker', email: 'attacker@valueprism.app', displayName: 'Attacker', tier: 'pro' },
    );
    const res = await app.request(
      '/api/auth/me',
      { headers: { cookie: `vp_session=${encodeURIComponent(forgedToken)}` } },
      { ENVIRONMENT: 'production' },
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { authenticated: boolean };
    expect(body.authenticated).toBe(false);
  });

  it('rejects unauthenticated POST /api/auth/session in production without minting cookies, overwriting users, or leaking PRO_TIER_EMAILS', async () => {
    // Seed victim watchlist item via a legitimate pre-existing session.
    const victimEmail = 'victim@example.com';
    const victimUserId = await deriveUserId(victimEmail);
    const victimToken = await signSessionToken(
      { userId: victimUserId, email: victimEmail, displayName: 'Victim User', tier: 'pro' },
      'test-production-session-secret',
    );
    const seedWl = await app.request(
      '/api/watchlist/BBG001S5V8V9',
      {
        method: 'POST',
        headers: { cookie: `vp_session=${encodeURIComponent(victimToken)}` },
      },
      { ENVIRONMENT: 'production', SESSION_SECRET: 'test-production-session-secret' },
    );
    expect(seedWl.status).toBe(200);

    // Track D1 statements to ensure unauthenticated calls never touch the users table.
    const executedSql: string[] = [];
    const spyDb = {
      prepare: (sql: string) => {
        executedSql.push(sql);
        return {
          bind: () => ({
            run: async () => ({ success: true }),
            all: async () => ({ results: [] }),
            first: async () => null,
          }),
          run: async () => ({ success: true }),
          all: async () => ({ results: [] }),
          first: async () => null,
        };
      },
      exec: async () => ({ count: 0, duration: 0 }),
    } as unknown as NonNullable<Env['DB']>;

    const unauthRes = await app.fetch(
      new Request('http://localhost/api/auth/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: victimEmail, displayName: 'marker-takeover', tier: 'pro' }),
      }),
      {
        ENVIRONMENT: 'production',
        SESSION_SECRET: 'test-production-session-secret',
        PRO_TIER_EMAILS: victimEmail,
        DB: spyDb,
      },
    );
    expect([401, 403]).toContain(unauthRes.status);
    expect(unauthRes.headers.get('set-cookie')).toBeNull();
    const unauthBody = (await unauthRes.json()) as Record<string, unknown>;
    expect(unauthBody.code).toBe('IDENTITY_REQUIRED');
    // Must never leak PRO_TIER_EMAILS membership via tierDowngraded.
    expect(unauthBody).not.toHaveProperty('tierDowngraded');
    // Must never execute user upserts for unauthenticated callers.
    expect(executedSql.some((s) => /INSERT.*INTO\s+users/i.test(s))).toBe(false);

    // Without a minted session cookie, attacker cannot read victim's watchlist.
    const wlRes = await app.request('/api/watchlist', undefined, {
      ENVIRONMENT: 'production',
      SESSION_SECRET: 'test-production-session-secret',
    });
    const wlBody = (await wlRes.json()) as { authenticated: boolean; figis: string[] };
    expect(wlBody.authenticated).toBe(false);
    expect(wlBody.figis).toEqual([]);

    // Production without IdP configured also fails closed even if a forged assertion header is sent.
    const noIdpRes = await app.request(
      '/api/auth/session',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Cf-Access-Jwt-Assertion': 'forged.jwt.token',
        },
        body: JSON.stringify({ email: victimEmail, displayName: 'marker-takeover', tier: 'pro' }),
      },
      {
        ENVIRONMENT: 'production',
        SESSION_SECRET: 'test-production-session-secret',
        PRO_TIER_EMAILS: victimEmail,
      },
    );
    expect([401, 503]).toContain(noIdpRes.status);
    expect(noIdpRes.headers.get('set-cookie')).toBeNull();
  });

  it('sets the Secure cookie flag, derives email from verified JWT, honors PRO_TIER_EMAILS, and preserves created_at in production', async () => {
    clearAccessJwksCache();
    const issuer = await createAccessTestIssuer();
    const originalFetch = globalThis.fetch;
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url === `https://${issuer.teamDomain}/cdn-cgi/access/certs`) {
        return new Response(JSON.stringify({ keys: [issuer.publicJwk] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return originalFetch(input, init);
    });

    try {
      const capturedUserSql: string[] = [];
      const spyDb = {
        prepare: (sql: string) => {
          if (/INTO\s+users/i.test(sql)) capturedUserSql.push(sql);
          const isCountQuery = /COUNT\(\*\)/i.test(sql);
          const stmt = {
            bind: () => stmt,
            run: async () => ({ success: true }),
            all: async () => ({ results: [] }),
            first: async () => (isCountQuery ? { cnt: 1 } : null),
          };
          return stmt;
        },
        batch: async () => [],
        exec: async () => ({ count: 0, duration: 0 }),
      } as unknown as NonNullable<Env['DB']>;

      const env: Env = {
        ENVIRONMENT: 'production',
        SESSION_SECRET: 'production-session-secret',
        PRO_TIER_EMAILS: 'lead@valueprism.app',
        CF_ACCESS_TEAM_DOMAIN: issuer.teamDomain,
        CF_ACCESS_AUD: issuer.aud,
        CF_ACCESS_LOGIN_URL: '/cdn-cgi/access/login',
        DB: spyDb,
      };

      // GET /api/auth/me exposes verified authMode and sanitized signInUrl in production.
      const meRes = await app.request('/api/auth/me', undefined, env);
      const meBody = (await meRes.json()) as { authMode: string; signInUrl: string | null };
      expect(meBody.authMode).toBe('verified');
      expect(meBody.signInUrl).toBe('/cdn-cgi/access/login');

      // Allowlisted verified email keeps the requested pro tier + Secure cookie,
      // and ignores any mismatched body email.
      const leadJwt = await issuer.signAssertion({ email: 'lead@valueprism.app', name: 'Lead' });
      const proRes = await app.request(
        '/api/auth/session',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Cf-Access-Jwt-Assertion': leadJwt,
          },
          body: JSON.stringify({ email: 'spoofed-other@example.com', displayName: 'Spoofed', tier: 'pro' }),
        },
        env,
      );
      expect(proRes.status).toBe(200);
      expect(proRes.headers.get('set-cookie')).toContain('; Secure');
      const proBody = (await proRes.json()) as {
        user: { email: string; displayName: string; tier: string };
        tierRequested: string;
        tierDowngraded: boolean;
      };
      expect(proBody.user.email).toBe('lead@valueprism.app');
      expect(proBody.user.displayName).toBe('Lead');
      expect(proBody.user.tier).toBe('pro');
      expect(proBody.tierRequested).toBe('pro');
      expect(proBody.tierDowngraded).toBe(false);

      // Verify upsertUser uses ON CONFLICT(id) DO UPDATE preserving created_at (never INSERT OR REPLACE).
      expect(capturedUserSql.length).toBeGreaterThan(0);
      expect(capturedUserSql[0]).toContain('ON CONFLICT(id) DO UPDATE');
      expect(capturedUserSql[0]).not.toMatch(/INSERT\s+OR\s+REPLACE/i);

      // Non-allowlisted verified email is transparently downgraded to free instead of escalating.
      const visitorJwt = await issuer.signAssertion({ email: 'visitor@valueprism.app', name: 'Visitor' });
      const downgradeRes = await app.request(
        '/api/auth/session',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Cf-Access-Jwt-Assertion': visitorJwt,
          },
          body: JSON.stringify({ email: 'lead@valueprism.app', displayName: 'Visitor', tier: 'pro' }),
        },
        env,
      );
      expect(downgradeRes.status).toBe(200);
      const downBody = (await downgradeRes.json()) as {
        user: { email: string; tier: string };
        tierDowngraded: boolean;
      };
      expect(downBody.user.email).toBe('visitor@valueprism.app');
      expect(downBody.user.tier).toBe('free');
      expect(downBody.tierDowngraded).toBe(true);

      // Production without an allowlist downgrades even the verified seeded demo Pro email.
      const demoJwt = await issuer.signAssertion({ email: 'pro.analyst@valueprism.app', name: 'Demo' });
      const noAllowlistRes = await app.request(
        '/api/auth/session',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Cf-Access-Jwt-Assertion': demoJwt,
          },
          body: JSON.stringify({ tier: 'pro' }),
        },
        {
          ENVIRONMENT: 'production',
          SESSION_SECRET: 'production-session-secret',
          CF_ACCESS_TEAM_DOMAIN: issuer.teamDomain,
          CF_ACCESS_AUD: issuer.aud,
        },
      );
      expect(noAllowlistRes.status).toBe(200);
      const noAllowBody = (await noAllowlistRes.json()) as { user: { tier: string }; tierDowngraded: boolean };
      expect(noAllowBody.user.tier).toBe('free');
      expect(noAllowBody.tierDowngraded).toBe(true);

      // Invalid/expired assertion is rejected with 401 and no cookie.
      const expiredJwt = await issuer.signAssertion({
        email: 'lead@valueprism.app',
        exp: Math.floor(Date.now() / 1000) - 60,
      });
      const expiredRes = await app.request(
        '/api/auth/session',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Cf-Access-Jwt-Assertion': expiredJwt,
          },
          body: JSON.stringify({ tier: 'pro' }),
        },
        env,
      );
      expect(expiredRes.status).toBe(401);
      expect(expiredRes.headers.get('set-cookie')).toBeNull();
    } finally {
      vi.unstubAllGlobals();
      clearAccessJwksCache();
    }
  });

  it('keeps the seeded demo Pro identity working outside production (dev UX unchanged)', async () => {
    const res = await app.request('/api/auth/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'pro.analyst@valueprism.app', displayName: 'Demo', tier: 'pro' }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { user: { tier: string }; tierDowngraded: boolean };
    expect(body.user.tier).toBe('pro');
    expect(body.tierDowngraded).toBe(false);
  });

  it('POST /api/jobs/sync is 404 in production (no Worker-side batch trigger exists)', async () => {
    const res = await app.request(
      '/api/jobs/sync',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stages: ['fx_ecb'] }),
      },
      { ENVIRONMENT: 'production' },
    );
    expect(res.status).toBe(404);
    const body = (await res.json()) as { code: string };
    expect(body.code).toBe('NOT_FOUND');
  });

  it('returns a JSON 404 with security headers for unknown API routes', async () => {
    const res = await app.request('/api/does-not-exist');
    expect(res.status).toBe(404);
    const body = (await res.json()) as { code: string; path: string };
    expect(body.code).toBe('NOT_FOUND');
    expect(body.path).toBe('/api/does-not-exist');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('content-security-policy')).toContain("default-src 'self'");
  });

  it('maps unhandled handler errors to a sanitized JSON 500 without leaking internals', async () => {
    const explodingDb = {
      prepare: () => {
        throw new Error('boom-secret-marker');
      },
    } as unknown as NonNullable<Env['DB']>;
    const res = await app.request('/api/health', undefined, { DB: explodingDb } as Env);
    expect(res.status).toBe(500);
    const text = await res.text();
    expect(text).not.toContain('boom-secret-marker');
    const body = JSON.parse(text) as { error: string; code: string };
    expect(body.error).toBe('Internal server error');
    expect(body.code).toBe('INTERNAL_ERROR');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('x-frame-options')).toBe('DENY');
  });

  it('caches successful public GET responses for 60s and never caches errors or /api/health', async () => {
    const cacheApp = createApp();

    const first = await cacheApp.request('/api/pulse');
    expect(first.status).toBe(200);
    expect(first.headers.get('x-cache')).toBe('MISS');
    const firstBody = await first.text();

    const second = await cacheApp.request('/api/pulse');
    expect(second.status).toBe(200);
    expect(second.headers.get('x-cache')).toBe('HIT');
    expect(await second.text()).toBe(firstBody);
    // Security headers still apply on cache hits (middleware order: security wraps cache).
    expect(second.headers.get('x-content-type-options')).toBe('nosniff');

    // Live-audit endpoint stays uncached.
    const health = await cacheApp.request('/api/health');
    expect(health.status).toBe(200);
    expect(health.headers.get('x-cache')).toBeNull();

    // Error responses are never stored (repeat request remains a fresh 404).
    const missing1 = await cacheApp.request('/api/etfs/UNKNOWN');
    expect(missing1.status).toBe(404);
    const missing2 = await cacheApp.request('/api/etfs/UNKNOWN');
    expect(missing2.status).toBe(404);
    expect(missing2.headers.get('x-cache')).not.toBe('HIT');

    // Public bars and non-watchlist screener queries are cached with stale-while-revalidate.
    const bars1 = await cacheApp.request('/api/stocks/BBG001S5V8V9/bars?range=6M');
    expect(bars1.status).toBe(200);
    expect(bars1.headers.get('x-cache')).toBe('MISS');
    expect(bars1.headers.get('cache-control')).toContain('stale-while-revalidate');
    const bars2 = await cacheApp.request('/api/stocks/BBG001S5V8V9/bars?range=6M');
    expect(bars2.status).toBe(200);
    expect(bars2.headers.get('x-cache')).toBe('HIT');
    expect(bars2.headers.get('cache-control')).toContain('stale-while-revalidate');

    const scr1 = await cacheApp.request('/api/screener?countries=GB');
    expect(scr1.status).toBe(200);
    expect(scr1.headers.get('x-cache')).toBe('MISS');
    const scr2 = await cacheApp.request('/api/screener?countries=GB');
    expect(scr2.status).toBe(200);
    expect(scr2.headers.get('x-cache')).toBe('HIT');

    // Watchlist-personalized screener queries stay uncached.
    const wlScr1 = await cacheApp.request('/api/screener?watchlistOnly=true');
    expect(wlScr1.status).toBe(200);
    expect(wlScr1.headers.get('x-cache')).toBeNull();
    const wlScr2 = await cacheApp.request('/api/screener?watchlistOnly=true');
    expect(wlScr2.status).toBe(200);
    expect(wlScr2.headers.get('x-cache')).toBeNull();

    // /api/auth/me exposes geminiEnabled so frontend avoids calling /api/health on load.
    const meRes = await cacheApp.request('/api/auth/me', undefined, { GEMINI_ENABLED: 'false' });
    expect(meRes.status).toBe(200);
    const meBody = (await meRes.json()) as { geminiEnabled: boolean };
    expect(meBody.geminiEnabled).toBe(false);
  });

  it('serves KV-tier cached public GETs over a bound KV namespace', async () => {
    const kvStore = new Map<string, string>();
    const fakeKv = {
      get: async (key: string) => kvStore.get(key) ?? null,
      put: async (key: string, value: string) => {
        kvStore.set(key, value);
      },
      delete: async (keys: string | string[]) => {
        for (const k of Array.isArray(keys) ? keys : [keys]) kvStore.delete(k);
      },
      list: async ({ prefix }: { prefix?: string }) => ({
        keys: [...kvStore.keys()].filter((k) => !prefix || k.startsWith(prefix)).map((name) => ({ name })),
        list_complete: true,
        cursor: '',
      }),
    } as unknown as NonNullable<Env['VALUE_PRISM_KV']>;
    const env = { VALUE_PRISM_KV: fakeKv } as Env;
    const kvApp = createApp();

    const first = await kvApp.request('/api/pulse', undefined, env);
    expect(first.headers.get('x-cache')).toBe('MISS');
    expect([...kvStore.keys()].some((k) => k.startsWith('http-cache:'))).toBe(true);

    const second = await kvApp.request('/api/pulse', undefined, env);
    expect(second.headers.get('x-cache')).toBe('HIT');

    kvStore.set('gemini:model:gemini-4-hydrogen:2026-12-10', '3');
    // HTTP-cache purge on batch completion now happens in the GitHub Actions
    // direct runner (scripts/run-sync-direct.ts), not on the Worker; here we
    // only assert the KV tier holds the cached GET and unrelated keys survive.
    expect([...kvStore.keys()].some((k) => k.startsWith('http-cache:'))).toBe(true);
    expect(kvStore.get('gemini:model:gemini-4-hydrogen:2026-12-10')).toBe('3');
  });

  it('collapses unknown query params to one canonical cache key and skips L2 KV writes for free-text q queries', async () => {
    const kvStore = new Map<string, string>();
    const kvPuts: string[] = [];
    const fakeKv = {
      get: async (key: string) => kvStore.get(key) ?? null,
      put: async (key: string, value: string) => {
        kvPuts.push(key);
        kvStore.set(key, value);
      },
      delete: async (keys: string | string[]) => {
        for (const k of Array.isArray(keys) ? keys : [keys]) kvStore.delete(k);
      },
      list: async ({ prefix }: { prefix?: string }) => ({
        keys: [...kvStore.keys()].filter((k) => !prefix || k.startsWith(prefix)).map((name) => ({ name })),
        list_complete: true,
        cursor: '',
      }),
    } as unknown as NonNullable<Env['VALUE_PRISM_KV']>;
    const env = { VALUE_PRISM_KV: fakeKv } as Env;
    const kvApp = createApp();

    // 20 requests with unique dummy query params must produce 1 MISS, 19 HIT, and 1 canonical KV write.
    let misses = 0;
    let hits = 0;
    for (let i = 0; i < 20; i += 1) {
      const res = await kvApp.fetch(new Request(`http://localhost/api/pulse?cache_test_marker=${i}`), env);
      expect(res.status).toBe(200);
      const cacheHeader = res.headers.get('x-cache');
      if (cacheHeader === 'MISS') misses += 1;
      if (cacheHeader === 'HIT') hits += 1;
    }
    expect(misses).toBe(1);
    expect(hits).toBe(19);
    const httpCachePuts = kvPuts.filter((k) => k.startsWith('http-cache:'));
    expect(httpCachePuts).toEqual(['http-cache:/api/pulse']);

    // Reordered + trimmed + unknown params on /api/screener hit the same canonical entry.
    const scrA = await kvApp.fetch(
      new Request('http://localhost/api/screener?sortDir=asc&countries=GB&utm_source=ads'),
      env,
    );
    expect(scrA.status).toBe(200);
    expect(scrA.headers.get('x-cache')).toBe('MISS');
    const scrB = await kvApp.fetch(
      new Request('http://localhost/api/screener?countries=%20GB%20&sortDir=asc&utm_medium=social'),
      env,
    );
    expect(scrB.status).toBe(200);
    expect(scrB.headers.get('x-cache')).toBe('HIT');

    // Free-text `q` queries on /api/search, /api/wire, and /api/screener must perform zero KV puts.
    const kvPutsBeforeFreeText = kvPuts.filter((k) => k.startsWith('http-cache:')).length;
    for (let i = 0; i < 5; i += 1) {
      const searchRes = await kvApp.fetch(new Request(`http://localhost/api/search?q=unique_search_${i}`), env);
      expect(searchRes.status).toBe(200);
      const wireRes = await kvApp.fetch(new Request(`http://localhost/api/wire?q=unique_wire_${i}`), env);
      expect(wireRes.status).toBe(200);
      const screenerRes = await kvApp.fetch(new Request(`http://localhost/api/screener?q=unique_scr_${i}`), env);
      expect(screenerRes.status).toBe(200);
    }
    const kvPutsAfterFreeText = kvPuts.filter((k) => k.startsWith('http-cache:')).length;
    expect(kvPutsAfterFreeText).toBe(kvPutsBeforeFreeText);
  });

  it('GET /api/etfs/overlap and POST /api/etfs/xray return valid overlap matrix and look-through breakdowns', async () => {
    const overlapRes = await app.request('/api/etfs/overlap');
    expect(overlapRes.status).toBe(200);
    const overlapBody = (await overlapRes.json()) as {
      etfTickers: string[];
      matrix: Record<
        string,
        Record<
          string,
          {
            weightOverlapPct: number;
            countOverlapPct: number;
            sharedCount: number;
            sharedHoldings: Array<{ securityId: string; weightA: number; weightB: number }>;
          }
        >
      >;
    };
    expect(overlapBody.etfTickers).toHaveLength(7);
    expect(overlapBody.matrix.IWVL.IWVL.weightOverlapPct).toBe(100);
    for (const a of overlapBody.etfTickers) {
      for (const b of overlapBody.etfTickers) {
        const ab = overlapBody.matrix[a][b];
        const ba = overlapBody.matrix[b][a];
        expect(ab.sharedHoldings.length).toBeLessThanOrEqual(50);
        expect(ab.sharedCount).toBe(ba.sharedCount);
        expect(ab.sharedHoldings.map((h) => h.securityId)).toEqual(
          ba.sharedHoldings.map((h) => h.securityId),
        );
        for (let k = 0; k < ab.sharedHoldings.length; k += 1) {
          expect(ab.sharedHoldings[k].weightA).toBe(ba.sharedHoldings[k].weightB);
          expect(ab.sharedHoldings[k].weightB).toBe(ba.sharedHoldings[k].weightA);
        }
      }
    }

    const xrayRes = await app.request('/api/etfs/xray', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        allocations: [
          { ticker: 'IWVL', weightPct: 60 },
          { ticker: 'AVDV', weightPct: 40 },
        ],
      }),
    });
    expect(xrayRes.status).toBe(200);
    const xrayBody = (await xrayRes.json()) as {
      uniqueSecuritiesCount: number;
      weightedTerPct: number;
      topHoldings: unknown[];
      sectorBreakdown: unknown[];
      countryBreakdown: unknown[];
    };
    expect(xrayBody.uniqueSecuritiesCount).toBeGreaterThan(10);
    expect(xrayBody.weightedTerPct).toBeGreaterThan(0);
    expect(xrayBody.topHoldings.length).toBeGreaterThan(0);
    expect(xrayBody.sectorBreakdown.length).toBeGreaterThan(0);
    expect(xrayBody.countryBreakdown.length).toBeGreaterThan(0);

    const badXray = await app.request('/api/etfs/xray', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ allocations: [{ ticker: 'IWVL', weightPct: 0 }] }),
    });
    expect(badXray.status).toBe(400);
  });

  it('GET /api/compare returns 2-4 securities with normalized returns and rejects invalid requests', async () => {
    const res = await app.request('/api/compare?figis=BBG001S5V8V9,BBG001S5K8S5&range=3M');
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      range: string;
      items: Array<{ security: { shareClassFigi: string }; normalizedSeries: Array<{ pctReturn: number }> }>;
    };
    expect(body.range).toBe('3M');
    expect(body.items).toHaveLength(2);
    expect(body.items[0].normalizedSeries.length).toBeGreaterThan(20);
    expect(body.items[0].normalizedSeries[0].pctReturn).toBe(0);

    const single = await app.request('/api/compare?figis=BBG001S5V8V9');
    expect(single.status).toBe(400);

    const missing = await app.request('/api/compare?figis=UNKNOWN1,UNKNOWN2');
    expect(missing.status).toBe(404);
  });

  it('supports extended screener filters, search ETF hits, factor percentiles, and bars SMA/benchmark', async () => {
    const scrRes = await app.request('/api/screener?regions=Western%20Europe&sectors=Energy&minOverlap=3');
    expect(scrRes.status).toBe(200);
    const scrBody = (await scrRes.json()) as {
      rows: Array<{ region: string; gicsSector: string; etfOverlapCount: number }>;
    };
    expect(scrBody.rows.length).toBeGreaterThan(0);
    for (const r of scrBody.rows) {
      expect(r.region).toBe('Western Europe');
      expect(r.gicsSector).toBe('Energy');
      expect(r.etfOverlapCount).toBeGreaterThanOrEqual(3);
    }

    const searchRes = await app.request('/api/search?q=IWVL');
    expect(searchRes.status).toBe(200);
    const searchBody = (await searchRes.json()) as { etfHits: Array<{ ticker: string }> };
    expect(searchBody.etfHits.some((e) => e.ticker === 'IWVL')).toBe(true);

    const detailRes = await app.request('/api/stocks/BBG001S5V8V9');
    expect(detailRes.status).toBe(200);
    const detailBody = (await detailRes.json()) as {
      factorPercentiles: { value: number; quality: number; sampleSize: number };
    };
    expect(detailBody.factorPercentiles.sampleSize).toBeGreaterThan(0);
    expect(detailBody.factorPercentiles.value).toBeGreaterThanOrEqual(0);

    const barsRes = await app.request('/api/stocks/BBG001S5V8V9/bars?range=6M&benchmarkEtf=IWVL');
    expect(barsRes.status).toBe(200);
    const barsBody = (await barsRes.json()) as {
      sma20: unknown[];
      sma50: unknown[];
      range52w: { low: number; high: number };
      benchmarkSeries: { etfTicker: string; points: unknown[] } | null;
    };
    expect(barsBody.sma20.length).toBeGreaterThan(50);
    expect(barsBody.sma50.length).toBeGreaterThan(50);
    expect(barsBody.range52w.high).toBeGreaterThanOrEqual(barsBody.range52w.low);
    expect(barsBody.benchmarkSeries?.etfTicker).toBe('IWVL');
    expect(barsBody.benchmarkSeries?.points.length).toBeGreaterThan(50);
  });

  it('POST /api/jobs/ingest-holdings no longer exists (CSV ingest runs in GitHub Actions)', async () => {
    const res = await app.request('/api/jobs/ingest-holdings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ holdingsCsvByEtf: { IWVL: 'Ticker,Name\nINGA,x' }, updateExistingOnly: true }),
    });
    expect(res.status).toBe(404);
  });
});

describe('Malformed session cookie resilience', () => {
  const app = createApp();
  const env: Env = { ENVIRONMENT: 'development' };

  it('treats malformed percent-encoded vp_session cookies as unauthenticated across all session-reading endpoints without logging unhandled errors', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const meRes = await app.fetch(
        new Request('http://localhost/api/auth/me', { headers: { Cookie: 'vp_session=%ZZ' } }),
        env,
      );
      expect(meRes.status).toBe(200);
      expect(await meRes.json()).toMatchObject({ authenticated: false, user: null });

      const watchlistGetRes = await app.fetch(
        new Request('http://localhost/api/watchlist', { headers: { Cookie: 'vp_session=%E0%A4%A' } }),
        env,
      );
      expect(watchlistGetRes.status).toBe(200);
      expect(await watchlistGetRes.json()).toEqual({ authenticated: false, figis: [] });

      const watchlistPostRes = await app.fetch(
        new Request('http://localhost/api/watchlist/BBG000B9XRY4', {
          method: 'POST',
          headers: { Cookie: 'vp_session=%ZZ' },
        }),
        env,
      );
      expect(watchlistPostRes.status).toBe(401);
      expect(await watchlistPostRes.json()).toMatchObject({ code: 'AUTH_REQUIRED' });

      const watchlistDeleteRes = await app.fetch(
        new Request('http://localhost/api/watchlist/BBG000B9XRY4', {
          method: 'DELETE',
          headers: { Cookie: 'vp_session=%E0%A4%A' },
        }),
        env,
      );
      expect(watchlistDeleteRes.status).toBe(401);
      expect(await watchlistDeleteRes.json()).toMatchObject({ code: 'AUTH_REQUIRED' });

      const screenerRes = await app.fetch(
        new Request('http://localhost/api/screener?watchlistOnly=true', {
          headers: { Cookie: 'vp_session=%ZZ' },
        }),
        env,
      );
      expect(screenerRes.status).toBe(200);
      const screenerBody = (await screenerRes.json()) as { rows: unknown[]; totalCount: number };
      expect(screenerBody.rows).toEqual([]);
      expect(screenerBody.totalCount).toBe(0);

      expect(errorSpy).not.toHaveBeenCalled();
    } finally {
      errorSpy.mockRestore();
    }
  });

  it('ignores a malformed sibling vp_session cookie when a valid vp_session cookie is also present', async () => {
    const loginRes = await app.request('/api/auth/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'sibling@valueprism.app', displayName: 'Sibling', tier: 'free' }),
    });
    expect(loginRes.status).toBe(200);
    const validCookie = (loginRes.headers.get('set-cookie') ?? '').split(';')[0];

    const meRes = await app.fetch(
      new Request('http://localhost/api/auth/me', {
        headers: { Cookie: `vp_session=%ZZ; ${validCookie}` },
      }),
      env,
    );
    expect(meRes.status).toBe(200);
    const meBody = (await meRes.json()) as { authenticated: boolean; user: { email: string } | null };
    expect(meBody.authenticated).toBe(true);
    expect(meBody.user?.email).toBe('sibling@valueprism.app');
  });
});

describe('CSRF Protection Middleware (Origin, Sec-Fetch-Site, and JSON Content-Type)', () => {
  const app = createApp();
  const prodEnv: Env = {
    ENVIRONMENT: 'production',
    SESSION_SECRET: 'production-session-secret',
  };

  it('blocks cross-site login CSRF on POST /api/auth/session with text/plain without setting vp_session', async () => {
    const res = await app.fetch(
      new Request('https://valueprism.yunyun.page/api/auth/session', {
        method: 'POST',
        headers: {
          Origin: 'https://cross-site.example',
          'Sec-Fetch-Site': 'cross-site',
          'Content-Type': 'text/plain',
        },
        body: JSON.stringify({ email: 'csrf-marker@example.com', displayName: 'csrf-marker', tier: 'free' }),
      }),
      prodEnv,
    );
    expect(res.status).toBe(403);
    expect(res.headers.get('set-cookie')).toBeNull();
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('x-frame-options')).toBe('DENY');
    const body = (await res.json()) as { code: string };
    expect(body.code).toBe('CSRF_FORBIDDEN');
  });

  it('blocks same-site cross-origin watchlist mutations from sibling *.yunyun.page subdomains', async () => {
    clearAccessJwksCache();
    const issuer = await createAccessTestIssuer();
    const originalFetch = globalThis.fetch;
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url === `https://${issuer.teamDomain}/cdn-cgi/access/certs`) {
        return new Response(JSON.stringify({ keys: [issuer.publicJwk] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return originalFetch(input, init);
    });

    try {
      const accessProdEnv: Env = {
        ...prodEnv,
        CF_ACCESS_TEAM_DOMAIN: issuer.teamDomain,
        CF_ACCESS_AUD: issuer.aud,
      };
      const verifiedJwt = await issuer.signAssertion({ email: 'csrf-wl@valueprism.app', name: 'Watchlist User' });

      // Establish a legitimate same-origin session first.
      const loginRes = await app.fetch(
        new Request('https://valueprism.yunyun.page/api/auth/session', {
          method: 'POST',
          headers: {
            Origin: 'https://valueprism.yunyun.page',
            'Sec-Fetch-Site': 'same-origin',
            'Content-Type': 'application/json; charset=utf-8',
            'Cf-Access-Jwt-Assertion': verifiedJwt,
          },
          body: JSON.stringify({ email: 'csrf-wl@valueprism.app', displayName: 'Watchlist User', tier: 'free' }),
        }),
        accessProdEnv,
      );
      expect(loginRes.status).toBe(200);
      const setCookie = loginRes.headers.get('set-cookie') ?? '';
      expect(setCookie).toContain('HttpOnly');
      expect(setCookie).toContain('SameSite=Lax');
      expect(setCookie).toContain('; Secure');
      const cookiePair = setCookie.split(';')[0];

      // Forged POST from sibling subdomain must return 403 and leave watchlist empty.
      const forgedPost = await app.fetch(
        new Request('https://valueprism.yunyun.page/api/watchlist/BBG001S5V8V9', {
          method: 'POST',
          headers: {
            Origin: 'https://sibling.yunyun.page',
            'Sec-Fetch-Site': 'same-site',
            'Content-Type': 'text/plain',
            Cookie: cookiePair,
          },
        }),
        accessProdEnv,
      );
      expect(forgedPost.status).toBe(403);

      const wlAfterForged = await app.fetch(
        new Request('https://valueprism.yunyun.page/api/watchlist', {
          headers: { Cookie: cookiePair },
        }),
        accessProdEnv,
      );
      expect(wlAfterForged.status).toBe(200);
      const wlBody = (await wlAfterForged.json()) as { figis: string[] };
      expect(wlBody.figis).toEqual([]);

      // Legitimate same-origin watchlist POST without Content-Type (empty body) succeeds.
      const okPost = await app.fetch(
        new Request('https://valueprism.yunyun.page/api/watchlist/BBG001S5V8V9', {
          method: 'POST',
          headers: {
            Origin: 'https://valueprism.yunyun.page',
            'Sec-Fetch-Site': 'same-origin',
            Cookie: cookiePair,
          },
        }),
        accessProdEnv,
      );
      expect(okPost.status).toBe(200);
      const okPostBody = (await okPost.json()) as { saved: boolean; figis: string[] };
      expect(okPostBody.saved).toBe(true);
      expect(okPostBody.figis).toContain('BBG001S5V8V9');

      // Forged DELETE from sibling subdomain is rejected and keeps the item saved.
      const forgedDelete = await app.fetch(
        new Request('https://valueprism.yunyun.page/api/watchlist/BBG001S5V8V9', {
          method: 'DELETE',
          headers: {
            Origin: 'https://sibling.yunyun.page',
            'Sec-Fetch-Site': 'same-site',
            Cookie: cookiePair,
          },
        }),
        accessProdEnv,
      );
      expect(forgedDelete.status).toBe(403);

      // Legitimate same-origin DELETE succeeds.
      const okDelete = await app.fetch(
        new Request('https://valueprism.yunyun.page/api/watchlist/BBG001S5V8V9', {
          method: 'DELETE',
          headers: {
            Origin: 'https://valueprism.yunyun.page',
            'Sec-Fetch-Site': 'same-origin',
            Cookie: cookiePair,
          },
        }),
        accessProdEnv,
      );
      expect(okDelete.status).toBe(200);
      const okDeleteBody = (await okDelete.json()) as { removed: boolean; figis: string[] };
      expect(okDeleteBody.removed).toBe(true);
      expect(okDeleteBody.figis).toEqual([]);
    } finally {
      vi.unstubAllGlobals();
      clearAccessJwksCache();
    }
  });

  it('returns 415 for text/plain, form-encoded, or missing Content-Type on JSON mutation endpoints', async () => {
    for (const contentType of ['text/plain', 'application/x-www-form-urlencoded', undefined]) {
      const headers: Record<string, string> = {
        Origin: 'https://valueprism.yunyun.page',
        'Sec-Fetch-Site': 'same-origin',
      };
      if (contentType) headers['Content-Type'] = contentType;

      const authRes = await app.fetch(
        new Request('https://valueprism.yunyun.page/api/auth/session', {
          method: 'POST',
          headers,
          body: JSON.stringify({ email: 'ct-test@valueprism.app', displayName: 'CT', tier: 'free' }),
        }),
        prodEnv,
      );
      expect(authRes.status, `auth ${contentType ?? 'missing'}`).toBe(415);
      expect(authRes.headers.get('set-cookie')).toBeNull();
      expect(authRes.headers.get('x-content-type-options')).toBe('nosniff');

      const xrayRes = await app.fetch(
        new Request('https://valueprism.yunyun.page/api/etfs/xray', {
          method: 'POST',
          headers,
          body: JSON.stringify({ allocations: [{ ticker: 'IWVL', weightPct: 100 }] }),
        }),
        prodEnv,
      );
      expect(xrayRes.status, `xray ${contentType ?? 'missing'}`).toBe(415);
    }

    // Same-origin application/json with charset succeeds on POST /api/etfs/xray.
    const validXray = await app.fetch(
      new Request('https://valueprism.yunyun.page/api/etfs/xray', {
        method: 'POST',
        headers: {
          Origin: 'https://valueprism.yunyun.page',
          'Sec-Fetch-Site': 'same-origin',
          'Content-Type': 'application/json; charset=utf-8',
        },
        body: JSON.stringify({ allocations: [{ ticker: 'IWVL', weightPct: 100 }] }),
      }),
      prodEnv,
    );
    expect(validXray.status).toBe(200);
  });

  it('rejects mismatched Referer when Origin is absent and keeps GET reads unaffected', async () => {
    const badReferer = await app.fetch(
      new Request('https://valueprism.yunyun.page/api/auth/session', {
        method: 'DELETE',
        headers: { Referer: 'https://sibling.yunyun.page/logout' },
      }),
      prodEnv,
    );
    expect(badReferer.status).toBe(403);
    expect(badReferer.headers.get('set-cookie')).toBeNull();

    const sameOriginReferer = await app.fetch(
      new Request('https://valueprism.yunyun.page/api/auth/session', {
        method: 'DELETE',
        headers: { Referer: 'https://valueprism.yunyun.page/screener' },
      }),
      prodEnv,
    );
    expect(sameOriginReferer.status).toBe(200);

    // Safe GET requests remain unaffected by cross-site headers.
    const getRes = await app.fetch(
      new Request('https://valueprism.yunyun.page/api/health', {
        method: 'GET',
        headers: {
          Origin: 'https://cross-site.example',
          'Sec-Fetch-Site': 'cross-site',
        },
      }),
      prodEnv,
    );
    expect(getRes.status).toBe(200);
    // Ensure no permissive CORS header is emitted.
    expect(getRes.headers.get('access-control-allow-origin')).toBeNull();
  });
});

describe('Screener filter list parameter bounds (CWE-770 / D1 100-param limit)', () => {
  function createBoundedD1Mock() {
    const recorded: Array<{ sql: string; params: unknown[] }> = [];
    const makeStmt = (sql: string, params: unknown[] = []): D1PreparedStatement =>
      ({
        bind: (...args: unknown[]) => {
          if (args.length > 100) {
            throw new Error(`D1_ERROR: too many SQL variables (${args.length} > 100)`);
          }
          return makeStmt(sql, args);
        },
        first: async () => {
          recorded.push({ sql, params });
          if (sql.includes('AS sec_cnt')) return { sec_cnt: 45, fts_cnt: 45, fil_cnt: 1, fil_fts_cnt: 1 };
          if (sql.includes('SELECT COUNT(*) as cnt')) return { cnt: 0 };
          return null;
        },
        all: async () => {
          recorded.push({ sql, params });
          return { results: [], success: true, meta: {} };
        },
        run: async () => {
          recorded.push({ sql, params });
          return { results: [], success: true, meta: {} };
        },
      }) as unknown as D1PreparedStatement;

    const db = {
      prepare: (sql: string) => makeStmt(sql),
      batch: async (stmts: D1PreparedStatement[]) => Promise.all(stmts.map((s) => s.run())),
    } as unknown as NonNullable<Env['DB']>;

    return { db, recorded };
  }

  it('rejects >100 countries or styles tokens with HTTP 400 before hitting D1', async () => {
    const app = createApp();
    const { db, recorded } = createBoundedD1Mock();
    const env = { DB: db } as Env;

    const countriesList = Array.from({ length: 105 }, () => 'US').join(',');
    const countriesRes = await app.fetch(
      new Request(`http://localhost/api/screener?countries=${countriesList}`),
      env,
    );
    expect(countriesRes.status).toBe(400);

    const stylesList = Array.from({ length: 105 }, () => 'deep_absolute_value').join(',');
    const stylesRes = await app.fetch(
      new Request(`http://localhost/api/screener?styles=${stylesList}`),
      env,
    );
    expect(stylesRes.status).toBe(400);

    expect(recorded).toHaveLength(0);
  });

  it('rejects combined filter lists exceeding the 50-token budget even when each parameter is within its individual cap', async () => {
    const app = createApp();
    const { db, recorded } = createBoundedD1Mock();
    const env = { DB: db } as Env;

    // 25 countries + 15 sectors + 3 regions + 7 etfs + 5 styles = 55 > 50
    const countries = [...ALLOWED_COUNTRY_CODES, 'US', 'GB'].join(',');
    const sectors = Array.from({ length: 15 }, (_, i) => `Sector${i}`).join(',');
    const regions = REGION_GROUPS.join(',');
    const etfs = ['IWVL', 'XDEV', 'EFV', 'VLUE', 'VTV', 'DFIV', 'AVDV'].join(',');
    const styles = VALUE_STYLE_TAGS.join(',');

    const qs = new URLSearchParams({ countries, sectors, regions, etfs, styles });
    const res = await app.fetch(new Request(`http://localhost/api/screener?${qs.toString()}`), env);
    expect(res.status).toBe(400);
    expect(recorded).toHaveLength(0);
  });

  it('rejects invalid regions and styles values including wildcard injection attempts with HTTP 400', async () => {
    const app = createApp();
    const { db, recorded } = createBoundedD1Mock();
    const env = { DB: db } as Env;

    const badRegionRes = await app.fetch(
      new Request('http://localhost/api/screener?regions=Emerging%20Markets'),
      env,
    );
    expect(badRegionRes.status).toBe(400);

    const badStyleRes = await app.fetch(
      new Request('http://localhost/api/screener?styles=unknown_style'),
      env,
    );
    expect(badStyleRes.status).toBe(400);

    const wildcardStyleRes = await app.fetch(
      new Request('http://localhost/api/screener?styles=%25'),
      env,
    );
    expect(wildcardStyleRes.status).toBe(400);

    expect(recorded).toHaveLength(0);
  });

  it('deduplicates repeated tokens, ignores trailing commas cleanly, and escapes LIKE wildcards for styles', async () => {
    const app = createApp();
    const { db, recorded } = createBoundedD1Mock();
    const env = { DB: db } as Env;

    const res = await app.fetch(
      new Request(
        'http://localhost/api/screener?countries=US,us,US,GB,&styles=deep_absolute_value,deep_absolute_value,&regions=North%20America,North%20America,',
      ),
      env,
    );
    expect(res.status).toBe(200);

    const countQuery = recorded.find((q) => q.sql.includes('SELECT COUNT(*) as cnt FROM securities'));
    expect(countQuery).toBeDefined();
    expect(countQuery!.sql).toContain('s.country_code IN (?,?)');
    expect(countQuery!.sql).toContain('s.region IN (?)');
    expect(countQuery!.sql).toContain(`(s.value_style_tags_json LIKE ? ESCAPE '\\')`);
    expect(countQuery!.params).toEqual(['US', 'GB', 'North America', '%"deep\\_absolute\\_value"%']);
    expect(countQuery!.params.length).toBeLessThanOrEqual(100);
  });

  it('allows valid full multi-select UI filter combinations and keeps D1 bound parameters within 100', async () => {
    const app = createApp();
    const { db, recorded } = createBoundedD1Mock();
    const env = { DB: db } as Env;

    const sectors = [
      'Financials',
      'Energy',
      'Industrials',
      'Information Technology',
      'Health Care',
      'Consumer Discretionary',
      'Consumer Staples',
      'Materials',
      'Communication Services',
      'Utilities',
    ];
    const etfs = ['IWVL', 'XDEV', 'EFV', 'VLUE', 'VTV', 'DFIV', 'AVDV'];

    // 23 countries + 10 sectors + 3 regions + 7 etfs + 5 styles = 48 <= 50
    const qs = new URLSearchParams({
      countries: ALLOWED_COUNTRY_CODES.join(','),
      sectors: sectors.join(','),
      regions: REGION_GROUPS.join(','),
      etfs: etfs.join(','),
      styles: VALUE_STYLE_TAGS.join(','),
      minOverlap: '1',
      minFScore: '5',
      maxFwdPe: '15',
      maxPb: '2',
      minFcfYield: '3',
      minShareholderYield: '2',
      thesisStatus: 'intact',
    });

    const d1Res = await app.fetch(new Request(`http://localhost/api/screener?${qs.toString()}`), env);
    expect(d1Res.status).toBe(200);
    for (const q of recorded) {
      expect(q.params.length).toBeLessThanOrEqual(100);
    }

    // Also verify against in-memory seed data to ensure identical HTTP 200 behavior.
    const memRes = await app.request(`/api/screener?${qs.toString()}`);
    expect(memRes.status).toBe(200);
  });

  it('enforces defensive binding cap directly in ValuePrismRepository.queryScreenerSql', async () => {
    const { db, recorded } = createBoundedD1Mock();
    const repo = new ValuePrismRepository(db);

    const oversizedCountries = Array.from({ length: 60 }, (_, i) => `C${i}`);
    await expect(repo.queryScreenerSql({ countries: oversizedCountries })).rejects.toThrow(RangeError);
    // Count/data queries must not have been issued with oversized bindings.
    expect(recorded.some((q) => q.sql.includes('SELECT COUNT(*) as cnt'))).toBe(false);
  });
});
