import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { describe, expect, it, vi } from 'vitest';
import { computePairwiseEtfOverlap, computePortfolioXRay } from '@/shared/analytics';
import { PUBLISHER_EXCLUSION_DISCLAIMER, UNIVERSE_ATTRIBUTION_NOTICE } from '@/shared/compliance';
import { createApp, type Env } from '@/worker/index';
import { ensureDatabaseReady } from '@/worker/db/bootstrap';
import { ValuePrismRepository } from '@/worker/db/repository';
import { buildPrimaryTickerMap } from '@/worker/lib/listings';

interface RecordedQuery {
  sql: string;
  params: unknown[];
  rowCount: number;
}

function createSqliteD1Spy() {
  const sqlite = new DatabaseSync(':memory:');
  const queries: RecordedQuery[] = [];

  const makeStmt = (sql: string, params: unknown[] = []) => ({
    bind: (...args: unknown[]) => makeStmt(sql, args),
    run: async () => {
      sqlite.prepare(sql).run(...(params as SQLInputValue[]));
      queries.push({ sql, params, rowCount: 0 });
      return { success: true, meta: {} };
    },
    all: async () => {
      const results = sqlite.prepare(sql).all(...(params as SQLInputValue[]));
      queries.push({ sql, params, rowCount: results.length });
      return {
        results,
        success: true,
        meta: {},
      };
    },
    first: async (col?: string) => {
      const row = sqlite.prepare(sql).get(...(params as SQLInputValue[])) as Record<string, unknown> | undefined;
      queries.push({ sql, params, rowCount: row ? 1 : 0 });
      if (!row) return null;
      return col ? (row[col] ?? null) : row;
    },
  });

  const db = {
    prepare: (sql: string) => makeStmt(sql),
    batch: async (stmts: Array<{ run: () => Promise<unknown> }>) => {
      const results = [];
      for (const s of stmts) results.push(await s.run());
      return results;
    },
    exec: async (sql: string) => {
      sqlite.exec(sql);
      queries.push({ sql, params: [], rowCount: 0 });
      return { count: 1, duration: 0 };
    },
  } as unknown as D1Database;

  return { db, sqlite, queries };
}

async function computeLegacyOverlapJson(repo: ValuePrismRepository): Promise<string> {
  const [etfs, holdings, securities, listings] = await Promise.all([
    repo.getAnchorEtfs(),
    repo.getAllHoldings(),
    repo.getAllSecurities(),
    repo.getAllListings(),
  ]);
  const primaryTickerBySecId = buildPrimaryTickerMap(listings);
  const overlap = computePairwiseEtfOverlap(etfs, holdings, securities, primaryTickerBySecId);
  return JSON.stringify({
    ...overlap,
    universeNotice: UNIVERSE_ATTRIBUTION_NOTICE,
  });
}

async function computeLegacyXRayJson(
  repo: ValuePrismRepository,
  allocations: Array<{ ticker: string; weightPct: number }>,
): Promise<string> {
  const [etfs, holdings, securities, listings] = await Promise.all([
    repo.getAnchorEtfs(),
    repo.getAllHoldings(),
    repo.getAllSecurities(),
    repo.getAllListings(),
  ]);
  const primaryTickerBySecId = buildPrimaryTickerMap(listings);
  const result = computePortfolioXRay(allocations, etfs, holdings, securities, primaryTickerBySecId);
  return JSON.stringify({
    ...result,
    compliance: {
      disclaimer: PUBLISHER_EXCLUSION_DISCLAIMER,
      universeNotice: UNIVERSE_ATTRIBUTION_NOTICE,
    },
  });
}

