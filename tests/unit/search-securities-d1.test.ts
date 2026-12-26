import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { ensureDatabaseReady } from '@/worker/db/bootstrap';
import { ValuePrismRepository } from '@/worker/db/repository';
import { SEED_SECURITIES } from '@/worker/db/seedData';

interface RecordedQuery {
  sql: string;
  params: unknown[];
}

interface SpyHandlers {
  ftsIds?: string[];
  securitiesRows?: Array<Record<string, unknown>>;
  listingsRows?: Array<Record<string, unknown>>;
}

function createSpyD1(handlers: SpyHandlers = {}) {
  const queries: RecordedQuery[] = [];

  const makeStmt = (sql: string, params: unknown[] = []): D1PreparedStatement =>
    ({
      bind: (...args: unknown[]) => makeStmt(sql, args),
      first: async <T = Record<string, unknown>>() => {
        queries.push({ sql, params });
        if (sql.includes('AS sec_cnt')) {
          return { sec_cnt: SEED_SECURITIES.length, fts_cnt: SEED_SECURITIES.length, fil_cnt: 1, fil_fts_cnt: 1 } as T;
        }
        return null;
      },
      all: async <T = Record<string, unknown>>() => {
        queries.push({ sql, params });
        if (sql.includes('FROM securities_fts')) {
          const rows = (handlers.ftsIds ?? []).map((id) => ({ security_id: id }));
          return { results: rows as T[], success: true, meta: {} } as unknown as D1Result<T>;
        }
        if (sql.includes('FROM securities')) {
          return {
            results: (handlers.securitiesRows ?? []) as T[],
            success: true,
            meta: {},
          } as unknown as D1Result<T>;
        }
        if (sql.includes('FROM exchange_listings')) {
          return {
            results: (handlers.listingsRows ?? []) as T[],
            success: true,
            meta: {},
          } as unknown as D1Result<T>;
        }
        return { results: [] as T[], success: true, meta: {} } as unknown as D1Result<T>;
      },
      run: async () => {
        queries.push({ sql, params });
        return { results: [], success: true, meta: {} } as unknown as D1Result;
      },
    }) as unknown as D1PreparedStatement;

  const db = {
    prepare: (sql: string) => makeStmt(sql),
    batch: async (stmts: D1PreparedStatement[]) => Promise.all(stmts.map((s) => s.run())),
  } as unknown as D1Database;

  return { db, queries };
}

