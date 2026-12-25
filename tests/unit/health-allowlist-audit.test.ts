import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { performance } from 'node:perf_hooks';
import { describe, expect, it, vi } from 'vitest';
import { ALLOWED_COUNTRY_CODES, ALLOWED_MICS } from '@/shared/allowlist';
import { createApp, type Env } from '@/worker/index';
import { ensureDatabaseReady } from '@/worker/db/bootstrap';
import { ValuePrismRepository } from '@/worker/db/repository';

function createSqliteD1Spy() {
  const sqlite = new DatabaseSync(':memory:');
  const queries: string[] = [];

  const makeStmt = (sql: string, params: unknown[] = []) => ({
    bind: (...args: unknown[]) => makeStmt(sql, args),
    run: async () => {
      queries.push(sql);
      sqlite.prepare(sql).run(...(params as SQLInputValue[]));
      return { success: true, meta: {} };
    },
    all: async () => {
      queries.push(sql);
      return {
        results: sqlite.prepare(sql).all(...(params as SQLInputValue[])),
        success: true,
        meta: {},
      };
    },
    first: async (col?: string) => {
      queries.push(sql);
      const row = sqlite.prepare(sql).get(...(params as SQLInputValue[])) as Record<string, unknown> | undefined;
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
      queries.push(sql);
      sqlite.exec(sql);
      return { count: 1, duration: 0 };
    },
  } as unknown as D1Database;

  return { db, sqlite, queries };
}

describe('Allowlist compliance audit projection, indexing, and /api/health concurrency', () => {
  it('issues projected SQL queries without SELECT * or ORDER BY and makes zero JSON.parse calls', async () => {
    const { db, queries } = createSqliteD1Spy();
    await ensureDatabaseReady(db);
    queries.length = 0;

    const repo = new ValuePrismRepository(db);
    const parseSpy = vi.spyOn(JSON, 'parse');
    let audit: Awaited<ReturnType<ValuePrismRepository['auditAllowlistCompliance']>>;
    try {
      audit = await repo.auditAllowlistCompliance();
    } finally {
      expect(parseSpy).not.toHaveBeenCalled();
      parseSpy.mockRestore();
    }

    expect(audit.totalSecurities).toBeGreaterThan(0);
    expect(audit.nonAllowlistedCount).toBe(0);
    expect(audit.ftsIndexedCount).toBe(audit.totalSecurities);

    expect(queries).toHaveLength(3);
    expect(queries.some((q) => /SELECT\s+id,\s*country_code\s+FROM\s+securities$/i.test(q.trim()))).toBe(true);
    expect(queries.some((q) => /SELECT\s+security_id,\s*mic\s+FROM\s+exchange_listings$/i.test(q.trim()))).toBe(true);
    expect(queries.some((q) => /SELECT\s+COUNT\(\*\)\s+as\s+cnt\s+FROM\s+securities_fts$/i.test(q.trim()))).toBe(true);

    for (const q of queries) {
      expect(q).not.toMatch(/SELECT\s+\*/i);
      expect(q).not.toMatch(/ORDER\s+BY/i);
    }
  });

  it('produces identical audit results between D1 and in-memory seed fallback paths', async () => {
    const { db } = createSqliteD1Spy();
    await ensureDatabaseReady(db);

    const d1Repo = new ValuePrismRepository(db);
    const seedRepo = new ValuePrismRepository(undefined);

    const [d1Audit, seedAudit] = await Promise.all([
      d1Repo.auditAllowlistCompliance(),
      seedRepo.auditAllowlistCompliance(),
    ]);

    expect(d1Audit).toEqual(seedAudit);
  });

  it('detects non-allowlisted countries and MICs and marks GET /api/health as degraded', async () => {
    const { db, sqlite } = createSqliteD1Spy();
    await ensureDatabaseReady(db);

    const insertSec = sqlite.prepare(
      `INSERT INTO securities (
        id, share_class_figi, isin, name, country_code, region, gics_sector, gics_industry,
        etf_overlap_count, value_style_tags_json, piotroski_f_score, piotroski_signals_json,
        fwd_pe, pb_ratio, ev_to_cfo, fcf_yield_pct, dividend_yield_pct, buyback_yield_pct,
        shareholder_yield_pct, market_cap_usd_billions, day_change_pct, updated_at
      ) VALUES (?, ?, ?, ?, ?, 'Asia-Pacific', 'Technology', 'Software', 1, '[]', 6, '{}', 12, 1.5, 9, 5, 2, 1, 3, 50, 0.5, '2026-12-01')`,
    );
    const insertLst = sqlite.prepare(
      `INSERT INTO exchange_listings (
        id, security_id, mic, exchange_name, local_ticker, currency, iana_timezone,
        is_primary, delay_type, last_price, day_change_pct
      ) VALUES (?, ?, ?, 'Test Exchange', ?, 'USD', 'America/New_York', 1, 'EOD', 100, 0.5)`,
    );

    // 1) Non-allowlisted country with allowlisted MIC (1 violation)
    insertSec.run('sec-bad-country', 'BBG_BAD_COUNTRY', 'CN0000000001', 'Non-DM Country Co', 'CN');
    insertLst.run('lst-bad-country', 'sec-bad-country', 'XNYS', 'BADC');

    // 2) Allowlisted country with non-allowlisted MIC (1 violation)
    insertSec.run('sec-bad-mic', 'BBG_BAD_MIC', 'US0000009999', 'Non-DM Venue Co', 'US');
    insertLst.run('lst-bad-mic', 'sec-bad-mic', 'XSHG', 'BADM');

    const repo = new ValuePrismRepository(db);
    const audit = await repo.auditAllowlistCompliance();
    expect(audit.nonAllowlistedCount).toBe(2);

    const app = createApp();
    const res = await app.request('/api/health', undefined, { DB: db } as Env);
    expect(res.status).toBe(200);
    expect(res.headers.get('x-cache')).toBeNull();
    const body = (await res.json()) as {
      status: string;
      universeAudit: typeof audit;
    };
    expect(body.status).toBe('degraded');
    expect(body.universeAudit).toEqual(audit);
  });

  it('handles zero-listing securities, orphan listings, empty tables, and null FTS count rows', async () => {
    const { db, sqlite } = createSqliteD1Spy();
    await ensureDatabaseReady(db);

    // Clear all tables to test empty state first
    sqlite.exec('DELETE FROM exchange_listings; DELETE FROM securities; DELETE FROM securities_fts;');
    const repo = new ValuePrismRepository(db);
    expect(await repo.auditAllowlistCompliance()).toEqual({
      totalSecurities: 0,
      nonAllowlistedCount: 0,
      countriesCovered: 0,
      ftsIndexedCount: 0,
    });

    // Insert one security with zero listings (country 'IL')
    sqlite
      .prepare(
        `INSERT INTO securities (
          id, share_class_figi, isin, name, country_code, region, gics_sector, gics_industry,
          etf_overlap_count, value_style_tags_json, piotroski_f_score, piotroski_signals_json,
          fwd_pe, pb_ratio, ev_to_cfo, fcf_yield_pct, dividend_yield_pct, buyback_yield_pct,
          shareholder_yield_pct, market_cap_usd_billions, day_change_pct, updated_at
        ) VALUES ('sec-no-listings', 'BBG_NO_LIST', 'IL0000000001', 'Zero Listing Co', 'IL', 'Western Europe', 'Financials', 'Banks', 1, '[]', 7, '{}', 10, 1.2, 8, 6, 3, 1, 4, 25, 0.2, '2026-12-01')`,
      )
      .run();

    // Insert an orphan listing (referencing a nonexistent security_id) with a non-allowlisted MIC.
    // Disable foreign keys temporarily in case schema enforces FK on exchange_listings.
    sqlite.exec('PRAGMA foreign_keys = OFF;');
    sqlite
      .prepare(
        `INSERT INTO exchange_listings (
          id, security_id, mic, exchange_name, local_ticker, currency, iana_timezone,
          is_primary, delay_type, last_price, day_change_pct
        ) VALUES ('lst-orphan', 'sec-does-not-exist', 'XSHG', 'Orphan Venue', 'ORPH', 'USD', 'America/New_York', 1, 'EOD', 50, 0.0)`,
      )
      .run();
    sqlite.exec('PRAGMA foreign_keys = ON;');

    expect(await repo.auditAllowlistCompliance()).toEqual({
      totalSecurities: 1,
      nonAllowlistedCount: 0,
      countriesCovered: 1,
      ftsIndexedCount: 0,
    });

    // Null FTS count row must default ftsIndexedCount to 0
    const nullFtsDb = {
      prepare: (sql: string) => ({
        all: async () => {
          if (/FROM\s+securities\b/i.test(sql)) {
            return { results: [{ id: 'sec-1', country_code: 'US' }], success: true, meta: {} };
          }
          if (/FROM\s+exchange_listings\b/i.test(sql)) {
            return { results: [{ security_id: 'sec-1', mic: 'XNYS' }], success: true, meta: {} };
          }
          return { results: [], success: true, meta: {} };
        },
        first: async () => null,
        bind: () => ({ first: async () => null, all: async () => ({ results: [], success: true, meta: {} }) }),
      }),
    } as unknown as D1Database;

    // Pre-mark DB as initialized by running against a repository whose init resolves immediately
    const nullFtsRepo = new ValuePrismRepository(nullFtsDb);
    // Stub init so ensureDatabaseReady does not attempt DDL on the minimal mock
    vi.spyOn(nullFtsRepo as unknown as { init: () => Promise<void> }, 'init').mockResolvedValue(undefined);
    expect(await nullFtsRepo.auditAllowlistCompliance()).toEqual({
      totalSecurities: 1,
      nonAllowlistedCount: 0,
      countriesCovered: 1,
      ftsIndexedCount: 0,
    });
  });

  it('GET /api/health starts KV quota reads concurrently with D1 allowlist audit', async () => {
    const { db } = createSqliteD1Spy();
    await ensureDatabaseReady(db);

    let releaseAudit!: () => void;
    const auditGate = new Promise<void>((resolve) => {
      releaseAudit = resolve;
    });
    let kvReadStartedWhileAuditPending = false;
    let auditResolved = false;

    const gatedDb = {
      ...db,
      prepare: (sql: string) => {
        const stmt = db.prepare(sql);
        if (/SELECT\s+id,\s*country_code\s+FROM\s+securities/i.test(sql)) {
          return {
            ...stmt,
            all: async () => {
              await auditGate;
              auditResolved = true;
              return stmt.all();
            },
          };
        }
        return stmt;
      },
    } as unknown as D1Database;

    const spyKv = {
      get: async () => {
        if (!auditResolved) {
          kvReadStartedWhileAuditPending = true;
          releaseAudit();
        }
        return null;
      },
      put: async () => undefined,
      delete: async () => undefined,
    } as unknown as KVNamespace;

    const app = createApp();
    const res = await app.request('/api/health', undefined, {
      DB: gatedDb,
      VALUE_PRISM_KV: spyKv,
    } as Env);

    expect(res.status).toBe(200);
    expect(kvReadStartedWhileAuditPending).toBe(true);
  });

  it('scales linearly at 1,500 securities and 2,000 listings with zero JSON.parse calls', async () => {
    const { db, sqlite, queries } = createSqliteD1Spy();
    await ensureDatabaseReady(db);

    sqlite.exec('DELETE FROM exchange_listings; DELETE FROM securities; DELETE FROM securities_fts;');

    const insertSec = sqlite.prepare(
      `INSERT INTO securities (
        id, share_class_figi, isin, name, country_code, region, gics_sector, gics_industry,
        etf_overlap_count, value_style_tags_json, piotroski_f_score, piotroski_signals_json,
        fwd_pe, pb_ratio, ev_to_cfo, fcf_yield_pct, dividend_yield_pct, buyback_yield_pct,
        shareholder_yield_pct, market_cap_usd_billions, day_change_pct, updated_at
      ) VALUES (?, ?, ?, ?, ?, 'North America', 'Industrials', 'Machinery', 2, '["Deep Value","Quality Value"]', 7, '{"roaPositive":true,"cfoPositive":true,"roaImproved":true,"accrualsQuality":true,"leverageDecreased":true,"currentRatioImproved":true,"noShareDilution":true,"grossMarginImproved":false,"assetTurnoverImproved":false}', 11.5, 1.4, 8.2, 6.1, 2.5, 1.8, 4.3, 42.0, 0.4, '2026-12-01')`,
    );
    const insertLst = sqlite.prepare(
      `INSERT INTO exchange_listings (
        id, security_id, mic, exchange_name, local_ticker, currency, iana_timezone,
        is_primary, delay_type, last_price, day_change_pct
      ) VALUES (?, ?, ?, 'Exchange', ?, 'USD', 'America/New_York', ?, 'EOD', 100, 0.4)`,
    );

    const SECURITY_COUNT = 1_500;
    const LISTING_COUNT = 2_000;

    sqlite.exec('BEGIN TRANSACTION;');
    for (let i = 0; i < SECURITY_COUNT; i += 1) {
      const country = ALLOWED_COUNTRY_CODES[i % ALLOWED_COUNTRY_CODES.length];
      insertSec.run(`sec-${i}`, `BBG_SCALE_${i}`, `US${String(i).padStart(10, '0')}`, `Scale Equity ${i}`, country);
    }
    for (let i = 0; i < LISTING_COUNT; i += 1) {
      const secIdx = i < SECURITY_COUNT ? i : i - SECURITY_COUNT;
      const mic = i === LISTING_COUNT - 1 ? 'XSHG' : ALLOWED_MICS[i % ALLOWED_MICS.length];
      insertLst.run(`lst-${i}`, `sec-${secIdx}`, mic, `TKR${i}`, i < SECURITY_COUNT ? 1 : 0);
    }
    sqlite.exec('COMMIT;');

    const repo = new ValuePrismRepository(db);
    // Warm up init once before measuring the hot audit path
    await repo.auditAllowlistCompliance();
    queries.length = 0;

    const parseSpy = vi.spyOn(JSON, 'parse');
    const startMs = performance.now();
    let audit: Awaited<ReturnType<ValuePrismRepository['auditAllowlistCompliance']>>;
    try {
      audit = await repo.auditAllowlistCompliance();
    } finally {
      parseSpy.mockRestore();
    }
    const elapsedMs = performance.now() - startMs;

    expect(parseSpy).not.toHaveBeenCalled();
    expect(audit.totalSecurities).toBe(SECURITY_COUNT);
    expect(audit.nonAllowlistedCount).toBe(1);
    expect(audit.countriesCovered).toBe(ALLOWED_COUNTRY_CODES.length);
    expect(queries).toHaveLength(3);
    // O(S + L) at 1,500 x 2,000 should run in a few milliseconds (baseline was ~57.8 ms)
    expect(elapsedMs).toBeLessThan(35);
  });
});