describe('Narrow SQL projections and ETF-scoped loaders for overlap and X-Ray', () => {
  it('GET /api/etfs/overlap issues zero SELECT *, zero *_json columns, and zero JSON.parse calls', async () => {
    const { db, queries } = createSqliteD1Spy();
    await ensureDatabaseReady(db);
    queries.length = 0;

    const parseSpy = vi.spyOn(JSON, 'parse');
    const app = createApp();
    let res: Response;
    try {
      res = await app.request('/api/etfs/overlap', undefined, { DB: db } as Env);
    } finally {
      const securityJsonCalls = parseSpy.mock.calls.filter(
        ([arg]) =>
          typeof arg === 'string' &&
          (arg.includes('roaPositive') ||
            arg.includes('sector_relative_value') ||
            arg.includes('deep_absolute_value') ||
            arg.includes('consensus_global_value')),
      );
      parseSpy.mockRestore();
      expect(securityJsonCalls).toHaveLength(0);
    }

    expect(res.status).toBe(200);
    expect(queries).toHaveLength(4);

    for (const q of queries) {
      expect(q.sql).not.toMatch(/SELECT\s+\*/i);
      expect(q.sql).not.toMatch(/_json\b/i);
    }

    expect(
      queries.some((q) =>
        /SELECT\s+etf_ticker,\s*security_id,\s*weight_pct\s+FROM\s+etf_holding_snapshots\b/i.test(q.sql),
      ),
    ).toBe(true);
    expect(
      queries.some((q) => /SELECT\s+id,\s*share_class_figi,\s*name\s+FROM\s+securities\b/i.test(q.sql)),
    ).toBe(true);
    expect(
      queries.some((q) =>
        /SELECT\s+security_id,\s*local_ticker,\s*is_primary\s+FROM\s+exchange_listings\b/i.test(q.sql),
      ),
    ).toBe(true);
    expect(
      queries.some((q) =>
        /SELECT\s+ticker,\s*ter_pct,\s*weighted_pe,\s*weighted_pb\s+FROM\s+anchor_etfs\b/i.test(q.sql),
      ),
    ).toBe(true);

    // Also verify zero JSON.parse calls directly across all overlap repository loaders
    const repo = new ValuePrismRepository(db);
    const directParseSpy = vi.spyOn(JSON, 'parse');
    try {
      await Promise.all([
        repo.getAnchorEtfAnalytics(),
        repo.getAllHoldingWeights(),
        repo.getAllOverlapSecurities(),
        repo.getAllPrimaryListingRefs(),
      ]);
      expect(directParseSpy).not.toHaveBeenCalled();
    } finally {
      directParseSpy.mockRestore();
    }
  });

  it('POST /api/etfs/xray issues zero SELECT *, zero *_json columns, zero security JSON.parse calls, and scopes all 3 tables by requested etf_ticker', async () => {
    const { db, sqlite, queries } = createSqliteD1Spy();
    await ensureDatabaseReady(db);

    const totalHoldings = Number(
      (sqlite.prepare('SELECT COUNT(*) AS cnt FROM etf_holding_snapshots').get() as { cnt: number }).cnt,
    );
    const totalSecurities = Number(
      (sqlite.prepare('SELECT COUNT(*) AS cnt FROM securities').get() as { cnt: number }).cnt,
    );
    const totalListings = Number(
      (sqlite.prepare('SELECT COUNT(*) AS cnt FROM exchange_listings').get() as { cnt: number }).cnt,
    );

    queries.length = 0;
    const parseSpy = vi.spyOn(JSON, 'parse');
    const app = createApp();
    let res: Response;
    try {
      res = await app.request(
        '/api/etfs/xray',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            allocations: [
              { ticker: 'VTV', weightPct: 50 },
              { ticker: 'VLUE', weightPct: 50 },
            ],
          }),
        },
        { DB: db } as Env,
      );
    } finally {
      const securityJsonCalls = parseSpy.mock.calls.filter(
        ([arg]) =>
          typeof arg === 'string' &&
          (arg.includes('roaPositive') || arg.includes('value') || arg.includes('consensus_global_value')),
      );
      parseSpy.mockRestore();
      expect(securityJsonCalls).toHaveLength(0);
    }

    expect(res.status).toBe(200);
    expect(queries).toHaveLength(4);

    for (const q of queries) {
      expect(q.sql).not.toMatch(/SELECT\s+\*/i);
      expect(q.sql).not.toMatch(/_json\b/i);
    }

    const holdingsQuery = queries.find((q) => /FROM\s+etf_holding_snapshots\b/i.test(q.sql));
    const securitiesQuery = queries.find((q) => /FROM\s+securities\b/i.test(q.sql));
    const listingsQuery = queries.find((q) => /FROM\s+exchange_listings\b/i.test(q.sql));

    expect(holdingsQuery).toBeDefined();
    expect(securitiesQuery).toBeDefined();
    expect(listingsQuery).toBeDefined();

    // All three queries filter by requested etf_ticker IN (...)
    expect(holdingsQuery!.sql).toMatch(/WHERE\s+etf_ticker\s+IN\s*\(\?,\?\)/i);
    expect(holdingsQuery!.params).toEqual(['VTV', 'VLUE']);

    expect(securitiesQuery!.sql).toMatch(/JOIN\s+etf_holding_snapshots\b[\s\S]*WHERE\s+h\.etf_ticker\s+IN\s*\(\?,\?\)/i);
    expect(securitiesQuery!.params).toEqual(['VTV', 'VLUE']);

    expect(listingsQuery!.sql).toMatch(/JOIN\s+etf_holding_snapshots\b[\s\S]*WHERE\s+h\.etf_ticker\s+IN\s*\(\?,\?\)/i);
    expect(listingsQuery!.params).toEqual(['VTV', 'VLUE']);

    // Strictly fewer rows transferred than a full-table scan across all three tables
    expect(holdingsQuery!.rowCount).toBeGreaterThan(0);
    expect(holdingsQuery!.rowCount).toBeLessThan(totalHoldings);
    expect(securitiesQuery!.rowCount).toBeGreaterThan(0);
    expect(securitiesQuery!.rowCount).toBeLessThan(totalSecurities);
    expect(listingsQuery!.rowCount).toBeGreaterThan(0);
    expect(listingsQuery!.rowCount).toBeLessThan(totalListings);

    // Also verify zero JSON.parse calls directly across all X-Ray repository loaders
    const repo = new ValuePrismRepository(db);
    const directParseSpy = vi.spyOn(JSON, 'parse');
    try {
      await Promise.all([
        repo.getAnchorEtfAnalytics(),
        repo.getHoldingsWeightsForEtfs(['VTV', 'VLUE']),
        repo.getXRaySecuritiesForEtfs(['VTV', 'VLUE']),
        repo.getPrimaryListingsForEtfs(['VTV', 'VLUE']),
      ]);
      expect(directParseSpy).not.toHaveBeenCalled();
    } finally {
      directParseSpy.mockRestore();
    }
  });

  it('produces byte-for-byte identical JSON for GET /api/etfs/overlap in both D1 and seed fallback modes', async () => {
    const { db } = createSqliteD1Spy();
    await ensureDatabaseReady(db);
    const d1Repo = new ValuePrismRepository(db);
    const seedRepo = new ValuePrismRepository(undefined);

    const [expectedD1, expectedSeed] = await Promise.all([
      computeLegacyOverlapJson(d1Repo),
      computeLegacyOverlapJson(seedRepo),
    ]);

    const app = createApp();
    const [d1Res, seedRes] = await Promise.all([
      app.request('/api/etfs/overlap', undefined, { DB: db } as Env),
      app.request('/api/etfs/overlap'),
    ]);

    expect(d1Res.status).toBe(200);
    expect(seedRes.status).toBe(200);
    expect(await d1Res.text()).toBe(expectedD1);
    expect(await seedRes.text()).toBe(expectedSeed);
  });

  it('produces byte-for-byte identical JSON for all POST /api/etfs/xray presets and edge cases (D1 and seed)', async () => {
    const { db } = createSqliteD1Spy();
    await ensureDatabaseReady(db);
    const d1Repo = new ValuePrismRepository(db);
    const seedRepo = new ValuePrismRepository(undefined);
    const app = createApp();

    const cases: Array<{ name: string; allocations: Array<{ ticker: string; weightPct: number }> }> = [
      {
        name: 'Global Core preset (IWVL 60 / AVDV 40)',
        allocations: [
          { ticker: 'IWVL', weightPct: 60 },
          { ticker: 'AVDV', weightPct: 40 },
        ],
      },
      {
        name: 'US + Intl Deep preset (VTV 50 / DFIV 50)',
        allocations: [
          { ticker: 'VTV', weightPct: 50 },
          { ticker: 'DFIV', weightPct: 50 },
        ],
      },
      {
        name: 'Enhanced + EAFE preset (VLUE 45 / EFV 35 / AVDV 20)',
        allocations: [
          { ticker: 'VLUE', weightPct: 45 },
          { ticker: 'EFV', weightPct: 35 },
          { ticker: 'AVDV', weightPct: 20 },
        ],
      },
      {
        name: 'Equal 7-ETF preset',
        allocations: [
          { ticker: 'IWVL', weightPct: 14 },
          { ticker: 'XDEV', weightPct: 14 },
          { ticker: 'EFV', weightPct: 14 },
          { ticker: 'VLUE', weightPct: 15 },
          { ticker: 'VTV', weightPct: 15 },
          { ticker: 'DFIV', weightPct: 14 },
          { ticker: 'AVDV', weightPct: 14 },
        ],
      },
      {
        name: 'Duplicate tickers with mixed casing and whitespace',
        allocations: [
          { ticker: ' iwvl ', weightPct: 30 },
          { ticker: 'IWVL', weightPct: 20 },
          { ticker: 'avdv', weightPct: 50 },
        ],
      },
      {
        name: 'Zero-weight ETF mixed with positive weights',
        allocations: [
          { ticker: 'IWVL', weightPct: 60 },
          { ticker: 'AVDV', weightPct: 0 },
          { ticker: 'VTV', weightPct: 40 },
        ],
      },
      {
        name: 'Unknown ETF mixed with recognized ETF',
        allocations: [
          { ticker: 'IWVL', weightPct: 50 },
          { ticker: 'FAKE', weightPct: 50 },
        ],
      },
    ];

    for (const tc of cases) {
      const [expectedD1, expectedSeed] = await Promise.all([
        computeLegacyXRayJson(d1Repo, tc.allocations),
        computeLegacyXRayJson(seedRepo, tc.allocations),
      ]);

      const reqInit: RequestInit = {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ allocations: tc.allocations }),
      };

      const [d1Res, seedRes] = await Promise.all([
        app.request('/api/etfs/xray', reqInit, { DB: db } as Env),
        app.request('/api/etfs/xray', reqInit),
      ]);

      expect(d1Res.status, `D1 status for ${tc.name}`).toBe(200);
      expect(seedRes.status, `Seed status for ${tc.name}`).toBe(200);
      expect(await d1Res.text(), `D1 body parity for ${tc.name}`).toBe(expectedD1);
      expect(await seedRes.text(), `Seed body parity for ${tc.name}`).toBe(expectedSeed);
    }
  });

  it('preserves 400 validation errors for zero-weight and unknown ETF allocations without full-table scans', async () => {
    const { db, queries } = createSqliteD1Spy();
    await ensureDatabaseReady(db);
    const app = createApp();

    // All zero weights -> 400 with zero DB queries
    queries.length = 0;
    const zeroRes = await app.request(
      '/api/etfs/xray',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ allocations: [{ ticker: 'IWVL', weightPct: 0 }] }),
      },
      { DB: db } as Env,
    );
    expect(zeroRes.status).toBe(400);
    expect(await zeroRes.json()).toEqual({
      error: 'At least one ETF must have a positive allocation weight',
    });
    expect(queries).toHaveLength(0);

    // Unknown ETF ticker (within schema maxLength=10) -> 400 with zero holding/security/listing rows transferred
    queries.length = 0;
    const unknownRes = await app.request(
      '/api/etfs/xray',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ allocations: [{ ticker: 'UNKNOWN', weightPct: 100 }] }),
      },
      { DB: db } as Env,
    );
    expect(unknownRes.status).toBe(400);
    expect(await unknownRes.json()).toEqual({
      error: 'No recognized Anchor ETF tickers in allocations',
    });
    const nonEtfQueries = queries.filter((q) => !/FROM\s+anchor_etfs\b/i.test(q.sql));
    expect(nonEtfQueries).toHaveLength(3);
    for (const q of nonEtfQueries) {
      expect(q.rowCount).toBe(0);
    }

    // Whitespace-only ticker -> 400 with short-circuited empty-list loaders (zero holding/security/listing queries)
    queries.length = 0;
    const blankRes = await app.request(
      '/api/etfs/xray',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ allocations: [{ ticker: '   ', weightPct: 100 }] }),
      },
      { DB: db } as Env,
    );
    expect(blankRes.status).toBe(400);
    expect(await blankRes.json()).toEqual({
      error: 'No recognized Anchor ETF tickers in allocations',
    });
    expect(queries.filter((q) => !/FROM\s+anchor_etfs\b/i.test(q.sql))).toHaveLength(0);
  });
});