function assertNoFullTableScansOrUnusedJson(queries: RecordedQuery[]) {
  const searchQueries = queries.filter((q) => !q.sql.includes('AS sec_cnt'));
  for (const q of searchQueries) {
    const normalized = q.sql.replace(/\s+/g, ' ').trim();
    expect(normalized).not.toMatch(/SELECT \* FROM securities/i);
    expect(normalized).not.toMatch(/SELECT \* FROM exchange_listings/i);
    expect(normalized).not.toContain('value_style_tags_json');
    expect(normalized).not.toContain('piotroski_signals_json');

    if (/FROM securities\b/i.test(normalized)) {
      const hasBound = /\bWHERE\b/i.test(normalized) || /\bLIMIT\s+\?/i.test(normalized);
      expect(hasBound, `Unbounded securities query: ${normalized}`).toBe(true);
    }
    if (/FROM exchange_listings\b/i.test(normalized) && !/EXISTS\s*\(/i.test(normalized)) {
      expect(normalized, `Unbounded listings query: ${normalized}`).toMatch(/WHERE security_id IN \(/i);
    }
  }
}

function createSqliteD1(sqlite: DatabaseSync) {
  let rowsRead = 0;

  const makeStmt = (sql: string, params: unknown[] = []): D1PreparedStatement =>
    ({
      bind: (...args: unknown[]) => makeStmt(sql, args),
      first: async <T = Record<string, unknown>>(col?: string): Promise<T | null> => {
        const row = sqlite.prepare(sql).get(...(params as never[])) as Record<string, unknown> | undefined;
        if (!row) return null;
        rowsRead += 1;
        return (col ? row[col] : row) as T;
      },
      all: async <T = Record<string, unknown>>() => {
        const results = sqlite.prepare(sql).all(...(params as never[])) as T[];
        rowsRead += results.length;
        return { results, success: true, meta: {} } as unknown as D1Result<T>;
      },
      run: async () => {
        sqlite.prepare(sql).run(...(params as never[]));
        return { results: [], success: true, meta: {} } as unknown as D1Result;
      },
    }) as unknown as D1PreparedStatement;

  const db = {
    prepare: (sql: string) => makeStmt(sql),
    batch: async (stmts: D1PreparedStatement[]) => {
      const out = [];
      for (const s of stmts) out.push(await s.run());
      return out;
    },
  } as unknown as D1Database;

  return {
    db,
    resetRowsRead: () => {
      rowsRead = 0;
    },
    getRowsRead: () => rowsRead,
  };
}

describe('ValuePrismRepository.searchSecurities (D1 bounded queries)', () => {
  const sampleSecA = {
    id: 'sec-a',
    share_class_figi: 'BBG000AAA001',
    isin: 'US000000AAA1',
    name: 'Alpha Value Corp',
    country_code: 'US',
    gics_sector: 'Financials',
    etf_overlap_count: 5,
    piotroski_f_score: 8,
  };
  const sampleSecB = {
    id: 'sec-b',
    share_class_figi: 'BBG000BBB002',
    isin: 'JP000000BBB2',
    name: 'Beta Industrial KK',
    country_code: 'JP',
    gics_sector: 'Industrials',
    etf_overlap_count: 3,
    piotroski_f_score: 7,
  };
  const sampleSecC = {
    id: 'sec-c',
    share_class_figi: 'BBG000CCC003',
    isin: 'GB000000CCC3',
    name: 'Gamma & Co plc',
    country_code: 'GB',
    gics_sector: 'Energy',
    etf_overlap_count: 2,
    piotroski_f_score: 6,
  };

  it('empty query binds limit, fetches only matched listings, and never scans full tables', async () => {
    const { db, queries } = createSpyD1({
      securitiesRows: [sampleSecA, sampleSecB],
      listingsRows: [
        { security_id: 'sec-a', local_ticker: 'ALPH-ALT', mic: 'XETR', is_primary: 0 },
        { security_id: 'sec-a', local_ticker: 'ALPH', mic: 'XNYS', is_primary: 1 },
        { security_id: 'sec-b', local_ticker: '7203', mic: 'XTKS', is_primary: 0 },
      ],
    });
    const repo = new ValuePrismRepository(db);
    const hits = await repo.searchSecurities('   ', 7);

    assertNoFullTableScansOrUnusedJson(queries);
    const secQuery = queries.find((q) => q.sql.includes('FROM securities') && !q.sql.includes('AS sec_cnt'));
    expect(secQuery?.sql).toContain('ORDER BY market_cap_usd_billions DESC LIMIT ?');
    expect(secQuery?.params).toEqual([7]);

    const lstQuery = queries.find((q) => q.sql.includes('FROM exchange_listings'));
    expect(lstQuery?.params).toEqual(['sec-a', 'sec-b']);

    expect(hits).toEqual([
      {
        securityId: 'sec-a',
        shareClassFigi: 'BBG000AAA001',
        isin: 'US000000AAA1',
        name: 'Alpha Value Corp',
        countryCode: 'US',
        gicsSector: 'Financials',
        primaryTicker: 'ALPH',
        primaryMic: 'XNYS',
        etfOverlapCount: 5,
        piotroskiFScore: 8,
      },
      {
        securityId: 'sec-b',
        shareClassFigi: 'BBG000BBB002',
        isin: 'JP000000BBB2',
        name: 'Beta Industrial KK',
        countryCode: 'JP',
        gicsSector: 'Industrials',
        // No is_primary = 1 row -> falls back to first listing
        primaryTicker: '7203',
        primaryMic: 'XTKS',
        etfOverlapCount: 3,
        piotroskiFScore: 7,
      },
    ]);
  });

  it('tokenized query runs FTS5 first, binds limit, preserves FTS5 order, and handles missing listings', async () => {
    const { db, queries } = createSpyD1({
      ftsIds: ['sec-c', 'sec-a'],
      // Intentionally return securities out of FTS5 order
      securitiesRows: [sampleSecA, sampleSecC],
      // Omit listings for sec-c to verify empty string fallback
      listingsRows: [{ security_id: 'sec-a', local_ticker: 'ALPH', mic: 'XNYS', is_primary: 1 }],
    });
    const repo = new ValuePrismRepository(db);
    const hits = await repo.searchSecurities('alpha gamma', 5);

    assertNoFullTableScansOrUnusedJson(queries);
    const ftsQuery = queries.find((q) => q.sql.includes('FROM securities_fts') && !q.sql.includes('AS sec_cnt'));
    expect(ftsQuery?.sql).toBe('SELECT DISTINCT security_id FROM securities_fts WHERE securities_fts MATCH ? LIMIT ?');
    expect(ftsQuery?.params).toEqual(['"alpha"* AND "gamma"*', 5]);

    expect(hits.map((h) => h.securityId)).toEqual(['sec-c', 'sec-a']);
    expect(hits[0].primaryTicker).toBe('');
    expect(hits[0].primaryMic).toBe('');
    expect(hits[1].primaryTicker).toBe('ALPH');
    expect(hits[1].primaryMic).toBe('XNYS');
  });

  it('tokenized query returns [] immediately when FTS5 matches zero rows', async () => {
    const { db, queries } = createSpyD1({ ftsIds: [] });
    const repo = new ValuePrismRepository(db);
    const hits = await repo.searchSecurities('nonexistentxyz', 12);

    expect(hits).toEqual([]);
    assertNoFullTableScansOrUnusedJson(queries);
    const searchQueries = queries.filter((q) => !q.sql.includes('AS sec_cnt'));
    expect(searchQueries).toHaveLength(1);
    expect(searchQueries[0].sql).toContain('FROM securities_fts');
  });

  it('punctuation-only query escapes %, _, and \\ and binds limit on bounded LIKE query', async () => {
    const { db, queries } = createSpyD1({
      securitiesRows: [sampleSecC],
      listingsRows: [{ security_id: 'sec-c', local_ticker: 'GAM', mic: 'XLON', is_primary: 1 }],
    });
    const repo = new ValuePrismRepository(db);
    const hits = await repo.searchSecurities('%_\\', 9);

    assertNoFullTableScansOrUnusedJson(queries);
    const likeQuery = queries.find((q) => q.sql.includes('LIKE ? ESCAPE'));
    expect(likeQuery).toBeDefined();
    expect(likeQuery?.sql).toContain('ORDER BY s.market_cap_usd_billions DESC');
    expect(likeQuery?.sql).toContain('LIMIT ?');
    expect(likeQuery?.params[0]).toBe('%\\%\\_\\\\%');
    expect(likeQuery?.params[likeQuery.params.length - 1]).toBe(9);
    expect(hits).toHaveLength(1);
    expect(hits[0].primaryTicker).toBe('GAM');
  });

  it('executes real SQLite FTS5 and escaped LIKE queries with bounded row reads', async () => {
    const sqlite = new DatabaseSync(':memory:');
    const { db, resetRowsRead, getRowsRead } = createSqliteD1(sqlite);
    await ensureDatabaseReady(db);

    const repo = new ValuePrismRepository(db);
    await repo.init();

    // 1. Tokenized FTS5 search
    resetRowsRead();
    const toyotaHits = await repo.searchSecurities('toyota', 12);
    expect(toyotaHits.some((h) => h.primaryTicker === '7203' && h.countryCode === 'JP')).toBe(true);
    // 1 FTS row + 1 security row + listings for that 1 security (far less than 45 securities + 50 listings)
    expect(getRowsRead()).toBeLessThan(10);

    // 2. Wildcard punctuation-only queries must not match arbitrary rows
    resetRowsRead();
    const pctHits = await repo.searchSecurities('%', 12);
    expect(pctHits).toEqual([]);
    expect(getRowsRead()).toBe(0);

    resetRowsRead();
    const underscoreHits = await repo.searchSecurities('_', 12);
    expect(underscoreHits).toEqual([]);
    expect(getRowsRead()).toBe(0);

    // 3. Empty query respects limit
    resetRowsRead();
    const topFive = await repo.searchSecurities('', 5);
    expect(topFive).toHaveLength(5);
    expect(getRowsRead()).toBeLessThan(20);
  });
});
